//! Python bindings for tinyasr (speech to text) and tinylid (language detection).
//!
//! Audio is always 16 kHz mono signed 16-bit little-endian PCM, as `bytes`. `Resampler` converts other sample rates.
//! Slow calls release the GIL, so other Python threads keep running.
mod resampler;
mod segments;

use std::sync::Arc;

use pyo3::exceptions::{PyRuntimeError, PyValueError};
use pyo3::prelude::*;

/// Of 0.5, 0.8, 1.2 and 3 s, this lost the least speech on a real phone call, and nothing on FLEURS.
const DEFAULT_PAUSE: f32 = 0.8;

/// Decodes PCM the way browsers do: each sample divided by 32768.
fn decode_pcm(pcm: &[u8]) -> PyResult<Vec<f32>> {
    if pcm.len() % 2 != 0 {
        return Err(PyValueError::new_err("audio must be 16-bit PCM, but it has an odd number of bytes"));
    }
    Ok(pcm.chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect())
}

fn encode_pcm(samples: &[f32]) -> Vec<u8> {
    samples.iter().flat_map(|s| ((s * 32768.0).round() as i16).to_le_bytes()).collect() // `as` clamps
}

/// A recognized word. Times are in seconds from the start of the audio.
#[pyclass(frozen, get_all, from_py_object, module = "tinyasr_indic")]
#[derive(Clone)]
struct Word {
    text: String,
    start: f32,
    end: f32,
    /// Whether the word is written without a space before it.
    join: bool,
}

#[pymethods]
impl Word {
    fn __repr__(&self) -> String {
        format!("Word({:?}, {:.2}, {:.2})", self.text, self.start, self.end)
    }
}

fn to_words(words: Vec<tinyasr::Word>, offset: f32) -> Vec<Word> {
    let convert = |w: tinyasr::Word| Word { text: w.text, start: w.start + offset, end: w.end + offset, join: w.join };
    words.into_iter().map(convert).collect()
}

/// What live recognition reports.
#[pyclass(frozen, module = "tinyasr_indic")]
enum Event {
    /// Final words, to append to the ones before them.
    Commit { words: Vec<Word> },
    /// Words that may still change. They replace the previous Partial.
    Partial { words: Vec<Word> },
    /// How likely it is, at a pause, that the speaker has finished (0 to 1). Only some models report this, and the
    /// Indian language ones do not: they make words final after 1.6 s of silence, or when `finish` is called.
    EndOfTurn { at: f32, probability: f32 },
}

fn to_events(events: Vec<tinyasr::Event>, offset: f32) -> PyResult<Vec<Event>> {
    events
        .into_iter()
        .map(|event| match event {
            tinyasr::Event::Commit(words) => Ok(Event::Commit { words: to_words(words, offset) }),
            tinyasr::Event::Partial { mut open, tail } => {
                open.extend(tail);
                Ok(Event::Partial { words: to_words(open, offset) })
            }
            tinyasr::Event::Eou { at, p } => Ok(Event::EndOfTurn { at: at + offset, probability: p }),
            // Only sent when a paragraph model is loaded, which this binding never does.
            tinyasr::Event::Replace(_) => Err(PyRuntimeError::new_err("unexpected Replace event")),
        })
        .collect()
}

/// A loaded speech model. One model can serve many sessions at the same time.
#[pyclass(frozen, module = "tinyasr_indic")]
struct Model {
    models: Arc<tinyasr::Models>,
    vad: tinyasr::Vad,
}

#[pymethods]
impl Model {
    /// Takes the uncompressed contents of a .tzf file and of silero_vad.onnx.
    #[new]
    #[pyo3(signature = (asr, vad, *, threads = 1))]
    fn new(py: Python<'_>, asr: &[u8], vad: &[u8], threads: usize) -> PyResult<Self> {
        let mut models = py.detach(|| tinyasr::Models::load(tinyasr::Files { asr, vad })).map_err(PyValueError::new_err)?;
        models.set_threads(threads);
        let vad = tinyasr::Vad::from_onnx(vad).map_err(PyValueError::new_err)?;
        Ok(Self { models: Arc::new(models), vad })
    }

    #[getter]
    fn languages(&self) -> Vec<String> {
        self.models.langs().into_iter().map(String::from).collect()
    }

    /// Starts live recognition in one language. `offset` (seconds) is added to every time it reports.
    #[pyo3(signature = (language, *, beam = tinyasr::DEFAULT_BEAM, offset = 0.0))]
    fn session(&self, language: &str, beam: usize, offset: f32) -> PyResult<Session> {
        // SAFETY: `Session` keeps this Arc next to the borrow and drops it last, and Models never moves inside an Arc.
        let models: &'static tinyasr::Models = unsafe { &*Arc::as_ptr(&self.models) };
        let options = tinyasr::Options { beam: beam.max(1), ..Default::default() };
        let session = tinyasr::Session::new(models, language, options).map_err(PyValueError::new_err)?;
        Ok(Session { session: SendSession(session), offset, finished: false, _models: Arc::clone(&self.models) })
    }

