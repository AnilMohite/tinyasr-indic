import workletSource from "worklet-source";

const SILENCE_CHECK_SECONDS = 2;
const SILENCE_PEAK = 0.001;

// Records mono audio at `sampleRate`. Calls onAudio(samples) as it arrives, and onError(error) if the microphone stops
// working. `start` must be called from a click, or some browsers keep the audio paused.
export class Microphone {
  constructor(onAudio, onError) {
    if (!navigator.mediaDevices) throw new Error("The microphone only works on https:// pages and on localhost.");
    this.onAudio = onAudio;
    this.onError = onError;
    this.context = new AudioContext();
    this.sampleRate = this.context.sampleRate;
    this.checkedSamples = 0;
    this.peak = 0;
    this.closed = false;
  }

  async start() {
    const url = URL.createObjectURL(new Blob([workletSource], { type: "text/javascript" }));
    try {
      // The models were trained on audio without browser processing.
      await this.open({ echoCancellation: false, noiseSuppression: false });
      await this.context.audioWorklet.addModule(url);
      this.recorder = new AudioWorkletNode(this.context, "tinyasr-indic-recorder", { numberOfOutputs: 0 });
      this.recorder.port.onmessage = ({ data }) => this.receive(data);
      this.source.connect(this.recorder);
      await this.context.resume();
    } catch (error) {
      await this.stop();
      throw error;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async open(audio) {
    const media = await navigator.mediaDevices.getUserMedia({ audio });
    if (this.closed) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    this.media = media;
    this.source = this.context.createMediaStreamSource(media);
    media.getAudioTracks()[0].onended = () => this.onError(new Error("The microphone was disconnected."));
  }

  receive(samples) {
    if (this.closed) return;
    if (this.checkedSamples !== null) {
      this.checkedSamples += samples.length;
      for (const sample of samples) this.peak = Math.max(this.peak, Math.abs(sample));
      if (this.checkedSamples >= SILENCE_CHECK_SECONDS * this.sampleRate) this.checkForSilence();
    }
    this.onAudio(samples);
  }

  // Some microphones are silent unless the browser processes their audio, so try that before giving up.
  async checkForSilence() {
    this.checkedSamples = null;
    if (this.peak >= SILENCE_PEAK) return;
    const name = this.media.getAudioTracks()[0].label;
    const silent = () => this.onError(new Error(`No sound from "${name}". Check that it is not muted.`));
    if (this.triedProcessing) return silent();
    this.triedProcessing = true;
    try {
      this.release();
      await this.open(true);
      if (this.closed) return;
      this.source.connect(this.recorder);
      this.checkedSamples = 0;
    } catch {
      silent();
    }
  }

  release() {
    this.source?.disconnect();
    this.media?.getTracks().forEach((track) => track.stop()); // does not fire `ended`
  }

  async stop() {
    if (this.closed) return;
    this.closed = true;
    this.release();
    await this.context.close();
  }
}
