"""Downloads a few clips of real speech per language into tests/samples, from Google's FLEURS dataset (CC BY 4.0).

Usage: python tests/fetch_samples.py [clips per language]
Reads only the start of each archive, so it downloads a few MB per language instead of the whole dataset.
"""

import csv
import io
import sys
import tarfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

URL = "https://huggingface.co/datasets/google/fleurs/resolve/main/data"
SAMPLES_DIR = Path(__file__).with_name("samples")
FLEURS_NAMES = {
    "hi": "hi_in", "mr": "mr_in", "ur": "ur_pk", "bn": "bn_in", "gu": "gu_in", "pa": "pa_in",
    "or": "or_in", "as": "as_in", "ta": "ta_in", "te": "te_in", "kn": "kn_in", "ml": "ml_in",
    "en": "en_us",
}  # fmt: skip


def fetch(language, count):
    folder = SAMPLES_DIR / language
    if len(list(folder.glob("*.txt"))) >= count:
        return f"skip      {language}"
    folder.mkdir(parents=True, exist_ok=True)
    base = f"{URL}/{FLEURS_NAMES[language]}"
    with urllib.request.urlopen(f"{base}/dev.tsv", timeout=30) as response:
        rows = csv.reader(io.TextIOWrapper(response, "utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)
        texts = {row[1]: row[2] for row in rows}
    saved = 0
    with (
        urllib.request.urlopen(f"{base}/audio/dev.tar.gz", timeout=30) as response,
        tarfile.open(fileobj=response, mode="r|gz") as archive,
    ):
        for member in archive:
            text = texts.get(Path(member.name).name)
            if not member.isfile() or not text:
                continue
            (folder / f"{saved:02}.wav").write_bytes(archive.extractfile(member).read())
            (folder / f"{saved:02}.txt").write_text(text, encoding="utf-8")
            saved += 1
            if saved == count:
                break
    return f"download  {language} ({saved} clips)"


if __name__ == "__main__":
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 10
    with ThreadPoolExecutor(6) as pool:
        for message in pool.map(lambda language: fetch(language, count), FLEURS_NAMES):
            print(message, flush=True)
