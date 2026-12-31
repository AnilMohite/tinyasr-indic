"""Reads audio as 16 kHz mono 16-bit PCM."""

from pathlib import Path
from typing import BinaryIO

import av

from ._native import Resampler

SAMPLE_RATE = 16000


def resample(pcm: bytes, sample_rate: int) -> bytes:
    if sample_rate == SAMPLE_RATE:
        return pcm
    resampler = Resampler(sample_rate)
    return resampler.push(pcm) + resampler.flush()


def read_audio(source: str | Path | BinaryIO) -> bytes:
    """Reads the first audio track of a file in any common format, such as MP3, M4A, WAV, OGG, WebM or MP4."""
    if isinstance(source, (str, Path)):
        source = Path(source)
        if not source.is_file():
            raise FileNotFoundError(f"No such audio file: {source}")
        with source.open("rb") as file:
            return read_audio(file)
    try:
        with av.open(source) as container:
            if not container.streams.audio:
                raise ValueError("The file has no audio.")
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            pcm = bytearray()
            for frame in container.decode(audio=0):
                for converted in resampler.resample(frame):
                    pcm += _to_bytes(converted)
            for converted in resampler.resample(None):
                pcm += _to_bytes(converted)
            return bytes(pcm)
    except av.FFmpegError as error:
        raise ValueError(f"Could not read the audio: {error}") from error


def _to_bytes(frame: av.AudioFrame) -> bytes:
    return bytes(frame.planes[0])[: frame.samples * 2]  # planes can have padding at the end
