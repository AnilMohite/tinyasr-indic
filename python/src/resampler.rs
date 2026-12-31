//! Changes the sample rate of audio that arrives in chunks, with a windowed-sinc filter.
use std::f64::consts::PI;

/// Zero crossings of the sinc on each side: more gives a sharper filter and more delay (2 ms for 8 kHz audio).
const ZERO_CROSSINGS: f64 = 16.0;

pub struct Resampler {
    /// One filter for each position an output sample can have between two input samples.
    filters: Vec<Vec<f32>>,
    /// Input samples to move forward per output sample, as a fraction: `step` / `filters.len()`.
    step: usize,
    /// Input samples the filter needs before and after an output sample.
    reach: usize,
    /// Input that is still needed. Starts with `reach` samples of silence.
    input: Vec<f32>,
    /// Place of the next output sample in `input`, in units of 1 / `filters.len()` samples.
    position: usize,
    received: usize,
    produced: usize,
}

impl Resampler {
    pub fn new(from: u32, to: u32) -> Self {
        let divisor = gcd(from, to);
        let (step, phases) = ((from / divisor) as usize, (to / divisor) as usize);
        let cutoff = (f64::from(to) / f64::from(from)).min(1.0); // when lowering the rate, drop what no longer fits
        let half_width = ZERO_CROSSINGS / cutoff;
        let reach = half_width.ceil() as usize;
        let filters = (0..phases).map(|phase| filter(phase as f64 / phases as f64, reach, half_width, cutoff)).collect();
        Self { filters, step, reach, input: vec![0.0; reach], position: reach * phases, received: 0, produced: 0 }
    }

    pub fn push(&mut self, samples: &[f32]) -> Vec<f32> {
        self.received += samples.len();
        self.input.extend_from_slice(samples);
        let output = self.read();
        self.produced += output.len();
        output
    }

    /// Returns the output still waiting for later input, and starts over.
    pub fn flush(&mut self) -> Vec<f32> {
        let phases = self.filters.len();
        let expected = (self.received * phases).div_ceil(self.step);
        self.input.resize(self.input.len() + self.reach + 1, 0.0);
        let mut output = self.read();
        output.truncate(expected - self.produced);
        self.input = vec![0.0; self.reach];
        self.position = self.reach * phases;
        (self.received, self.produced) = (0, 0);
        output
    }

    fn read(&mut self) -> Vec<f32> {
        let phases = self.filters.len();
        let mut output = Vec::new();
        while self.position / phases + self.reach < self.input.len() {
            let center = self.position / phases;
            let window = &self.input[center - self.reach..=center + self.reach];
            output.push(self.filters[self.position % phases].iter().zip(window).map(|(a, b)| a * b).sum());
            self.position += self.step;
        }
        let unused = (self.position / phases - self.reach).min(self.input.len());
        self.input.drain(..unused);
        self.position -= unused * phases;
        output
    }
}

/// Weights of the input samples around an output sample that lies `offset` (0 to 1) after the middle one.
fn filter(offset: f64, reach: usize, half_width: f64, cutoff: f64) -> Vec<f32> {
    let weights: Vec<f64> = (0..=2 * reach)
        .map(|i| {
            let x = i as f64 - reach as f64 - offset;
            if x.abs() >= half_width {
                return 0.0;
            }
            let sinc = if x == 0.0 { 1.0 } else { (PI * x * cutoff).sin() / (PI * x * cutoff) };
            sinc * (0.5 + 0.5 * (PI * x / half_width).cos())
        })
        .collect();
    let sum: f64 = weights.iter().sum(); // so that the volume stays the same
    weights.into_iter().map(|w| (w / sum) as f32).collect()
}

fn gcd(a: u32, b: u32) -> u32 {
    if b == 0 { a } else { gcd(b, a % b) }
}
