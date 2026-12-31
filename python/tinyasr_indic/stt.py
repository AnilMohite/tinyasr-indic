"""Speech to text: complete recordings and live audio."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from ._native import Event, Model, Resampler, Session, Word
from .audio import SAMPLE_RATE, read_audio, resample
from .languages import LANGUAGES
from .models import load_detector, load_model

AUTO = "auto"
BYTES_PER_SECOND = SAMPLE_RATE * 2
DETECTION_INTERVAL = BYTES_PER_SECOND // 2
MAX_DETECTION_AUDIO = 60 * BYTES_PER_SECOND
# When a live stream settles on a language. On 208 clean and phone-quality FLEURS clips this was wrong once in 93 times;
# with a probability of 0.75 it was wrong 9 times in 140.
MIN_DETECTION_SPEECH = 1.0  # seconds
MIN_DETECTION_PROBABILITY = 0.9


@dataclass(frozen=True)
class Transcript:
    """Recognized text. Word times are in seconds from the start of the audio."""

    text: str
    words: Sequence[Word]
    language: str | None
    """None if there was no speech to detect a language from."""
    is_final: bool = True
    """False for live text that may still change. The next transcript replaces it."""


def _to_transcript(words: Sequence[Word], language: str | None, is_final: bool = True) -> Transcript:
    text = "".join(word.text if i == 0 or word.join else f" {word.text}" for i, word in enumerate(words))
    return Transcript(text, words, language, is_final)


class STT:
    """Speech to text.

    language: a code from LANGUAGES, or "auto" to detect it. Giving the language is more reliable.
    languages: with "auto", the languages to choose from. The fewer, the more reliable the choice.

    models_dir: a folder with model files, to use instead of the installed ones.

    Models are loaded once and shared. One STT can run many streams at the same time.
    """

    def __init__(
        self,
        language: str = AUTO,
        *,
        languages: Iterable[str] | None = None,
        models_dir: str | Path | None = None,
        threads: int = 1,
    ):
        if languages is not None and language != AUTO:
            raise ValueError('languages only works with language="auto"')
        self.languages = [language] if language != AUTO else list(LANGUAGES if languages is None else languages)
        unknown = [code for code in self.languages if code not in LANGUAGES]
        if unknown or not self.languages:
            raise ValueError(f"Unsupported language: {unknown}. Choose from: {', '.join(LANGUAGES)}")
        self.language = language
        self._models_dir = models_dir
        self._threads = threads
        self._detector = load_detector(self._models_dir) if len(self.languages) > 1 else None
        if not self._detector:
            self._load_model(self.languages[0])  # now, so that the first transcription does not wait for it

    def transcribe(self, audio: str | Path | BinaryIO | bytes, *, sample_rate: int = SAMPLE_RATE) -> Transcript:
        """Transcribes a complete recording.

        audio: a path or an open binary file in any common format, or raw mono 16-bit PCM as bytes. sample_rate is
        only for raw PCM.
        """
        pcm = resample(audio, sample_rate) if isinstance(audio, bytes) else read_audio(audio)
        return self._transcribe(pcm, self._detect(pcm)[0])

    def stream(self, *, sample_rate: int = SAMPLE_RATE) -> "Stream":
        """Starts transcribing live audio: mono 16-bit PCM at the given sample rate."""
        return Stream(self, sample_rate)

    def _load_model(self, language: str) -> Model:
        return load_model(language, self._models_dir, self._threads)

    def _transcribe(self, pcm: bytes, language: str | None, offset: float = 0.0) -> Transcript:
        if language is None:
            return _to_transcript([], None)
        return _to_transcript(self._load_model(language).transcribe(pcm, language, offset=offset), language)

    def _detect(self, pcm: bytes) -> tuple[str | None, float, float]:
        """Returns the language, its probability, and how many seconds of speech there are."""
        if not self._detector:
            return self.languages[0], 1.0, 0.0
        speech = self._detector.extract_speech(pcm[:MAX_DETECTION_AUDIO])
        found = self._detector.detect(speech, self.languages) if speech else None
        language, probability = found or (None, 0.0)
        return language, probability, len(speech) / BYTES_PER_SECOND


class Stream:
    """Live transcription of one speaker. Use each stream from one thread at a time.

    With automatic detection, no text comes until the language is clear or flush is called. Once it is clear, the
    language stays the same. Until then, each flush uses the best guess so far.
    """

    def __init__(self, stt: STT, sample_rate: int):
        self._stt = stt
        self._resampler = None if sample_rate == SAMPLE_RATE else Resampler(sample_rate)
        self._received = 0  # bytes of 16 kHz audio
        self._session: Session | None = None
        self.language: str | None = None
        """The language in use, or None while it is not clear."""
        self._heard = b""  # what to detect the language from
        self._turn = b""  # audio since the last flush that waits for the language
        self._until_detection = DETECTION_INTERVAL
        if len(stt.languages) == 1:
            self._start(stt.languages[0])

    def push(self, pcm: bytes) -> list[Transcript]:
        """Adds audio and returns what is new: final text to keep, or text that may still change."""
        return self._recognize(self._resampler.push(pcm) if self._resampler else pcm)

    def flush(self) -> list[Transcript]:
        """Makes all text final now. Call it when the speaker stops. The stream can then be used again."""
        transcripts = self._recognize(self._resampler.flush()) if self._resampler else []
        if self._session:
            transcripts += self._to_transcripts(self._session.finish())
            self._start(self.language)
        else:
            language, _, _ = self._stt._detect(self._heard)  # the best guess, for this turn only
            start = (self._received - len(self._turn)) / BYTES_PER_SECOND
            transcripts.append(self._stt._transcribe(self._turn, language, start))
            self._turn = b""
        return [transcript for transcript in transcripts if transcript.is_final and transcript.text]

    def _start(self, language: str) -> None:
        self.language = language
        self._session = self._stt._load_model(language).session(
            language, offset=(self._received - len(self._turn)) / BYTES_PER_SECOND
        )

    def _recognize(self, pcm: bytes) -> list[Transcript]:
        self._received += len(pcm)
        if self._session:
            return self._to_transcripts(self._session.push(pcm))
        self._turn += pcm
        self._heard = (self._heard + pcm)[-MAX_DETECTION_AUDIO:]
        self._until_detection -= len(pcm)
        if self._until_detection > 0:
            return []
        self._until_detection = DETECTION_INTERVAL
        language, probability, seconds = self._stt._detect(self._heard)
        if language is None:  # only silence so far: keep the last second, in case a word is starting
            self._turn, self._heard = self._turn[-BYTES_PER_SECOND:], self._heard[-BYTES_PER_SECOND:]
            return []
        if seconds < MIN_DETECTION_SPEECH or probability < MIN_DETECTION_PROBABILITY:
            return []
        self._start(language)
        waiting, self._turn, self._heard = self._turn, b"", b""
        return self._to_transcripts(self._session.push(waiting))

    def _to_transcripts(self, events: list[Event]) -> list[Transcript]:
        return [
            _to_transcript(event.words, self.language, is_final=isinstance(event, Event.Commit))
            for event in events
            if isinstance(event, (Event.Commit, Event.Partial)) and event.words
        ]
