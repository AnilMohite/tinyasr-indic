"""Word error rate on real speech, in normal and phone quality.

Run tests/fetch_samples.py first. Needs ffmpeg and the TINYASR_INDIC_MODELS environment variable.
"""

import argparse
import subprocess
import unicodedata
from pathlib import Path

from tinyasr_indic import LANGUAGES, STT
from tinyasr_indic.audio import read_audio

SAMPLES_DIR = Path(__file__).resolve().parents[1] / "tests" / "samples"


def to_words(text):
    text = unicodedata.normalize("NFKC", text).lower()
    return "".join(" " if unicodedata.category(c)[0] in "PS" else c for c in text).split()


def count_errors(expected, actual):
    row = list(range(len(actual) + 1))
    for i, word in enumerate(expected, 1):
        previous, row[0] = row[0], i
        for j, other in enumerate(actual, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (word != other))
    return row[-1]


def to_phone_audio(path):
    """8 kHz mu-law, as on a phone line."""
    to_phone = ["ffmpeg", "-loglevel", "error", "-i", path, "-ar", "8000", "-ac", "1", "-f", "mulaw", "-"]
    to_pcm = ["ffmpeg", "-loglevel", "error", "-f", "mulaw", "-ar", "8000", "-i", "-", "-f", "s16le", "-"]
    encoded = subprocess.run(to_phone, capture_output=True, check=True).stdout
    return subprocess.run(to_pcm, input=encoded, capture_output=True, check=True).stdout


def transcribe_live(stt, pcm, sample_rate=16000):
    stream = stt.stream(sample_rate=sample_rate)
    chunk = sample_rate // 25 * 2  # 40 ms
    results = [result for i in range(0, len(pcm), chunk) for result in stream.push(pcm[i : i + chunk])]
    return " ".join(result.text for result in results + stream.flush() if result.is_final)


def measure(stt, clips, live):
    """Returns the word error rate for normal and phone-quality audio."""
    errors, total = [0, 0], 0
    for path in clips:
        expected = to_words(path.with_suffix(".txt").read_text(encoding="utf-8"))
        audio, phone = read_audio(path), to_phone_audio(path)
        if live:
            texts = transcribe_live(stt, audio), transcribe_live(stt, phone, 8000)
        else:
            texts = stt.transcribe(audio).text, stt.transcribe(phone, sample_rate=8000).text
        errors = [count + count_errors(expected, to_words(text)) for count, text in zip(errors, texts)]
        total += len(expected)
    return [f"{100 * count / total:5.1f}% ({count}/{total})" for count in errors]


parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument("languages", nargs="*", default=list(LANGUAGES))
parser.add_argument("--live", action="store_true", help="stream the audio in 40 ms chunks, which is much slower")
parser.add_argument("--clips", type=int, help="use only the first clips of each language")
args = parser.parse_args()
for language in args.languages:
    clips = sorted((SAMPLES_DIR / language).glob("*.wav"))[: args.clips]
    normal, phone = measure(STT(language), clips, args.live)
    print(f"{language}  {'live' if args.live else 'recording'}  normal {normal}  phone {phone}", flush=True)
