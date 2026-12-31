// Runs recognition away from the page's main thread. index.js calls the methods below by name, one at a time.
import init, { LanguageDetector, Model, PauseDetector, Resampler } from "../engine/target/out-simd/engine.js";
import { MODEL_FILES } from "./languages.js";
import { DETECTOR_FILE, VAD_FILE, unzip } from "./models.js";

const SAMPLE_RATE = 16000;
const DETECTION_INTERVAL = 0.5 * SAMPLE_RATE;
const MAX_DETECTION_AUDIO = 60 * SAMPLE_RATE;
// When a live stream settles on a language. The Python package explains how these were chosen.
const MIN_DETECTION_SPEECH = 1; // seconds
const MIN_DETECTION_PROBABILITY = 0.9;
const PAUSE = 0.8; // seconds of quiet that make live text final

let options;
let vad;
let detector;
const models = new Map(); // by file name
const streams = new Map();

const fileRequests = new Map();

// Asks the page for a model file.
async function getFile(file) {
  const bytes = await new Promise((resolve, reject) => {
    fileRequests.set(file, { resolve, reject });
    postMessage({ event: "file", detail: file });
  });
  return unzip(bytes);
}

async function loadModel(language) {
  const file = MODEL_FILES[language];
  if (!models.has(file)) models.set(file, new Model(await getFile(file), vad));
  return models.get(file);
}

function detect(samples) {
  if (!detector) return { language: options.languages[0], probability: 1, speechSeconds: 0 };
  return JSON.parse(detector.detect(samples.subarray(0, MAX_DETECTION_AUDIO), options.languages.join()));
}

const toText = (words) => words.map((word, i) => (i > 0 && !word.join ? " " : "") + word.text).join("");
const toTranscript = (words, language, isFinal = true) => ({ text: toText(words), words, language, isFinal });

async function recognize(samples, language, offset = 0) {
  if (!language) return toTranscript([], null);
  return toTranscript(JSON.parse((await loadModel(language)).transcribe(samples, language, offset)), language);
}

function concat(...parts) {
  const joined = new Float32Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

// Live transcription of one speaker. With automatic detection, no text comes until the language is clear or the
// speaker pauses. Once it is clear, the language stays the same. Until then, each pause uses the best guess so far.
class Stream {
  constructor(sampleRate, flushOnPause) {
    this.resampler = sampleRate === SAMPLE_RATE ? null : new Resampler(sampleRate);
    this.pauses = flushOnPause ? new PauseDetector(vad) : null;
    this.received = 0;
    this.session = null;
    this.language = null;
    this.heard = new Float32Array(); // what to detect the language from
    this.turn = new Float32Array(); // audio since the last flush that waits for the language
    this.untilDetection = DETECTION_INTERVAL;
  }

  async push(samples) {
    const audio = this.resampler ? this.resampler.push(samples) : samples;
    const transcripts = await this.recognize(audio);
    if (this.pauses?.push(audio, PAUSE)) transcripts.push(...(await this.finishTurn()));
    return transcripts;
  }

  async flush() {
    const transcripts = this.resampler ? await this.recognize(this.resampler.flush()) : [];
    transcripts.push(...(await this.finishTurn()));
    return transcripts.filter((transcript) => transcript.isFinal);
  }

  async finishTurn() {
    if (this.session) {
      const transcripts = this.read(this.session.finish());
      await this.start(this.language);
      return transcripts.filter((transcript) => transcript.isFinal);
    }
    const { turn } = this;
    this.turn = new Float32Array();
    const transcript = await recognize(turn, detect(this.heard).language, (this.received - turn.length) / SAMPLE_RATE);
    return transcript.text ? [transcript] : [];
  }

  async start(language) {
    const model = await loadModel(language);
    this.session?.free();
    this.language = language;
    this.session = model.session(language, (this.received - this.turn.length) / SAMPLE_RATE);
  }

  async recognize(audio) {
    if (!this.session && options.languages.length === 1) await this.start(options.languages[0]);
    this.received += audio.length;
    if (this.session) return this.read(this.session.push(audio));

    this.turn = concat(this.turn, audio);
    this.heard = concat(this.heard, audio).slice(-MAX_DETECTION_AUDIO);
    this.untilDetection -= audio.length;
    if (this.untilDetection > 0) return [];
    this.untilDetection = DETECTION_INTERVAL;

    const { language, probability, speechSeconds } = detect(this.heard);
    if (!language) {
      // Only silence so far: keep the last second, in case a word is starting.
      this.turn = this.turn.slice(-SAMPLE_RATE);
      this.heard = this.heard.slice(-SAMPLE_RATE);
      return [];
    }
    if (speechSeconds < MIN_DETECTION_SPEECH || probability < MIN_DETECTION_PROBABILITY) return [];
    await this.start(language);
    const waiting = this.turn;
    this.turn = this.heard = new Float32Array();
    return this.read(this.session.push(waiting));
  }

  read(json) {
    return JSON.parse(json)
      .filter(({ words }) => words.length)
      .map(({ words, isFinal }) => toTranscript(words, this.language, isFinal));
  }

  free() {
    this.session?.free();
    this.resampler?.free();
    this.pauses?.free();
  }
}

const methods = {
  async load({ engine, ...rest }) {
    options = rest;
    await init({ module_or_path: await unzip(engine) });
    vad = await getFile(VAD_FILE);
    if (options.languages.length > 1) detector = new LanguageDetector(await getFile(DETECTOR_FILE), vad);
    else await loadModel(options.languages[0]);
  },

  async transcribe({ samples, sampleRate }) {
    let audio = samples;
    if (sampleRate !== SAMPLE_RATE) {
      const resampler = new Resampler(sampleRate);
      audio = concat(resampler.push(samples), resampler.flush());
      resampler.free();
    }
    return recognize(audio, detect(audio).language);
  },

  openStream({ stream, sampleRate, flushOnPause }) {
    streams.set(stream, new Stream(sampleRate, flushOnPause));
  },

  async push({ stream, samples }) {
    send(stream, await streams.get(stream).push(samples));
  },

  async flush({ stream }) {
    send(stream, await streams.get(stream).flush());
  },

  closeStream({ stream }) {
    streams.get(stream)?.free();
    streams.delete(stream);
  },
};

function send(stream, transcripts) {
  for (const transcript of transcripts) postMessage({ event: "text", detail: { stream, transcript } });
}

let queue = Promise.resolve();
onmessage = ({ data: { id, method, params, file, bytes, error } }) => {
  if (file) {
    if (bytes) fileRequests.get(file).resolve(bytes);
    else fileRequests.get(file).reject(new Error(error));
    return;
  }
  queue = queue.then(async () => {
    try {
      postMessage({ id, result: await methods[method](params) });
    } catch (error) {
      postMessage({ id, error: error?.message ?? String(error) });
    }
  });
};