    /// Recognizes a complete recording. Sentences are split wherever nobody speaks for `pause` seconds.
    /// `offset` (seconds) is added to every time.
    #[pyo3(signature = (pcm, language, *, beam = tinyasr::DEFAULT_BEAM, pause = DEFAULT_PAUSE, offset = 0.0))]
    fn transcribe(
        &self,
        py: Python<'_>,
        pcm: &[u8],
        language: &str,
        beam: usize,
        pause: f32,
        offset: f32,
    ) -> PyResult<Vec<Word>> {
        let samples = decode_pcm(pcm)?;
        let words = py.detach(|| {
            // Without an end-of-turn head, tinyasr itself splits only at 3 s of silence. It then reads short turns of
            // different speakers as one sentence, and leaves some of them out.
            let mut words = Vec::new();
            for segment in segments::split_at_pauses(&self.vad, &samples, pause) {
                let offset = offset + segment.start as f32 / tinyasr::SAMPLE_RATE as f32;
                let mut transcription = tinyasr::Transcription::new(&self.models, language, beam)?;
                transcription.push(&samples[segment]);
                transcription.finish();
                words.extend(to_words(transcription.flatten().collect(), offset));
            }
            Ok::<_, String>(words)
        });
        words.map_err(PyValueError::new_err)
    }
}

struct SendSession(tinyasr::Session<'static>);

// SAFETY: the only part of a tinyasr session that is not Send is `Options::clock`, which is never set here.
unsafe impl Send for SendSession {}
// SAFETY: every method that touches the session takes `&mut self`, so it is never used from two threads at once.
unsafe impl Sync for SendSession {}

/// Live recognition of one audio stream. Not for use from several threads at the same time.
#[pyclass(module = "tinyasr_indic")]
struct Session {
    session: SendSession, // borrows from `_models`, so it must be declared (and dropped) first
    offset: f32,
    finished: bool,
    _models: Arc<tinyasr::Models>,
}

#[pymethods]
impl Session {
    fn push(&mut self, py: Python<'_>, pcm: &[u8]) -> PyResult<Vec<Event>> {
        if self.finished {
            return Err(PyRuntimeError::new_err("the session is finished; start a new one"));
        }
        let samples = decode_pcm(pcm)?;
        let session = &mut self.session;
        let events = py.detach(move || {
            let session = session; // capture the Send wrapper, not its field
            session.0.push(&samples)
        });
        to_events(events, self.offset)
    }

    /// Makes the remaining words final. Does nothing if called again.
    fn finish(&mut self, py: Python<'_>) -> PyResult<Vec<Event>> {
        if self.finished {
            return Ok(Vec::new());
        }
        self.finished = true;
        let session = &mut self.session;
        let events = py.detach(move || {
            let session = session;
            session.0.finish()
        });
        to_events(events, self.offset)
    }
}

/// Detects which language is spoken.
#[pyclass(frozen, module = "tinyasr_indic")]
struct LanguageDetector {
    model: tinyasr::lid::Model,
}

#[pymethods]
impl LanguageDetector {
    /// Takes the uncompressed contents of tinylid.bin and of silero_vad.onnx.
    #[new]
    fn new(py: Python<'_>, lid: &[u8], vad: &[u8]) -> PyResult<Self> {
        let model = py.detach(|| {
            let mut model = tinyasr::lid::Model::from_bytes(lid)?;
            model.set_vad(vad)?;
            Ok::<_, &str>(model)
        });
        Ok(Self { model: model.map_err(PyValueError::new_err)? })
    }

    /// Returns only the parts of the audio that contain speech.
    fn extract_speech(&self, py: Python<'_>, pcm: &[u8]) -> PyResult<Vec<u8>> {
        let samples = decode_pcm(pcm)?;
        let ranges = py.detach(|| self.model.speech_ranges(&samples)).unwrap_or_default();
        Ok(ranges.into_iter().flat_map(|(start, end)| &pcm[start * 2..end * 2]).copied().collect())
    }

    /// Returns the likeliest candidate and its probability, or None if there is no speech.
    fn detect(&self, py: Python<'_>, pcm: &[u8], candidates: Vec<String>) -> PyResult<Option<(String, f32)>> {
        let samples = decode_pcm(pcm)?;
        let candidates: Vec<&str> = candidates.iter().map(String::as_str).collect();
        Ok(py.detach(|| self.model.detect(&samples, &candidates)))
    }
}

/// Converts mono 16-bit PCM that arrives in chunks to 16 kHz.
#[pyclass(module = "tinyasr_indic")]
struct Resampler(resampler::Resampler);

#[pymethods]
impl Resampler {
    #[new]
    fn new(sample_rate: u32) -> PyResult<Self> {
        if !(4_000..=192_000).contains(&sample_rate) {
            return Err(PyValueError::new_err("sample_rate must be between 4000 and 192000"));
        }
        Ok(Self(resampler::Resampler::new(sample_rate, tinyasr::SAMPLE_RATE)))
    }

    fn push(&mut self, pcm: &[u8]) -> PyResult<Vec<u8>> {
        Ok(encode_pcm(&self.0.push(&decode_pcm(pcm)?)))
    }

    /// Returns the last samples and gets ready for new audio.
    fn flush(&mut self) -> Vec<u8> {
        encode_pcm(&self.0.flush())
    }
}

#[pymodule]
fn _native(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_class::<Word>()?;
    module.add_class::<Event>()?;
    module.add_class::<Model>()?;
    module.add_class::<Session>()?;
    module.add_class::<Resampler>()?;
    module.add_class::<LanguageDetector>()
}
