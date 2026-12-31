#!/usr/bin/env bash
# Downloads the tinyasr WebAssembly engine and the language models (~150 MB)
# into public/models. Files that are already there are skipped.
set -euo pipefail

REPO_URL="https://raw.githubusercontent.com/dkaraush/tinyasr/main"
MODELS_DIR="$(cd "$(dirname "$0")/.." && pwd)/public/models"

FILES=(
  web/tinyasr-relaxed.wasm            # speech engine, faster build
  web/tinyasr.wasm                    # speech engine, for browsers that cannot run the faster one
  models/silero_vad.onnx.gz           # voice activity detection
  models/tinylid.bin.gz               # language detection
  models/hi-mr-ur.tzf.gz              # Hindi, Marathi, Urdu
  models/gu-bn-pa-si-or-as.tzf.gz     # Gujarati, Bengali, Punjabi, Odia, Assamese
  models/ta-te-kn-ml.tzf.gz           # Tamil, Telugu, Kannada, Malayalam
  models/en-es-it-pt.tzf.gz           # English, used by the Python package
)

mkdir -p "$MODELS_DIR"

for file in "${FILES[@]}"; do
  name="$(basename "$file")"
  target="$MODELS_DIR/$name"

  if [[ -s "$target" ]]; then
    echo "skip      $name (already downloaded)"
    continue
  fi

  echo "download  $name"
  # Download to a temporary name so an interrupted download is never mistaken for a finished one.
  curl --fail --location --progress-bar --output "$target.part" "$REPO_URL/$file"
  mv "$target.part" "$target"
done

echo "Done. Models are in $MODELS_DIR"
