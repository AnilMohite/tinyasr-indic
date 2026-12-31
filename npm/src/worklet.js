// Collects microphone audio into chunks of about 40 ms.
class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Float32Array(Math.round(sampleRate / 25));
    this.length = 0;
  }

  process([input]) {
    if (!input.length) return true;
    for (let i = 0; i < input[0].length; i++) {
      let sum = 0;
      for (const channel of input) sum += channel[i];
      this.chunk[this.length++] = sum / input.length;
      if (this.length === this.chunk.length) {
        this.port.postMessage(this.chunk.slice());
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor("tinyasr-indic-recorder", RecorderProcessor);
