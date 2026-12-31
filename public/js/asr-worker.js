// Runs language detection and speech recognition away from the page's main thread.
//
// Messages in:  preload { language }, start { language, autoDetect }, audio { samples }, stop, transcribe { language }
// Messages out: status { text }, language { code, source }, events { events }, reset,
//               done, error { text }
// A language's source is "selected" (by the user), "detected" (confident) or "guess" (not confident).
import { createLanguageDetector } from "./language-detector.js";
import { findLanguage } from "./languages.js";
import { createSpeechRecognizer } from "./speech-recognizer.js";
import { fetchModel, loadEngine } from "./wasm-engine.js";

const SAMPLE_RATE = 16000;
const DETECTION_INTERVAL = 0.5 * SAMPLE_RATE;
const MAX_DETECTION_AUDIO = 60 * SAMPLE_RATE;
const MAX_LIVE_DETECTION_SPEECH = 12 * SAMPLE_RATE;
const MIN_SPEECH = 0.3 * SAMPLE_RATE;
const LONG_SPEECH_CONFIDENCE = 0.6;
const MIN_SWITCH_CONFIDENCE = 0.4; // after Stop, a likely language still beats the starting one

// The confidence needed while recording. Less speech needs more confidence.
function requiredConfidence(speechLength) {
  const seconds = speechLength / SAMPLE_RATE;
  if (seconds < 1) return Infinity;
  if (seconds < 2) return 0.85;
  if (seconds < 5) return 0.75;
  return LONG_SPEECH_CONFIDENCE;
}

let toolsPromise = null;
let recording = createRecording();

function createRecording() {
  return {
    chunks: [],
    length: 0,
    session: null,
    language: null,
    detecting: false,
    nextDetectionAt: DETECTION_INTERVAL,
  };
}

function loadTools() {
  toolsPromise ??= createTools().catch((error) => {
    toolsPromise = null; // allow another try
    throw error;
  });
  return toolsPromise;
}

async function createTools() {
  const [engine, vadModel] = await Promise.all([loadEngine(), fetchModel("silero_vad.onnx.gz")]);
  return {
    detector: await createLanguageDetector(engine, vadModel),
    recognizer: createSpeechRecognizer(engine, vadModel),
  };
}

function joinChunks(chunks, maxLength = Infinity) {
  const total = Math.min(maxLength, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  const joined = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= total) break;
    joined.set(chunk.subarray(0, total - offset), offset);
    offset += chunk.length;
  }
  return joined;
}

const sendEvents = (events) => {
  if (events.length) postMessage({ type: "events", events });
};

// Starts recognition and feeds it everything recorded so far.
async function startSession(code, source) {
  const { recognizer } = await loadTools();
  if (!recognizer.isLoaded(code)) {
    postMessage({ type: "status", text: `Loading the ${findLanguage(code).name} model…` });
  }
  const session = await recognizer.startSession(code);
  if (recording.session) {
    releaseSession();
    postMessage({ type: "reset" });
  }
  recording.session = session;
  setLanguage(code, source);
  if (recording.length) sendEvents(session.catchUp(joinChunks(recording.chunks)));
}

function setLanguage(code, source) {
  recording.language = code;
  recording.detecting = source === "guess";
  postMessage({ type: "language", code, source });
}

// Keeps the running session when the language is unchanged, otherwise starts again in the new one.
async function useLanguage(code, source) {
  if (recording.language === code) setLanguage(code, source);
  else await startSession(code, source);
}

async function detectWhileRecording() {
  if (recording.length < recording.nextDetectionAt) return;
  recording.nextDetectionAt = recording.length + DETECTION_INTERVAL;

  const { detector } = await loadTools();
  const speech = detector.extractSpeech(joinChunks(recording.chunks, MAX_DETECTION_AUDIO));
  if (speech.length < SAMPLE_RATE || speech.length > MAX_LIVE_DETECTION_SPEECH) return;

  const result = detector.detect(speech);
  if (result?.confidence >= requiredConfidence(speech.length)) await useLanguage(result.code, "detected");
}

async function detectAfterRecording() {
  const { detector } = await loadTools();
  const audio = joinChunks(recording.chunks, MAX_DETECTION_AUDIO);
  if (!audio.length) return;

  const speech = detector.extractSpeech(audio);
  if (speech.length < MIN_SPEECH) return;

  const result = detector.detect(speech);
  if (!result || result.confidence < MIN_SWITCH_CONFIDENCE) return;
  await useLanguage(result.code, result.confidence >= LONG_SPEECH_CONFIDENCE ? "detected" : "guess");
}

function finishSession() {
  sendEvents(recording.session.finish());
  releaseSession();
  postMessage({ type: "done" });
}

function releaseSession() {
  recording.session?.free();
  recording.session = null;
}

const handlers = {
  // Loads what the next recording is likely to need, so it can start at once.
  async preload({ language }) {
    const { recognizer } = await loadTools();
    await recognizer.preload(language);
  },

  // With autoDetect, recognition starts in the given language at once and switches if another is detected.
  async start({ language, autoDetect }) {
    releaseSession();
    recording = createRecording();
    await startSession(language, autoDetect ? "guess" : "selected");
  },

  async audio({ samples }) {
    recording.chunks.push(samples);
    recording.length += samples.length;
    sendEvents(recording.session.push(samples));
    if (recording.detecting) await detectWhileRecording();
  },

  async stop() {
    if (recording.detecting) await detectAfterRecording();
    finishSession();
  },

  // Transcribes the last recording again, in a language the user picked.
  async transcribe({ language }) {
    await startSession(language, "selected");
    finishSession();
  },
};

// Messages are handled one at a time, so audio waits in order while a model loads.
let queue = Promise.resolve();
let failed = false;

onmessage = ({ data }) => {
  queue = queue.then(async () => {
    if (data.type !== "audio" && data.type !== "stop") failed = false;
    if (failed) return; // skip the rest of a recording that has already failed
    try {
      await handlers[data.type](data);
    } catch (error) {
      failed = true;
      postMessage({ type: "error", text: error.message });
    }
  });
};
