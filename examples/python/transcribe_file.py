"""Turns a recording into text.

Usage: python transcribe_file.py recording.mp3 [language]
"""

import sys

from tinyasr_indic import STT

path = sys.argv[1]
language = sys.argv[2] if len(sys.argv) > 2 else "hi"

stt = STT(language)  # loads the model, so create it once and reuse it
transcript = stt.transcribe(path)
print(transcript.text)

print("\nWhen each word was said:")
for word in transcript.words:
    print(f"{word.start:6.2f} s  {word.text}")
