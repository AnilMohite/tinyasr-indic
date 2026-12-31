"""Finds model files and loads each one once."""

import gzip
import os
from functools import lru_cache
from pathlib import Path

from ._native import LanguageDetector, Model
from .languages import LANGUAGES

MODELS_DIR_VARIABLE = "TINYASR_INDIC_MODELS"
VAD_FILE = "silero_vad.onnx.gz"
LID_FILE = "tinylid.bin.gz"


def find_models_dir(models_dir: str | Path | None) -> Path:
    models_dir = models_dir or os.environ.get(MODELS_DIR_VARIABLE)
    if not models_dir:
        raise ValueError(f"Pass models_dir, or set the {MODELS_DIR_VARIABLE} environment variable.")
    return Path(models_dir).resolve()


def _read(path: Path) -> bytes:
    if not path.is_file():
        raise FileNotFoundError(f"Model file is missing: {path}")
    return gzip.decompress(path.read_bytes())


@lru_cache(maxsize=None)
def _load_file(path: Path, threads: int) -> Model:
    return Model(_read(path), _read(path.with_name(VAD_FILE)), threads=threads)


def load_model(models_dir: Path, language: str, threads: int) -> Model:
    return _load_file(models_dir / LANGUAGES[language], threads)


@lru_cache(maxsize=None)
def load_detector(models_dir: Path) -> LanguageDetector:
    return LanguageDetector(_read(models_dir / LID_FILE), _read(models_dir / VAD_FILE))
