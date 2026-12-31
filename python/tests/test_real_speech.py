"""Checks accuracy on real recordings, on any system. Run tests/fetch_samples.py first."""

import asyncio
import unicodedata
from pathlib import Path

import pytest

from tinyasr_indic import LANGUAGES, STT

SAMPLES_DIR = Path(__file__).with_name("samples")


def to_words(text):
    text = unicodedata.normalize("NFKC", text).lower()
    return "".join(" " if unicodedata.category(c)[0] in "PS" else c for c in text).split()


@pytest.mark.parametrize("language", LANGUAGES)
def test_most_words_are_right(language):
    clips = sorted((SAMPLES_DIR / language).glob("*.wav"))[:3]
    if not clips:
        pytest.skip("samples are missing; run tests/fetch_samples.py")
    stt = STT(language)
    found = total = 0
    for clip in clips:
        expected = to_words(clip.with_suffix(".txt").read_text(encoding="utf-8"))
        recognized = set(to_words(stt.transcribe(clip).text))
        found += sum(word in recognized for word in expected)
        total += len(expected)
    assert found / total > 0.6


def test_livekit_stream():
    pytest.importorskip("livekit.agents")
    from livekit import rtc
    from livekit.agents import stt as lk

    from tinyasr_indic.audio import read_audio
    from tinyasr_indic.livekit import STT as LiveKitSTT

    clip = SAMPLES_DIR / "hi" / "00.wav"
    if not clip.exists():
        pytest.skip("samples are missing; run tests/fetch_samples.py")
    pcm = read_audio(clip)

    async def run():
        stream = LiveKitSTT("hi").stream()
        for i in range(0, len(pcm) - 639, 640):
            stream.push_frame(rtc.AudioFrame(pcm[i : i + 640], 16000, 1, 320))
        stream.end_input()
        return [event.alternatives[0].text async for event in stream if event.type == lk.SpeechEventType.FINAL_TRANSCRIPT]

    recognized = set(to_words(" ".join(asyncio.run(run()))))
    expected = to_words(clip.with_suffix(".txt").read_text(encoding="utf-8"))
    assert sum(word in recognized for word in expected) / len(expected) > 0.6
