# tinyasr-indic

Speech to text for Hindi, Marathi, Urdu, Bengali, Gujarati, Punjabi, Odia, Assamese, Tamil, Telugu, Kannada, Malayalam
and English, that runs on your own machine. No API key, no GPU, and audio is not sent anywhere.

[Try it in your browser](https://anilmohite.github.io/tinyasr-indic/) ·
[Examples](https://github.com/AnilMohite/tinyasr-indic/tree/main/examples) ·
[GitHub](https://github.com/AnilMohite/tinyasr-indic)

```bash
pip install tinyasr-indic
```

This also installs the models (about 150 MB), so it works offline from then on. Needs Python 3.10 or newer.

```python
from tinyasr_indic import STT

print(STT("hi").transcribe("call.mp3").text)
```

## Use

```python
from tinyasr_indic import STT

stt = STT("hi")
print(stt.transcribe("call.mp3").text)   # a path or open file: MP3, M4A, WAV, OGG, WebM, MP4 and more

stream = stt.stream(sample_rate=8000)    # live mono 16-bit PCM, here from a phone line
for chunk in phone_audio:                # your audio source: pieces of PCM bytes as they arrive
    for transcript in stream.push(chunk):
        print(transcript.text, transcript.is_final)
stream.flush()                           # the speaker stopped: returns the last final text
```

## LiveKit

```bash
pip install "tinyasr-indic[livekit]"
```

```python
from livekit.agents import AgentSession, inference
from tinyasr_indic.livekit import STT

session = AgentSession(stt=STT(language="hi"), vad=inference.VAD(), llm=..., tts=...)
```

Keep a VAD in the session. The Indian language models cannot tell when a speaker has finished, so LiveKit's VAD tells
the plugin to make the text final. Without it, final text comes only after 1.6 seconds of silence.

The model takes about 0.3 seconds to load, so create `STT` before the call starts, for example in a prewarm function.

## Language detection

`STT()` detects the language, and `transcript.language` tells which one it was. Give the language if you know it:
detection is right for about 85% of clear 10-second clips, but for only about half of them after 1.5 seconds of
speech, and noisy phone calls are harder still. If you know which languages to expect, `STT(languages=["hi", "en"])`
is more reliable.

A live stream sends no text until it is sure of the language or you call `flush()`, which uses the best guess so far.
One language is used per recording. Hindi mixed with English words works with `STT("hi")`.

## Accuracy

Word error rate on ten FLEURS clips per language. This is a small sample of people reading aloud, so expect several
points of difference on other audio. "Phone" is the same audio as 8 kHz mu-law.

| | hi | mr | ur | bn | gu | pa | or | as | ta | te | kn | ml | en |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Normal | 10% | 23% | 15% | 13% | 20% | 19% | 19% | 18% | 29% | 20% | 12% | 27% | 11% |
| Phone | 11% | 27% | 16% | 11% | 20% | 22% | 23% | 21% | 32% | 21% | 12% | 27% | 15% |

## Credits

Built on [tinyasr](https://github.com/dkaraush/tinyasr), the speech recognition engine and models from Telegram
(Apache 2.0), and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT). This is an independent project, not made
or endorsed by Telegram.
