# Development

Needs [Rust](https://rustup.rs) and [uv](https://docs.astral.sh/uv/).

```bash
python3 models/prepare.py     # puts the model files into the two model packages
uv venv
uv pip install maturin pytest "livekit-agents>=1.9,<2" -e models/north -e models/south
uv run --no-project maturin develop --release
uv run --no-project pytest
uv run --no-project python test.py call.wav hi     # try it on a recording
```

Many tests make their speech with macOS voices, so they are skipped on other systems. They also use the `ffmpeg`
command, and Node.js for `test_matches_web_app`, which checks that Python and the web app give the same text. That test
needs the web app's files from `../scripts/download-models.sh`.

To measure accuracy: `python tests/fetch_samples.py`, then `python benchmarks/accuracy.py` (add `--live` to stream).

## Packages

| Package | Contents |
|---|---|
| `tinyasr-indic` | The engine and the Python code. Built for each system. |
| `tinyasr-indic-models-north` | Hindi, Marathi, Urdu, Bengali, Gujarati, Punjabi, Odia, Assamese, voice and language detection |
| `tinyasr-indic-models-south` | Tamil, Telugu, Kannada, Malayalam, English |

The models are in two packages because PyPI limits files to 100 MB. Build everything into `dist/`:

```bash
uv build --wheel models/north -o dist
uv build --wheel models/south -o dist
uv run --no-project maturin build --release --out dist
```

`vendor/tinyasr` is an unmodified copy of the engine's source (Apache 2.0). `VENDORED_FROM` names the exact version.
