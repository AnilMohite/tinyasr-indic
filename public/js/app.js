import { LANGUAGES, findLanguage } from "./languages.js";
import { startRecorder } from "./recorder.js";
import { createTranscript } from "./transcript.js";

const LAST_LANGUAGE_KEY = "last-language";
const DEFAULT_LANGUAGE = "hi";

const languageSelect = document.querySelector("#language");
const recordButton = document.querySelector("#record");
const levelMeter = document.querySelector("#level");
const statusElement = document.querySelector("#status");
const copyButton = document.querySelector("#copy");
const transcript = createTranscript(
  document.querySelector("#final-text"),
  document.querySelector("#partial-text"),
);

const worker = new Worker(new URL("asr-worker.js", import.meta.url), { type: "module" });

let state = "idle"; // idle | starting | recording | processing
let stopRecorder = null;
let language = null; // { code, source } of the current recording, once the worker has started it
let canRedo = false; // whether choosing a language transcribes the last recording again

function setState(nextState) {
  state = nextState;
  const isRecording = state === "recording";
  const isBusy = state === "starting" || state === "processing";
  recordButton.textContent = isRecording ? "Stop" : "Record";
  recordButton.classList.toggle("recording", isRecording);
  recordButton.disabled = isBusy;
  languageSelect.disabled = isBusy || isRecording;
  copyButton.disabled = isBusy || isRecording || !transcript.getText();
  if (!isRecording) levelMeter.value = 0;
}

function showStatus(text, isError = false) {
  statusElement.textContent = text;
  statusElement.classList.toggle("error", isError);
}

// Auto-detect starts in the language that was used last.
function getStartingLanguage() {
  const lastLanguage = localStorage.getItem(LAST_LANGUAGE_KEY);
  return findLanguage(lastLanguage) ? lastLanguage : DEFAULT_LANGUAGE;
}

function describeLanguage() {
  if (!language && languageSelect.value) return findLanguage(languageSelect.value).name;
  if (!language || (state === "recording" && language.source === "guess")) return "detecting the language.";
  const { name } = findLanguage(language.code);
  return { selected: name, detected: `Detected: ${name}`, guess: `Best guess: ${name}` }[language.source];
}

function showProgress() {
  if (state === "recording") showStatus(`Listening… ${describeLanguage()}`);
  else if (state === "processing") showStatus("Finishing…");
}

async function startRecording() {
  const selected = languageSelect.value;
  transcript.clear();
  language = null;
  canRedo = false;
  setState("starting");
  showStatus("Starting the microphone…");
  try {
    worker.postMessage({ type: "start", language: selected || getStartingLanguage(), autoDetect: !selected });
    stopRecorder = await startRecorder({
      onChunk(samples, peak) {
        levelMeter.value = Math.sqrt(peak); // makes quiet speech visible
        worker.postMessage({ type: "audio", samples }, [samples.buffer]);
      },
      onSilent(name) {
        showStatus(`No sound from "${name}". Check that it is not muted and is the right microphone.`, true);
      },
    });
    if (state !== "starting") {
      await stopRecorder(); // the speech engine failed while the microphone was starting
      return;
    }
    setState("recording");
    showProgress();
  } catch (error) {
    const denied = error.name === "NotAllowedError";
    showStatus(denied ? "Allow microphone access in your browser, then try again." : error.message, true);
    setState("idle");
  }
}

async function stopRecording() {
  setState("processing");
  showProgress();
  await stopRecorder();
  canRedo = !languageSelect.value;
  worker.postMessage({ type: "stop" });
}

function finish(text) {
  showStatus(text);
  setState("idle");
}

const workerHandlers = {
  status({ text }) {
    if (state !== "starting") showStatus(text);
  },

  language({ code, source }) {
    language = { code, source };
    if (source !== "guess") localStorage.setItem(LAST_LANGUAGE_KEY, code);
    showProgress();
  },

  events({ events }) {
    transcript.apply(events);
  },

  reset() {
    transcript.clear();
  },

  done() {
    if (!transcript.getText()) finish("No words were recognized. Try again, or choose the language first.");
    else if (language.source === "selected") finish(`Done. ${describeLanguage()}`);
    else finish(`Done. ${describeLanguage()}. Wrong language? Choose it above to redo this recording.`);
  },

  async error({ text }) {
    if (state === "recording") await stopRecorder();
    showStatus(text, true);
    setState("idle");
  },
};

worker.onmessage = ({ data }) => workerHandlers[data.type](data);
worker.onerror = () => workerHandlers.error({ text: "The speech engine could not start. Reload the page." });

languageSelect.append(
  new Option("Auto-detect", ""),
  ...LANGUAGES.map(({ code, name, nativeName }) => new Option(`${name} (${nativeName})`, code)),
);

// Load every model now, the likeliest one first, so that recording never waits for one.
for (const code of [getStartingLanguage(), ...LANGUAGES.map((item) => item.code)]) {
  worker.postMessage({ type: "preload", language: code });
}

recordButton.addEventListener("click", () => {
  if (state === "recording") stopRecording();
  else startRecording();
});

languageSelect.addEventListener("change", () => {
  if (!canRedo || !languageSelect.value) return;
  transcript.clear();
  setState("processing");
  showProgress();
  worker.postMessage({ type: "transcribe", language: languageSelect.value });
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(transcript.getText());
    showStatus("Copied.");
  } catch {
    showStatus("Could not copy. Select the text and copy it yourself.", true);
  }
});
