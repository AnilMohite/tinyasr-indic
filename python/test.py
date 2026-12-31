"""Tries the speech to text on a recording. Usage: python test.py [audio file] [language]"""

import sys
from pathlib import Path

from tinyasr_indic import STT
from tinyasr_indic.audio import read_audio

FOLDER = Path(__file__).resolve().parent
CHUNK_BYTES = 1280  # 40 ms of 16 kHz 16-bit audio

audio_file = sys.argv[1] if len(sys.argv) > 1 else FOLDER / "tt.wav"
language = sys.argv[2] if len(sys.argv) > 2 else "hi"
stt = STT(language, models_dir=FOLDER.parent / "public" / "models")

print("Complete recording:")
transcript = stt.transcribe(audio_file)
print(f"[{transcript.language}] {transcript.text}")

print("\nLive, as if the recording came from a microphone:")
audio = read_audio(audio_file)
stream = stt.stream()
for i in range(0, len(audio), CHUNK_BYTES):
    for transcript in stream.push(audio[i : i + CHUNK_BYTES]):
        print("final  " if transcript.is_final else "partial", transcript.text)
for transcript in stream.flush():  # the speaker stopped, so get the last final text
    print("final  ", transcript.text)
