const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 640; // 40 ms at 16 kHz

// Converts microphone audio from the device's sample rate to 16 kHz mono chunks.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_RATE;
    this.position = 0; // next output sample, measured in input samples from the current block
    this.previousRaw = 0;
    this.previousSmoothed = 0;
    this.output = [];
  }

  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;

    const smoothed = this.smooth(input);
    while (this.position < input.length - 1) {
      const index = Math.floor(this.position);
      const fraction = this.position - index;
      const left = index < 0 ? this.previousSmoothed : smoothed[index];
      this.output.push(left + (smoothed[index + 1] - left) * fraction);
      this.position += this.step;
    }
    this.position -= input.length;
    this.previousRaw = input[input.length - 1];
    this.previousSmoothed = smoothed[input.length - 1];

    if (this.output.length >= CHUNK_SAMPLES) {
      const chunk = Float32Array.from(this.output);
      this.output = [];
      this.port.postMessage(chunk, [chunk.buffer]);
    }
    return true;
  }

  // A 3-sample average, which reduces aliasing when the rate is at least halved.
  smooth(input) {
    if (this.step < 2) return input;
    return input.map((sample, i) => {
      const before = i > 0 ? input[i - 1] : this.previousRaw;
      const after = i + 1 < input.length ? input[i + 1] : sample;
      return (before + sample + after) / 3;
    });
  }
}

registerProcessor("recorder", RecorderProcessor);
