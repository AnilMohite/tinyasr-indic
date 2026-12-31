# tinyasr-telegram-indic

A one-page app that turns speech in Indian languages into text. It uses
[tinyasr](https://github.com/dkaraush/tinyasr), Telegram's open-source speech recognition models.

Everything runs in the browser. There is no backend, and audio never leaves your device.

For Python and LiveKit voice agents, see [python/README.md](python/README.md).
To add speech to text to your own website, see [npm/README.md](npm/README.md).
For code to copy, see [examples](examples/README.md).

## Requirements

- macOS, Linux, or Windows with WSL or Git Bash
- `curl` (to download the models)
- Python 3 (only to serve the page locally)
- A recent version of Chrome, Edge, Firefox or Safari (tested in Chrome only)
- A microphone
- About 150 MB of free disk space

There are no npm or Python packages to install, and nothing to build.

## Installation

1. Open a terminal in the project folder:

   ```bash
   cd tinyasr-telegram-indic
   ```

2. Check that the tools are installed:

   ```bash
   curl --version
   python3 --version
   ```

   If Python is missing, install it from <https://www.python.org/downloads/>.

3. Download the speech engine and models (about 150 MB):

   ```bash
   ./scripts/download-models.sh
   ```

   Files are saved in `public/models/`. If a download is interrupted, run the script again: it skips
   the files it already has. If you see "permission denied", run `bash scripts/download-models.sh`.

## How to run

After installation, these are the only steps you need each time.

1. Open a terminal in the project folder and start the server:

   ```bash
   cd tinyasr-telegram-indic
   python3 serve.py
   ```

   Keep this terminal open while you use the app.

2. Open <http://localhost:8000> in your browser.
3. Leave the language on **Auto-detect**, or choose one.
4. Click **Record**, allow microphone access if asked, and speak. Text appears while you talk.
5. Click **Stop**, then **Copy text** if you need it.

To stop the server, press `Ctrl+C` in the terminal.

The models load in the background when the page opens, so the first text usually appears 1 to 3 seconds after you
click Record.

With auto-detect, transcription starts at once in the language you used last (Hindi the first time). If another
language is detected, usually within 5 seconds, the text is redone in that language. If the result is in the wrong
language, choose the right one after you click Stop and the same recording is transcribed again.

## Languages

| Model file | Languages |
|---|---|
| `hi-mr-ur` | Hindi, Marathi, Urdu |
| `gu-bn-pa-si-or-as` | Bengali, Gujarati, Punjabi, Odia, Assamese |
| `ta-te-kn-ml` | Tamil, Telugu, Kannada, Malayalam |

All three model files are kept in memory while the page is open (roughly 360 MB).

## Known limits

- Hindi and Urdu sound alike, so auto-detect can confuse them. Choose the language to avoid this.
- One language per recording. Switching language midway is not followed.
- English and other languages are not supported. Auto-detect may mistake them for an Indian language.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Could not load … Run ./scripts/download-models.sh first" | Do installation step 3, then reload the page. |
| Microphone is blocked | Allow it in the browser's site settings, and on macOS in System Settings > Privacy & Security > Microphone. |
| Microphone does not work from another device | Browsers allow it only on `localhost` or `https://` addresses. |
| "Address already in use" | Run `python3 serve.py 8001` and open <http://localhost:8001>. |
| "No sound from …" | Unmute the microphone, or choose the right one in the browser's site settings. |
| Page is blank | Open it through the server, not by double-clicking `index.html`. |
| Page stays on "Listening…" or "Finishing…" | Reload the page. If it keeps happening, restart the server. |

## Project structure

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the parts work together.

```
serve.py                       local web server
scripts/download-models.sh     downloads the engine and models
public/index.html, style.css   the page
public/js/app.js               page state and buttons
public/js/transcript.js        shows final and in-progress words
public/js/languages.js         languages and their model files
public/js/recorder.js          microphone capture
public/js/recorder-worklet.js  converts audio to 16 kHz mono
public/js/asr-worker.js        runs detection and recognition in the background
public/js/language-detector.js wraps tinylid (language detection)
public/js/speech-recognizer.js wraps tinyasr (speech to text)
public/js/wasm-engine.js       loads the WebAssembly engine and models
```

## License

The tinyasr engine and models are licensed under Apache 2.0. Voice activity detection uses Silero VAD (MIT).
