import asyncio

import pytest

pytest.importorskip("livekit.agents")

from livekit import rtc
from livekit.agents import Agent, AgentSession, inference, stt
from livekit.agents.voice.io import AudioInput

from tinyasr_indic.livekit import STT

Kind = stt.SpeechEventType


@pytest.fixture
def plugin(models_dir):
    return STT("hi", models_dir=models_dir)


def to_frames(pcm, sample_rate=16000):
    size = sample_rate // 50 * 2  # 20 ms
    return [
        rtc.AudioFrame(pcm[i : i + size], sample_rate, 1, size // 2) for i in range(0, len(pcm) - size + 1, size)
    ]


def test_stream(plugin, get_speech):
    async def run():
        stream = plugin.stream()
        for _ in range(2):
            for frame in to_frames(get_speech("hi")):
                stream.push_frame(frame)
            stream.flush()
        stream.end_input()
        return [event async for event in stream]

    events = asyncio.run(run())
    finals = [event.alternatives[0] for event in events if event.type == Kind.FINAL_TRANSCRIPT]
    assert sum("मौसम" in final.text for final in finals) == 2
    assert any(event.type == Kind.INTERIM_TRANSCRIPT for event in events)
    assert finals[0].language == "hi"
    assert [final.start_time for final in finals] == sorted(final.start_time for final in finals)
    assert str(finals[0].words[0]) in finals[0].text
    usage = [event.recognition_usage.audio_duration for event in events if event.type == Kind.RECOGNITION_USAGE]
    assert sum(usage) == pytest.approx(2 * len(get_speech("hi")) / 32000, abs=0.1)


def test_recognize(plugin, get_speech):
    event = asyncio.run(plugin.recognize(to_frames(get_speech("hi"))))
    assert event.type == Kind.FINAL_TRANSCRIPT
    assert "मौसम" in event.alternatives[0].text


class RealTimeInput(AudioInput):
    """Plays audio at the speed a microphone would, then stays silent."""

    def __init__(self, pcm):
        super().__init__(label="test")
        self._frames = iter(to_frames(pcm + bytes(32000 * 30)))
        self._next_at = None

    async def __anext__(self):
        now = asyncio.get_running_loop().time()
        self._next_at = (self._next_at or now) + 0.02
        await asyncio.sleep(max(0, self._next_at - now))
        return next(self._frames)


def test_agent_session_gets_the_user_turn(plugin, get_speech):
    """A real agent session with LiveKit's own VAD: the whole path from microphone to finished user turn."""

    async def run():
        turn = asyncio.get_running_loop().create_future()

        class Listener(Agent):
            async def on_user_turn_completed(self, turn_ctx, new_message):
                if not turn.done():
                    turn.set_result(new_message.text_content)

        session = AgentSession(stt=plugin, vad=inference.VAD(), turn_handling={"turn_detection": "vad"})
        session.input.audio = RealTimeInput(get_speech("hi"))
        await session.start(Listener(instructions=""))
        try:
            return await asyncio.wait_for(turn, 25)
        finally:
            await session.aclose()

    assert "नमस्ते" in asyncio.run(run())
