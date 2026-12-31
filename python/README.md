# tinyasr-indic (Python)

On-device speech to text for Hindi, Marathi, Urdu, Bengali, Gujarati, Punjabi, Odia, Assamese, Tamil, Telugu, Kannada,
Malayalam and English, built on Telegram's tinyasr. It includes a plugin for LiveKit Agents.

Not built yet: installing the models with pip, and ready-made packages (you need Rust).

## Set up

Needs [Rust](https://rustup.rs) and [uv](https://docs.astral.sh/uv/), and the models from `../scripts/download-models.sh`.

```bash
uv venv && uv pip install maturin pytest "livekit-agents>=1.9,<2"
uv run --no-project maturin develop --release
export TINYASR_INDIC_MODELS="$PWD/../public/models"   # or pass models_dir=... to STT
```

## LiveKit

```python
from livekit.agents import AgentSession, inference
from tinyasr_indic.livekit import STT

session = AgentSession(stt=STT(language="hi"), vad=inference.VAD(), llm=..., tts=...)
```

Keep a VAD in the session. The Indian language models cannot tell when a speaker has finished, so LiveKit's VAD tells
the plugin to make the text final. Without it, final text comes only after 1.6 seconds of silence.

The model takes about 0.3 seconds to load, so create `STT` before the call starts, for example in a prewarm function.

## Without a framework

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

For a complete example that you can run, see `test.py`: `.venv/bin/python test.py call.wav hi`.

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

To measure again: `python tests/fetch_samples.py`, then `python benchmarks/accuracy.py` (add `--live` to stream).

## Tests

```bash
uv run --no-project pytest
```

The tests make their speech with macOS voices, so most are skipped on other systems. They also use the ffmpeg command, and
Node.js for `test_matches_web_app`, which checks that Python and the web app give the same text.

`vendor/tinyasr` is an unmodified copy of the engine's source (Apache 2.0). `VENDORED_FROM` names the exact version.
