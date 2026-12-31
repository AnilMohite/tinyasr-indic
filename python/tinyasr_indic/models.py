"""Finds model files and loads each one once."""

import gzip
import os
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path

from ._native import LanguageDetector, Model
from .languages import LANGUAGES

MODELS_DIR_VARIABLE = "TINYASR_INDIC_MODELS"
MODEL_PACKAGES = ("tinyasr_indic_models_north", "tinyasr_indic_models_south")
VAD_FILE = "silero_vad.onnx.gz"
LID_FILE = "tinylid.bin.gz"


def _find(name: str, models_dir: str | Path | None) -> Path:
    """Looks in models_dir if given, then in the environment variable's folder if set, else in the installed packages."""
    models_dir = models_dir or os.environ.get(MODELS_DIR_VARIABLE)
    if models_dir:
        folders = [Path(models_dir).resolve()]
    else:
        specs = [find_spec(package) for package in MODEL_PACKAGES]
        folders = [Path(spec.origin).parent for spec in specs if spec and spec.origin]
    for folder in folders:
        if (folder / name).is_file():
            return folder / name
    place = folders[0] if models_dir else "the installed packages. Run: pip install --force-reinstall tinyasr-indic"
    raise FileNotFoundError(f"Model file {name} is missing from {place}")


def _read(path: Path) -> bytes:
    return gzip.decompress(path.read_bytes())


@lru_cache(maxsize=None)
def _load_model(path: Path, vad_path: Path, threads: int) -> Model:
    return Model(_read(path), _read(vad_path), threads=threads)


@lru_cache(maxsize=None)
def _load_detector(path: Path, vad_path: Path) -> LanguageDetector:
    return LanguageDetector(_read(path), _read(vad_path))


def load_model(language: str, models_dir: str | Path | None, threads: int) -> Model:
    return _load_model(_find(LANGUAGES[language], models_dir), _find(VAD_FILE, models_dir), threads)


def load_detector(models_dir: str | Path | None) -> LanguageDetector:
    return _load_detector(_find(LID_FILE, models_dir), _find(VAD_FILE, models_dir))
