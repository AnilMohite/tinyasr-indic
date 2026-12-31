const SAMPLE_RATE = 16000;
const SILENCE_CHECK_SAMPLES = 2 * SAMPLE_RATE;
const SILENCE_PEAK = 0.001;

const getPeak = (samples) => samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);

async function openMicrophone(audioSettings, onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: audioSettings });
  const context = new AudioContext();
  const close = () => {
    stream.getTracks().forEach((track) => track.stop());
    return context.close();
  };

  try {
    await context.audioWorklet.addModule(new URL("recorder-worklet.js", import.meta.url));
    const recorder = new AudioWorkletNode(context, "recorder");
    recorder.port.onmessage = ({ data }) => onChunk(data);
    context.createMediaStreamSource(stream).connect(recorder);
    await context.resume();
  } catch (error) {
    await close();
    throw error;
  }
  return { close, name: stream.getAudioTracks()[0].label };
}

// Records 16 kHz mono audio. Calls onChunk(samples, peak) as audio arrives, and
// onSilent(microphoneName) if the microphone delivers no sound. Returns a function that stops recording.
export async function startRecorder({ onChunk, onSilent }) {
  if (!navigator.mediaDevices) {
    throw new Error("The microphone only works on http://localhost or an https:// address.");
  }

  let microphone = null;
  let stopped = false;
  let usesBrowserProcessing = false;
  let checkedSamples = 0;
  let highestPeak = 0;
  let checking = true;

  const handleChunk = (samples) => {
    if (stopped) return;
    const peak = getPeak(samples);
    checkedSamples += samples.length;
    highestPeak = Math.max(highestPeak, peak);
    onChunk(samples, peak);
    if (checking && checkedSamples >= SILENCE_CHECK_SAMPLES) checkForSilence();
  };

  // Some microphones are silent unless the browser processes their audio, so try that before giving up.
  async function checkForSilence() {
    checking = false;
    if (highestPeak >= SILENCE_PEAK) return;
    if (usesBrowserProcessing) {
      onSilent(microphone.name);
      return;
    }

    usesBrowserProcessing = true;
    try {
      await microphone.close();
      const reopened = await openMicrophone(true, handleChunk);
      if (stopped) {
        await reopened.close();
        return;
      }
      microphone = reopened;
      checkedSamples = 0;
      checking = true;
    } catch {
      onSilent(microphone.name);
    }
  }

  // The models were trained on unprocessed audio.
  microphone = await openMicrophone({ echoCancellation: false, noiseSuppression: false }, handleChunk);

  return async () => {
    stopped = true;
    await microphone.close().catch(() => {}); // it may already be closed while reopening
  };
}
