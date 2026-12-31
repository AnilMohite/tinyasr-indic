//! tinyasr and tinylid for the browser. Audio is 16 kHz mono, as 32-bit floats. Results are JSON text.
//!
//! The Python package uses the same code to split recordings and to change sample rates.
#[path = "../../../python/src/resampler.rs"]
mod resampler;
#[path = "../../../python/src/segments.rs"]
mod segments;

use std::rc::Rc;

use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

const SAMPLE_RATE: f32 = tinyasr::SAMPLE_RATE as f32;
const VAD_CHUNK: usize = 512;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance)]
    fn now() -> f64;
}

fn words_to_json(words: &[tinyasr::Word], offset: f32) -> Value {
    let convert = |w: &tinyasr::Word| {
        let mut word = json!({ "text": w.text, "start": w.start + offset, "end": w.end + offset });
        if w.join {
            word["join"] = true.into();
        }
        word
    };
    words.iter().map(convert).collect()
}

/// Live text as [{ isFinal, words }].
fn events_to_json(events: Vec<tinyasr::Event>, offset: f32) -> String {
    let convert = |event| match event {
        tinyasr::Event::Commit(words) => Some(json!({ "isFinal": true, "words": words_to_json(&words, offset) })),
        tinyasr::Event::Partial { mut open, tail } => {
            open.extend(tail);
            Some(json!({ "isFinal": false, "words": words_to_json(&open, offset) }))
        }
        _ => None,
    };
    events.into_iter().filter_map(convert).collect::<Value>().to_string()
}

#[wasm_bindgen]
pub struct Model {
    models: Rc<tinyasr::Models>,
    vad: tinyasr::Vad,
}

#[wasm_bindgen]
impl Model {
    #[wasm_bindgen(constructor)]
    pub fn new(asr: &[u8], vad: &[u8]) -> Result<Model, JsError> {
        let models = tinyasr::Models::load(tinyasr::Files { asr, vad }).map_err(JsError::new)?;
        Ok(Model { models: Rc::new(models), vad: tinyasr::Vad::from_onnx(vad).map_err(JsError::new)? })
    }

    /// Recognizes a complete recording.
    pub fn transcribe(&self, samples: &[f32], language: &str, offset: f32) -> Result<String, JsError> {
        let mut words = Vec::new();
        for segment in segments::split_at_pauses(&self.vad, samples, segments::DEFAULT_PAUSE) {
            let offset = offset + segment.start as f32 / SAMPLE_RATE;
            let transcription = tinyasr::Transcription::new(&self.models, language, tinyasr::DEFAULT_BEAM);
            let mut transcription = transcription.map_err(|e| JsError::new(&e))?;
            transcription.push(&samples[segment]);
            transcription.finish();
            let found: Vec<_> = transcription.flatten().collect();
            words.extend(words_to_json(&found, offset).as_array().cloned().unwrap_or_default());
        }
        Ok(Value::from(words).to_string())
    }

    pub fn session(&self, language: &str, offset: f32) -> Result<Session, JsError> {
        // SAFETY: `Session` keeps this Rc next to the borrow and drops it last, and Models never moves inside an Rc.
        let models: &'static tinyasr::Models = unsafe { &*Rc::as_ptr(&self.models) };
        let options = tinyasr::Options { clock: Some(Box::new(|| now() / 1000.0)), ..Default::default() };
        let session = tinyasr::Session::new(models, language, options).map_err(|e| JsError::new(&e))?;
        Ok(Session { session, offset, _models: Rc::clone(&self.models) })
    }
}

/// Live recognition.
#[wasm_bindgen]
pub struct Session {
    session: tinyasr::Session<'static>, // borrows from `_models`, so it must be declared (and dropped) first
    offset: f32,
    _models: Rc<tinyasr::Models>,
}

#[wasm_bindgen]
impl Session {
    pub fn push(&mut self, samples: &[f32]) -> String {
        events_to_json(self.session.push(samples), self.offset)
    }

    pub fn finish(&mut self) -> String {
        events_to_json(self.session.finish(), self.offset)
    }
}

#[wasm_bindgen]
pub struct LanguageDetector {
    model: tinyasr::lid::Model,
}

#[wasm_bindgen]
impl LanguageDetector {
    #[wasm_bindgen(constructor)]
    pub fn new(lid: &[u8], vad: &[u8]) -> Result<LanguageDetector, JsError> {
        let mut model = tinyasr::lid::Model::from_bytes(lid).map_err(JsError::new)?;
        model.set_vad(vad).map_err(JsError::new)?;
        Ok(LanguageDetector { model })
    }

    /// Returns { language, probability, speechSeconds }. The language is null if there is no speech.
    pub fn detect(&self, samples: &[f32], candidates: &str) -> String {
        let speech = self.model.speech(samples).unwrap_or_default();
        let candidates: Vec<&str> = candidates.split(',').collect();
        let found = if speech.is_empty() { None } else { self.model.detect(&speech, &candidates) };
        let (language, probability) = found.map_or((None, 0.0), |(language, p)| (Some(language), p));
        json!({ "language": language, "probability": probability, "speechSeconds": speech.len() as f32 / SAMPLE_RATE })
            .to_string()
    }
}

/// Tells when a speaker has stopped.
#[wasm_bindgen]
pub struct PauseDetector {
    vad: tinyasr::Vad,
    state: tinyasr::VadState,
    pending: Vec<f32>,
    speaking: bool,
    spoke: bool,
    quiet: usize,
}

#[wasm_bindgen]
impl PauseDetector {
    #[wasm_bindgen(constructor)]
    pub fn new(vad: &[u8]) -> Result<PauseDetector, JsError> {
        let vad = tinyasr::Vad::from_onnx(vad).map_err(JsError::new)?;
        let state = tinyasr::VadState::new();
        Ok(PauseDetector { vad, state, pending: Vec::new(), speaking: false, spoke: false, quiet: 0 })
    }

    /// Returns true once after each stretch of speech, when it has been quiet for `pause` seconds.
    pub fn push(&mut self, samples: &[f32], pause: f32) -> bool {
        self.pending.extend_from_slice(samples);
        let whole = self.pending.len() / VAD_CHUNK * VAD_CHUNK;
        let mut stopped = false;
        for chunk in self.pending[..whole].chunks_exact(VAD_CHUNK) {
            self.speaking = segments::is_speech(self.vad.chunk(&mut self.state, chunk), self.speaking);
            if self.speaking {
                (self.spoke, self.quiet, stopped) = (true, 0, false);
            } else if self.spoke {
                self.quiet += VAD_CHUNK;
                if self.quiet as f32 >= pause * SAMPLE_RATE {
                    (self.spoke, stopped) = (false, true);
                }
            }
        }
        self.pending.drain(..whole);
        stopped
    }
}

/// Converts mono audio that arrives in chunks to 16 kHz.
#[wasm_bindgen]
pub struct Resampler(resampler::Resampler);

#[wasm_bindgen]
impl Resampler {
    #[wasm_bindgen(constructor)]
    pub fn new(sample_rate: u32) -> Resampler {
        Resampler(resampler::Resampler::new(sample_rate, tinyasr::SAMPLE_RATE))
    }

    pub fn push(&mut self, samples: &[f32]) -> Vec<f32> {
        self.0.push(samples)
    }

    pub fn flush(&mut self) -> Vec<f32> {
        self.0.flush()
    }
}
