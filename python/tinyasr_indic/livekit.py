"""LiveKit Agents plugin. Install it with: pip install "tinyasr-indic[livekit]"

    from tinyasr_indic.livekit import STT

    session = AgentSession(stt=STT(language="hi"), vad=..., llm=..., tts=...)

The session needs a VAD: LiveKit uses it to tell this plugin that the speaker has stopped, which makes the text final.
"""

import asyncio
from collections.abc import Iterable
from pathlib import Path

from livekit import rtc
from livekit.agents import DEFAULT_API_CONNECT_OPTIONS, APIConnectOptions, LanguageCode, stt, utils
from livekit.agents.types import NOT_GIVEN, NotGivenOr, TimedString
from livekit.agents.utils import is_given

from . import stt as core
from .audio import SAMPLE_RATE


class STT(stt.STT):
    """Speech to text on this machine. See tinyasr_indic.STT for the options."""

    def __init__(
        self,
        language: str = core.AUTO,
        *,
        languages: Iterable[str] | None = None,
        models_dir: str | Path | None = None,
        threads: int = 1,
    ):
        super().__init__(
            capabilities=stt.STTCapabilities(
                streaming=True, interim_results=True, aligned_transcript="word", manual_flush=True
            )
        )
        self._options = {"models_dir": models_dir, "threads": threads}
        self._stt = core.STT(language, languages=languages, **self._options)

    @property
    def model(self) -> str:
        return "tinyasr"

    @property
    def provider(self) -> str:
        return "tinyasr-indic"

    def _get_stt(self, language: NotGivenOr[str]) -> core.STT:
        if not is_given(language) or language == self._stt.language:
            return self._stt
        return core.STT(language, **self._options)

    async def _recognize_impl(
        self, buffer: utils.AudioBuffer, *, language: NotGivenOr[str] = NOT_GIVEN, conn_options: APIConnectOptions
    ) -> stt.SpeechEvent:
        frame = utils.audio.downmix_to_mono(rtc.combine_audio_frames(buffer))
        recognizer = self._get_stt(language)
        transcript = await asyncio.to_thread(
            recognizer.transcribe, bytes(frame.data), sample_rate=frame.sample_rate
        )
        return _to_event(transcript)

    def stream(
        self,
        *,
        language: NotGivenOr[str] = NOT_GIVEN,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> "SpeechStream":
        return SpeechStream(self, self._get_stt(language), conn_options)


class SpeechStream(stt.RecognizeStream):
    def __init__(self, plugin: STT, recognizer: core.STT, conn_options: APIConnectOptions):
        super().__init__(stt=plugin, conn_options=conn_options, sample_rate=SAMPLE_RATE)
        self._recognizer = recognizer

    async def _run(self) -> None:
        stream = self._recognizer.stream()
        duration = 0.0
        # Recognition runs in a thread, so that it never holds up the agent's audio.
        async for item in self._input_ch:
            if isinstance(item, rtc.AudioFrame):
                duration += item.duration
                self._send(await asyncio.to_thread(stream.push, bytes(item.data)))
                continue
            self._send(await asyncio.to_thread(stream.flush))
            if duration:
                usage = stt.RecognitionUsage(audio_duration=duration)
                self._event_ch.send_nowait(
                    stt.SpeechEvent(type=stt.SpeechEventType.RECOGNITION_USAGE, recognition_usage=usage)
                )
                duration = 0.0

    def _send(self, transcripts: list[core.Transcript]) -> None:
        for transcript in transcripts:
            self._event_ch.send_nowait(_to_event(transcript, self.start_time_offset))


def _to_event(transcript: core.Transcript, offset: float = 0.0) -> stt.SpeechEvent:
    words = transcript.words
    kinds = stt.SpeechEventType
    data = stt.SpeechData(
        language=LanguageCode(transcript.language or "und"),  # undetermined: there was no speech
        text=transcript.text,
        start_time=words[0].start + offset if words else 0.0,
        end_time=words[-1].end + offset if words else 0.0,
        words=[
            TimedString(word.text, start_time=word.start + offset, end_time=word.end + offset, start_time_offset=offset)
            for word in words
        ],
    )
    return stt.SpeechEvent(
        type=kinds.FINAL_TRANSCRIPT if transcript.is_final else kinds.INTERIM_TRANSCRIPT, alternatives=[data]
    )
