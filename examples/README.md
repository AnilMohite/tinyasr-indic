# Examples

Speech to text for 13 languages, on your own machine or in the visitor's browser. No API key for the speech to text.

| Example | What it shows |
|---|---|
| [python/transcribe_file.py](python/transcribe_file.py) | Turn a recording into text |
| [python/live_audio.py](python/live_audio.py) | Get text while the audio is still arriving |
| [python/livekit_agent.py](python/livekit_agent.py) | A voice agent that listens, thinks and talks |
| [web-page/index.html](web-page/index.html) | One HTML file with upload and microphone. Nothing to install |
| [react/](react/src/SpeechToText.jsx) | A React component with upload and microphone |

All examples use Hindi. To change it, replace `hi` with one of these codes:

Hindi `hi`, Marathi `mr`, Urdu `ur`, Bengali `bn`, Gujarati `gu`, Punjabi `pa`, Odia `or`, Assamese `as`, Tamil `ta`,
Telugu `te`, Kannada `kn`, Malayalam `ml`, English `en`

## Python

Needs Python 3.10 or newer.

```bash
pip install tinyasr-indic
python python/transcribe_file.py recording.mp3
python python/live_audio.py recording.mp3
```

### Voice agent

This one also needs a free [LiveKit Cloud](https://cloud.livekit.io) project for the call, the LLM and the voice.

```bash
pip install "tinyasr-indic[livekit]" python-dotenv
```

Create a file named `.env.local` with the keys from your LiveKit project's settings. Never share or commit it.

```
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...
```

Then talk to the agent in your terminal:

```bash
python python/livekit_agent.py console
```

## Web page

```bash
python3 -m http.server 8000 --directory web-page
```

Open <http://localhost:8000>. On a real website, the microphone needs `https`.

## React

```bash
cd react
npm install
npm run dev
```

In Next.js, copy `SpeechToText.jsx` into your app and add `"use client";` as its first line.

The first use of a language in the browser downloads its model (32 to 39 MB). The browser keeps it for the next visit.
