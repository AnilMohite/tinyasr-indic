import { findLanguage } from "./languages.js";
import { fetchModel } from "./wasm-engine.js";

const DEFAULT_BEAM = 0;

// Wraps tinyasr, which turns speech into text. Model files are loaded once, when first needed.
export function createSpeechRecognizer(engine, vadModel) {
  const { api } = engine;
  const loadedModels = new Map();

  async function loadModel(fileName) {
    if (!loadedModels.has(fileName)) {
      const modelBytes = await fetchModel(fileName);
      const model = engine.withBytes(modelBytes, (asr, asrSize) =>
        engine.withBytes(vadModel, (vad, vadSize) =>
          engine.createOrThrow((error, errorSize) =>
            api.tinyasr_load(asr, asrSize, vad, vadSize, error, errorSize),
          ),
        ),
      );
      loadedModels.set(fileName, model);
    }
    return loadedModels.get(fileName);
  }

  return {
    isLoaded: (languageCode) => loadedModels.has(findLanguage(languageCode).model),
    preload: (languageCode) => loadModel(findLanguage(languageCode).model),

    async startSession(languageCode) {
      const model = await loadModel(findLanguage(languageCode).model);
      const session = engine.withString(languageCode, (language) =>
        engine.createOrThrow((error, errorSize) =>
          api.tinyasr_session_new(model, language, api.tinyasr_clock(), DEFAULT_BEAM, 0, error, errorSize),
        ),
      );
      const readEvents = (pointer) => JSON.parse(engine.readString(pointer));

      const push = (audio) =>
        readEvents(engine.withAudio(audio, (samples, length) => api.tinyasr_session_push(session, samples, length)));

      return {
        push,
        catchUp: (audio) => engine.catchUp(() => push(audio)),
        finish: () => readEvents(api.tinyasr_session_finish(session)),
        free: () => api.tinyasr_session_free(session),
      };
    },
  };
}
