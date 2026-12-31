"""Puts the model files into the model packages, ready to build. Usage: python models/prepare.py

Uses the files in ../public/models if they are there, and downloads the others. Every file must match its checksum.
"""

import hashlib
import shutil
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOCAL_MODELS = HERE.parents[1] / "public" / "models"
URL = "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models"
FILES = {
    "north": {
        "silero_vad.onnx.gz": "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
        "tinylid.bin.gz": "3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79",
        "hi-mr-ur.tzf.gz": "5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840",
        "gu-bn-pa-si-or-as.tzf.gz": "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d",
    },
    "south": {
        "ta-te-kn-ml.tzf.gz": "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853",
        "en-es-it-pt.tzf.gz": "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
    },
}


def matches(path: Path, checksum: str) -> bool:
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == checksum


for package, files in FILES.items():
    folder = HERE / package / f"tinyasr_indic_models_{package}"
    for name, checksum in files.items():
        target = folder / name
        if matches(target, checksum):
            print(f"ready     {name}")
            continue
        if matches(LOCAL_MODELS / name, checksum):
            print(f"copy      {name}")
            shutil.copyfile(LOCAL_MODELS / name, target)
            continue
        print(f"download  {name}", flush=True)
        with urllib.request.urlopen(f"{URL}/{name}", timeout=60) as response, target.open("wb") as file:
            shutil.copyfileobj(response, file)
        if not matches(target, checksum):
            target.unlink()
            raise SystemExit(f"{name} does not match its checksum")
