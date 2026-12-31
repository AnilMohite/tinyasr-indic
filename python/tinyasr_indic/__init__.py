"""On-device speech to text for Indian languages."""

from ._native import Word
from .languages import LANGUAGES
from .stt import STT, Stream, Transcript

__all__ = ["LANGUAGES", "STT", "Stream", "Transcript", "Word"]
