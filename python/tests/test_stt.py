import io
import math
import struct
import subprocess
import wave

import pytest

from tinyasr_indic import LANGUAGES, STT
from tinyasr_indic._native import Resampler
from tinyasr_indic.audio import read_audio, resample

CHUNK_BYTES = 1280  # 40 ms at 16 kHz


@pytest.fixture
def hindi(models_dir):
    return STT("hi", models_dir=models_dir)


def tone(frequency, sample_rate, seconds=1.0):
    count = int(sample_rate * seconds)
    return struct.pack(f"<{count}h", *(round(16000 * math.sin(2 * math.pi * frequency * i / sample_rate)) for i in range(count)))


@pytest.mark.parametrize("sample_rate", [8000, 11025, 22050, 24000, 44100, 48000])
def test_resampling_keeps_a_tone(sample_rate):
    actual = resample(tone(1000, sample_rate), sample_rate)
    expected = tone(1000, 16000)
    assert abs(len(actual) - len(expected)) <= 2
    pairs = list(zip(struct.unpack(f"<{len(actual) // 2}h", actual), struct.unpack("<16000h", expected)))[200:-200]
    assert max(abs(a - b) for a, b in pairs) < 100  # 0.6% of the volume


def test_resampling_removes_what_does_not_fit():
    output = resample(tone(12000, 48000), 48000)  # above the 8 kHz that 16 kHz audio can hold
    samples = struct.unpack(f"<{len(output) // 2}h", output)[200:-200]
    assert max(map(abs, samples)) < 50


@pytest.mark.parametrize("sample_rate", [8000, 44100])
def test_resampling_in_chunks_gives_the_same_audio(sample_rate):
    pcm = tone(700, sample_rate)
    resampler = Resampler(sample_rate)
    for _ in range(2):  # flush makes it ready for new audio
        chunks = [resampler.push(pcm[i : i + 322]) for i in range(0, len(pcm), 322)]
        assert b"".join(chunks) + resampler.flush() == resample(pcm, sample_rate)
    assert resampler.flush() == b""


def test_transcribes_files_and_bytes(hindi, get_speech, tmp_path):
    pcm = get_speech("hi")
    path = tmp_path / "speech.wav"
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, 16000, 0, "NONE", None))
        audio.writeframes(pcm)
    transcript = hindi.transcribe(pcm)
    assert "मौसम" in transcript.text
    assert transcript.words[0].start < transcript.words[-1].end
    assert hindi.transcribe(path).text == transcript.text

    compressed = tmp_path / "-speech.mp3"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, f"file:{compressed}"], check=True)
    assert "मौसम" in hindi.transcribe(compressed).text
    assert "मौसम" in hindi.transcribe(io.BytesIO(compressed.read_bytes())).text  # such as an upload


@pytest.mark.parametrize("extension", ["m4a", "ogg", "webm", "flac", "mp4"])
def test_reads_other_formats(get_speech, tmp_path, extension):
    pcm = get_speech("hi")
    path = tmp_path / f"speech.{extension}"
    command = f"ffmpeg -loglevel error -f s16le -ar 16000 -i - -ar 48000 -ac 2 {path}"
    subprocess.run(command.split(), input=pcm, check=True)
    assert len(read_audio(path)) == pytest.approx(len(pcm), rel=0.02)


def test_short_turns_are_kept(hindi, get_speech):
    """tinyasr itself drops some of these, because it reads turns that are close together as one sentence."""
    pcm = get_speech("hi")
    assert hindi.transcribe(pcm * 4).text.count("मौसम") == 4


@pytest.mark.parametrize("language", ["hi", "ta", "bn"])
def test_detects_the_language(models_dir, get_speech, language):
    stt = STT(models_dir=models_dir)
    pcm = get_speech(language)
    transcript = stt.transcribe(pcm)
    assert transcript.language == language
    assert transcript.text == STT(language, models_dir=models_dir).transcribe(pcm).text

    stream = stt.stream()
    silence = bytes(32000 * 5)
    results = [r for i in range(0, len(silence + pcm), CHUNK_BYTES) for r in stream.push((silence + pcm)[i : i + CHUNK_BYTES])]
    results += stream.flush()
    assert {r.language for r in results} == {language}
    first_word = next(r for r in results if r.is_final).words[0]
    assert first_word.start == pytest.approx(5 + transcript.words[0].start, abs=0.3)


def test_detection_without_speech(models_dir):
    stt = STT(models_dir=models_dir)
    transcript = stt.transcribe(bytes(32000))
    assert (transcript.text, transcript.language) == ("", None)
    stream = stt.stream()
    assert stream.push(bytes(32000 * 3)) == stream.flush() == []


def test_short_turn_uses_the_best_guess(models_dir, get_speech):
    stream = STT(languages=["hi", "ta"], models_dir=models_dir).stream()
    word = get_speech("hi")[: 32000 * 9 // 10]  # too short to be sure of the language
    results = stream.push(word) + stream.flush()
    assert stream.language is None
    assert all(r.is_final and r.language in ("hi", "ta") for r in results)


def test_stream_can_be_used_again_after_flush(hindi, get_speech):
    pcm = get_speech("hi")
    stream = hindi.stream()
    turns = []
    for _ in range(2):
        results = [r for i in range(0, len(pcm), CHUNK_BYTES) for r in stream.push(pcm[i : i + CHUNK_BYTES])]
        assert any(not r.is_final for r in results)
        turns.append([r for r in results if r.is_final] + stream.flush())
    first, second = (" ".join(r.text for r in turn) for turn in turns)
    assert first == second != ""
    # Times keep counting from the start of the stream.
    assert turns[1][0].words[0].start == pytest.approx(turns[0][0].words[0].start + len(pcm) / 32000, abs=0.05)
    assert stream.flush() == []


def test_stream_accepts_phone_audio(hindi, get_speech, tmp_path):
    source = tmp_path / "speech.raw"
    source.write_bytes(get_speech("hi"))
    command = f"ffmpeg -loglevel error -f s16le -ar 16000 -i {source} -ar 8000 -f s16le -"
    phone = subprocess.run(command.split(), capture_output=True, check=True).stdout
    stream = hindi.stream(sample_rate=8000)
    results = [r for i in range(0, len(phone), 320) for r in stream.push(phone[i : i + 320])] + stream.flush()
    assert "मौसम" in " ".join(r.text for r in results if r.is_final)


def test_every_language_is_in_its_model(models_dir):
    for language in LANGUAGES:
        STT(language, models_dir=models_dir).stream()


def test_errors(hindi, models_dir, tmp_path, monkeypatch):
    monkeypatch.delenv("TINYASR_INDIC_MODELS", raising=False)
    with pytest.raises(ValueError, match="Unsupported language"):
        STT("fr", models_dir=models_dir)
    with pytest.raises(ValueError, match="only works with"):
        STT("hi", languages=["hi", "ta"], models_dir=models_dir)
    monkeypatch.setattr("tinyasr_indic.models.MODEL_PACKAGES", ())
    with pytest.raises(FileNotFoundError, match="pip install"):
        STT("hi")
    with pytest.raises(FileNotFoundError, match="is missing from"):
        STT("hi", models_dir=tmp_path)
    with pytest.raises(FileNotFoundError, match="No such audio file"):
        hindi.transcribe(tmp_path / "missing.wav")
    broken = tmp_path / "broken.wav"
    broken.write_text("not audio")
    with pytest.raises(ValueError, match="Could not read"):
        read_audio(broken)
