// Transcribes 16 kHz mono 16-bit PCM from stdin with the web app's own code and prints the final text.
// Usage: node web_transcribe.mjs <language> < audio.pcm
import { readFile } from "node:fs/promises";

globalThis.fetch = async (url) => new Response(await readFile(url)); // Node cannot fetch file:// addresses

const web = new URL("../../public/js/", import.meta.url);
const { fetchModel, loadEngine } = await import(new URL("wasm-engine.js", web));
const { createSpeechRecognizer } = await import(new URL("speech-recognizer.js", web));
const { createTranscript } = await import(new URL("transcript.js", web));

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const pcm = Buffer.concat(chunks);
const samples = Float32Array.from({ length: pcm.length / 2 }, (_, i) => pcm.readInt16LE(i * 2) / 32768);

const recognizer = createSpeechRecognizer(await loadEngine(), await fetchModel("silero_vad.onnx.gz"));
const session = await recognizer.startSession(process.argv[2]);
const transcript = createTranscript({}, {});
for (let i = 0; i < samples.length; i += 640) transcript.apply(session.push(samples.slice(i, i + 640)));
transcript.apply(session.finish());
process.stdout.write(transcript.getText());
