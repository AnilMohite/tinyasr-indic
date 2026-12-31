import { LANGUAGES } from "./languages.js";
import { fetchModel } from "./wasm-engine.js";

const CANDIDATES = LANGUAGES.map((language) => language.code).join(",");
const LANGUAGE_CODE_SIZE = 32;
const FLOAT_BYTES = 4;

// Wraps tinylid, which identifies the spoken language.
export async function createLanguageDetector(engine, vadModel) {
  const { api } = engine;
  const modelBytes = await fetchModel("tinylid.bin.gz");
  const model = engine.withBytes(modelBytes, api.tinylid_load);
  if (!model) throw new Error("Could not load the language detection model.");

  const vadResult = engine.withBytes(vadModel, (pointer, size) => api.tinylid_set_vad(model, pointer, size));
  if (vadResult !== 0) throw new Error("Could not load the voice detection model.");

  return {
    // Returns only the parts of the audio that contain speech.
    extractSpeech(audio) {
      return engine.withAudio(audio, (input, length) =>
        engine.withMemory(length * FLOAT_BYTES, (output) => {
          const speechLength = Number(api.tinylid_speech(model, input, length, output));
          return engine.readFloats(output, Math.max(0, speechLength));
        }),
      );
    },

    // Returns the likeliest supported language as { code, confidence }, or null if there is no speech.
    detect(audio) {
      return engine.withAudio(audio, (input, length) =>
        engine.withString(CANDIDATES, (candidates) =>
          engine.withMemory(LANGUAGE_CODE_SIZE, (code) =>
            engine.withMemory(FLOAT_BYTES, (confidence) => {
              const found = api.tinylid_detect(
                model, input, length, candidates, code, LANGUAGE_CODE_SIZE, confidence,
              );
              if (found !== 1) return null;
              return { code: engine.readString(code), confidence: engine.readFloats(confidence, 1)[0] };
            }),
          ),
        ),
      );
    },
  };
}
