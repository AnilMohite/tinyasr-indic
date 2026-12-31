//! Splits a recording at its pauses.
use std::ops::Range;

use tinyasr::{SAMPLE_RATE, Vad, VadState};

/// Of 0.5, 0.8, 1.2 and 3 s, this lost the least speech on a real phone call, and nothing on FLEURS.
pub const DEFAULT_PAUSE: f32 = 0.8;

const CHUNK: usize = 512; // what Silero VAD takes at a time
const SPEECH_STARTS: f32 = 0.5;
const SPEECH_ENDS: f32 = 0.35;
const PADDING: usize = SAMPLE_RATE as usize * 3 / 10; // kept around speech, so that no word loses its edges

/// Whether a chunk is speech, given its probability and whether the one before it was.
pub fn is_speech(probability: f32, was_speech: bool) -> bool {
    probability > if was_speech { SPEECH_ENDS } else { SPEECH_STARTS }
}

/// Returns the sample ranges that contain speech, split wherever there is no speech for `pause` seconds.
pub fn split_at_pauses(vad: &Vad, samples: &[f32], pause: f32) -> Vec<Range<usize>> {
    let pause = (pause * SAMPLE_RATE as f32) as usize;
    let mut state = VadState::new();
    let mut speaking = false;
    let mut segments: Vec<Range<usize>> = Vec::new();
    for (i, chunk) in samples.chunks_exact(CHUNK).enumerate() {
        let probability = vad.chunk(&mut state, chunk);
        speaking = is_speech(probability, speaking);
        if !speaking {
            continue;
        }
        let (start, end) = (i * CHUNK, (i + 1) * CHUNK);
        match segments.last_mut() {
            Some(last) if start - last.end < pause => last.end = end,
            _ => segments.push(start..end),
        }
    }
    let padding = PADDING.min(pause / 2); // so that segments never overlap
    segments.into_iter().map(|s| s.start.saturating_sub(padding)..(s.end + padding).min(samples.len())).collect()
}
