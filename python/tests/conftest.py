import gzip
import shutil
import subprocess
import wave
from pathlib import Path

import pytest

from tinyasr_indic._native import LanguageDetector, Model

MODELS_DIR = Path(__file__).resolve().parents[2] / "public" / "models"
PACKS = {"hi": "hi-mr-ur", "bn": "gu-bn-pa-si-or-as", "ta": "ta-te-kn-ml", "te": "ta-te-kn-ml", "kn": "ta-te-kn-ml"}
SENTENCES = {
    "hi": ("Lekha", "नमस्ते, मेरा नाम लेखा है। आज मौसम बहुत अच्छा है और हम बाज़ार जा रहे हैं।"),
    "bn": ("Piya", "নমস্কার, আমার নাম পিয়া। আজ আবহাওয়া খুব ভালো। আমরা বাজারে যাচ্ছি।"),
    "ta": ("Vani", "வணக்கம், என் பெயர் வாணி. இன்று வானிலை மிகவும் நன்றாக இருக்கிறது."),
    "te": ("Geeta", "నమస్కారం, నా పేరు గీత. ఈ రోజు వాతావరణం చాలా బాగుంది."),
    "kn": ("Soumya", "ನಮಸ್ಕಾರ, ನನ್ನ ಹೆಸರು ಸೌಮ್ಯ. ಇಂದು ಹವಾಮಾನ ತುಂಬಾ ಚೆನ್ನಾಗಿದೆ."),
}


def read_model(name):
    path = MODELS_DIR / name
    if not path.exists():
        pytest.skip("models are missing; run ./scripts/download-models.sh")
    return gzip.decompress(path.read_bytes())


@pytest.fixture(scope="session")
def models_dir():
    if not (MODELS_DIR / "silero_vad.onnx.gz").exists():
        pytest.skip("models are missing; run ./scripts/download-models.sh")
    return MODELS_DIR


@pytest.fixture(scope="session")
def vad():
    return read_model("silero_vad.onnx.gz")


@pytest.fixture(scope="session")
def detector(vad):
    return LanguageDetector(read_model("tinylid.bin.gz"), vad)


@pytest.fixture(scope="session")
def get_model(vad):
    loaded = {}

    def get(language):
        pack = PACKS[language]
        if pack not in loaded:
            loaded[pack] = Model(read_model(f"{pack}.tzf.gz"), vad)
        return loaded[pack]

    return get


@pytest.fixture(scope="session")
def get_speech(tmp_path_factory):
    """Returns synthetic speech, made with the macOS voices, as 16 kHz mono PCM."""
    if not shutil.which("say"):
        pytest.skip("test speech is made with the macOS 'say' command")
    folder = tmp_path_factory.mktemp("speech")

    def get(language):
        voice, text = SENTENCES[language]
        path = folder / f"{language}.wav"
        if not path.exists():
            command = ["say", "-v", voice, "-o", path, "--data-format=LEI16@16000", text]
            subprocess.run(command, check=True, timeout=30)
        with wave.open(str(path)) as audio:
            assert (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) == (16000, 1, 2)
            return audio.readframes(audio.getnframes()) + bytes(16000)  # and half a second of silence

    return get
