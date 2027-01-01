# tinyasr-indic

| | |
|---|---|
| **Demo** | https://anilmohite.github.io/tinyasr-indic/ |
| **GitHub** | https://github.com/AnilMohite/tinyasr-indic |
| **Python** | https://pypi.org/project/tinyasr-indic/ |
| **npm** | https://www.npmjs.com/package/tinyasr-indic |

[![PyPI](https://img.shields.io/pypi/v/tinyasr-indic)](https://pypi.org/project/tinyasr-indic/)
[![npm](https://img.shields.io/npm/v/tinyasr-indic)](https://www.npmjs.com/package/tinyasr-indic)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**Free speech to text for Indian languages that runs on your own machine or in the browser.** No API key, no GPU, and
audio is not sent anywhere.

Hindi · Marathi · Urdu · Bengali · Gujarati · Punjabi · Odia · Assamese · Tamil · Telugu · Kannada · Malayalam · English

## Python

```bash
pip install tinyasr-indic
```

```python
from tinyasr_indic import STT

print(STT("hi").transcribe("call.mp3").text)
```

## Websites

```bash
npm install tinyasr-indic
```

```js
import { createSTT } from "tinyasr-indic";

const stt = await createSTT({ language: "hi" });
const { text } = await stt.transcribe(file); // from <input type="file">
```

## LiveKit voice agents

```bash
pip install "tinyasr-indic[livekit]"
```

```python
from livekit.agents import AgentSession, inference
from tinyasr_indic.livekit import STT

session = AgentSession(stt=STT(language="hi"), vad=inference.VAD(), llm=..., tts=...)
```

## Learn more

| | |
|---|---|
| [Examples](examples/README.md) | Code to copy: files, live audio, a voice agent, a web page and React |
| [Python guide](python/README.md) | Live audio, language detection and accuracy |
| [Website guide](npm/README.md) | Microphone, hosting the models yourself and supported browsers |
| [Web app](WEB_APP.md) | The one-page app in this repository |
| [Architecture](ARCHITECTURE.md) | How the web app works inside |

## Accuracy

Word error rate on ten FLEURS clips per language (lower is better). This is a small sample of people reading aloud, so
expect several points of difference on other audio.

| hi | mr | ur | bn | gu | pa | or | as | ta | te | kn | ml | en |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 10% | 23% | 15% | 13% | 20% | 19% | 19% | 18% | 29% | 20% | 12% | 27% | 11% |

Give the language when you know it. Automatic detection is less reliable, especially on phone calls.

## Help and ideas

Found a problem, or is a word always wrong? [Open an issue](https://github.com/AnilMohite/tinyasr-indic/issues). Do not
attach private recordings. To work on the code, see the development notes for [Python](python/DEVELOPMENT.md) and
[npm](npm/DEVELOPMENT.md).

## Credits

Built on [tinyasr](https://github.com/dkaraush/tinyasr), the speech recognition engine and models from Telegram
(Apache 2.0), and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT). This is an independent project, not made
or endorsed by Telegram.
