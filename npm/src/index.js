import { LANGUAGES } from "./languages.js";
import { Microphone } from "./microphone.js";
import { fetchModel } from "./models.js";

export { LANGUAGES };

const SAMPLE_RATE = 16000;

// The smallest module that uses relaxed SIMD.
// prettier-ignore
const RELAXED_SIMD = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15,
  253, 128, 2, 11,
]);

async function loadEngine() {
  const engine = WebAssembly.validate(RELAXED_SIMD) ? import("./engine-relaxed.js") : import("./engine-simd.js");
  return Uint8Array.from(atob((await engine).default), (character) => character.charCodeAt(0));
}

async function createWorker() {
  const { default: source } = await import("./worker-source.js");
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url, { name: "tinyasr-indic" });
  return { worker, url };
}

export async function createSTT({ language = "auto", languages, modelsUrl, onProgress } = {}) {
  if (languages && language !== "auto") throw new TypeError('languages only works with language: "auto"');
  const candidates = language === "auto" ? [...(languages ?? Object.keys(LANGUAGES))] : [language];
  const unknown = candidates.filter((code) => !Object.hasOwn(LANGUAGES, code));
  if (unknown.length || !candidates.length) {
    throw new RangeError(`Unsupported language: ${unknown}. Choose from: ${Object.keys(LANGUAGES).join(", ")}`);
  }
  if (modelsUrl) modelsUrl = new URL(`${modelsUrl}`.replace(/\/*$/, "/"), document.baseURI).href;

  const [engine, { worker, url }] = await Promise.all([loadEngine(), createWorker()]);
  const stt = new STT(worker, modelsUrl, onProgress);
  try {
    await stt._call("load", { engine, languages: candidates });
  } catch (error) {
    stt.close();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
  return stt;
}

class STT {
  constructor(worker, modelsUrl, onProgress = () => {}) {
    this._worker = worker;
    this._calls = new Map();
    this._streams = new Map();
    this._lastId = 0;
    worker.onmessage = ({ data }) => {
      if (data.event === "file") this._sendFile(data.detail, modelsUrl, onProgress);
      else if (data.event === "text") this._streams.get(data.detail.stream)?.(data.detail.transcript);
      else this._settle(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this._fail(new Error(`The speech engine stopped working. ${event.message ?? ""}`.trim()));
    };
  }

  async transcribe(audio, { sampleRate = SAMPLE_RATE } = {}) {
    const input = await readAudio(audio, sampleRate);
    return this._call("transcribe", input, [input.samples.buffer]);
  }

  stream({ onText, sampleRate = SAMPLE_RATE, flushOnPause = true }) {
    const stream = ++this._lastId;
    this._streams.set(stream, onText);
    const opened = this._call("openStream", { stream, sampleRate, flushOnPause });
    opened.catch(() => {}); // the next call fails with the same error
    let closed = false;
    const call = (method, params, transfer) => {
      if (closed) return Promise.reject(new Error("The stream is closed."));
      return this._call(method, { stream, ...params }, transfer);
    };
    return {
      push: (samples) => {
        const copy = Float32Array.from(samples);
        return call("push", { samples: copy }, [copy.buffer]);
      },
      flush: () => call("flush"),
      close: async () => {
        if (closed) return;
        const done = call("closeStream");
        closed = true;
        await done;
        this._streams.delete(stream);
      },
    };
  }

  async listen({ onText, onError = console.error }) {
    let stream;
    let failed = false;
    const fail = (error) => {
      if (!failed) onError(error);
      failed = true;
    };
    const microphone = new Microphone((samples) => stream.push(samples).catch(fail), onError);
    stream = this.stream({ onText, sampleRate: microphone.sampleRate });
    try {
      await microphone.start();
    } catch (error) {
      await stream.close();
      throw error;
    }
    let stopping;
    const stop = async () => {
      await microphone.stop();
      await stream.flush();
      await stream.close();
    };
    return { stop: () => (stopping ??= stop()) };
  }

  close() {
    this._worker.terminate();
    this._fail(new Error("The speech engine is closed."));
  }

  _call(method, params, transfer = []) {
    if (this._failure) return Promise.reject(this._failure);
    const id = ++this._lastId;
    return new Promise((resolve, reject) => {
      this._calls.set(id, { resolve, reject });
      this._worker.postMessage({ id, method, params }, transfer);
    });
  }

  async _sendFile(file, modelsUrl, onProgress) {
    try {
      const bytes = await fetchModel(file, modelsUrl, onProgress);
      this._worker.postMessage({ file, bytes }, [bytes.buffer]);
    } catch (error) {
      this._worker.postMessage({ file, error: error.message });
    }
  }

  _settle({ id, result, error }) {
    const call = this._calls.get(id);
    this._calls.delete(id);
    if (error === undefined) call.resolve(result);
    else call.reject(new Error(error));
  }

  _fail(error) {
    this._failure ??= error;
    for (const { reject } of this._calls.values()) reject(error);
    this._calls.clear();
  }
}

// Returns mono samples that the worker can take over.
async function readAudio(audio, sampleRate) {
  if (audio instanceof Float32Array) return { samples: audio.slice(), sampleRate };
  if (audio instanceof AudioBuffer) return { samples: mixToMono(audio), sampleRate: audio.sampleRate };
  const isBlob = audio instanceof Blob;
  if (!isBlob && !(audio instanceof ArrayBuffer)) {
    throw new TypeError("audio must be a File, Blob, ArrayBuffer, AudioBuffer or Float32Array");
  }
  const bytes = isBlob ? await audio.arrayBuffer() : audio.slice(0);
  let decoded;
  try {
    decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(bytes);
  } catch {
    throw new Error("This browser cannot read the audio. Try MP3, M4A or WAV.");
  }
  return { samples: mixToMono(decoded), sampleRate: decoded.sampleRate };
}

function mixToMono(buffer) {
  const mono = buffer.getChannelData(0).slice();
  for (let channel = 1; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] += samples[i];
  }
  if (buffer.numberOfChannels > 1) for (let i = 0; i < mono.length; i++) mono[i] /= buffer.numberOfChannels;
  return mono;
}
