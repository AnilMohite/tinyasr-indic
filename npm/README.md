# tinyasr-indic

Speech to text for Hindi, Marathi, Urdu, Bengali, Gujarati, Punjabi, Odia, Assamese, Tamil, Telugu, Kannada, Malayalam
and English, that runs in the browser. No server, no API key, and audio never leaves the user's device.

[Try it in your browser](https://anilmohite.github.io/tinyasr-indic/) ·
[Examples](https://github.com/AnilMohite/tinyasr-indic/tree/main/examples) ·
[GitHub](https://github.com/AnilMohite/tinyasr-indic)

```bash
npm install tinyasr-indic
```

```js
import { createSTT } from "tinyasr-indic";

const stt = await createSTT({ language: "hi" });
const { text } = await stt.transcribe(file); // from <input type="file">
```

It works with React, Next.js, Vue, Vite and others, with no bundler setup. Call `createSTT` in the browser, for example
in a click handler, not while a page is rendered on the server.

## Use

Create one `stt` and reuse it.

```js
const stt = await createSTT({
  language: "hi",
  onProgress: ({ loaded, total }) => console.log(`${loaded} of ${total} bytes`),
});

// A recording: a File, Blob, ArrayBuffer, AudioBuffer, or Float32Array of mono samples
const { text, words, language } = await stt.transcribe(file);

// The microphone (call it from a click)
const microphone = await stt.listen({
  onText: ({ text, isFinal }) => console.log(text, isFinal),
  onError: (error) => console.error(error),
});
await microphone.stop(); // resolves when the last text has arrived

// Other live audio, such as a call
const stream = stt.stream({ sampleRate: 48000, onText: ({ text, isFinal }) => console.log(text, isFinal) });
await stream.push(samples); // Float32Array, mono
await stream.flush(); // the speaker stopped: makes the text final now
await stream.close();

stt.close(); // frees the memory
```

Text with `isFinal: false` may still change, and the next text replaces it. Live text becomes final after a pause of 0.8
seconds.

## Models

The first use of a language downloads its model from Hugging Face (32 to 39 MB). The browser keeps it for the next
visit. To serve the models yourself, put the files from
[this folder](https://huggingface.co/TelegramMessenger/TinyASR/tree/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models) on
your server and pass `modelsUrl: "/models"`. You need `silero_vad.onnx.gz`, `tinylid.bin.gz` (for language detection) and:

| Languages | File |
|---|---|
| hi, mr, ur | `hi-mr-ur.tzf.gz` |
| bn, gu, pa, or, as | `gu-bn-pa-si-or-as.tzf.gz` |
| ta, te, kn, ml | `ta-te-kn-ml.tzf.gz` |
| en | `en-es-it-pt.tzf.gz` |

## Requirements

- Chrome or Edge 93, Firefox 113, Safari 16.4, or newer.
- The microphone needs an `https://` page or `localhost`.
- If your site sends a Content-Security-Policy, allow `script-src 'wasm-unsafe-eval' blob:`, `worker-src blob:` and
  `connect-src https://huggingface.co https://*.hf.co`.

## Language detection

`createSTT()` detects the language. Give the language if you know it: detection is right for about 85% of clear
10-second clips, but for only about half of them after 1.5 seconds of speech, and noisy phone calls are harder still. If
you know which languages to expect, `createSTT({ languages: ["hi", "en"] })` is more reliable.

Live text starts once the language is clear, or at the first pause. One language is used per recording. Hindi mixed with
English words works with `language: "hi"`.

## Accuracy

Word error rate on ten FLEURS clips per language, measured with the
[Python package](https://pypi.org/project/tinyasr-indic/), which uses the same engine and models. This is a small sample
of people reading aloud, so expect several points of difference on other audio.

| hi | mr | ur | bn | gu | pa | or | as | ta | te | kn | ml | en |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 10% | 23% | 15% | 13% | 20% | 19% | 19% | 18% | 29% | 20% | 12% | 27% | 11% |

## Credits

Built on [tinyasr](https://github.com/dkaraush/tinyasr), the speech recognition engine and models from Telegram
(Apache 2.0), and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT). This is an independent project, not made
or endorsed by Telegram.
