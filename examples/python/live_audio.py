"""Shows text while audio is still arriving. A recording stands in for the live audio here.

Usage: python live_audio.py recording.mp3 [language]

In your own app, call push() with each piece of audio from the phone line, microphone or socket: mono 16-bit PCM.
"""

import sys
import time

from tinyasr_indic import STT
from tinyasr_indic.audio import read_audio

SAMPLE_RATE = 16000
PIECE_SECONDS = 0.1

path = sys.argv[1]
language = sys.argv[2] if len(sys.argv) > 2 else "hi"

stream = STT(language).stream(sample_rate=SAMPLE_RATE)
audio = read_audio(path)
piece_size = int(SAMPLE_RATE * PIECE_SECONDS) * 2  # 2 bytes per sample


def show(transcripts):
    for transcript in transcripts:
        # Text that is not final may still change, and the next text replaces it.
        print("FINAL  " if transcript.is_final else "so far ", transcript.text)


for start in range(0, len(audio), piece_size):
    show(stream.push(audio[start : start + piece_size]))
    time.sleep(PIECE_SECONDS)  # the speed of real speech

show(stream.flush())  # the speaker stopped, so make the rest final
