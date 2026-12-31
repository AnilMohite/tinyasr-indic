# Architecture

The app is a static page. `serve.py` only hands out files; recording, language detection and speech recognition
all run in the browser, and audio never leaves the device.

## End-to-end flow

```mermaid
flowchart TD
    A["Install: download-models.sh saves the engine and models"] --> B["Run: serve.py serves the page on localhost:8000"]
    B --> C["Page opens: the worker loads the engine and models in the background"]
    C --> D["User picks a language or Auto-detect, then clicks Record"]
    D --> E["Microphone audio is converted to 16 kHz mono chunks"]
    E --> F["Worker stores each chunk and passes it to tinyasr"]
    F --> G["Words appear on the page while the user speaks"]
    F --> H{"Auto-detect on and not settled?"}
    H -->|"yes"| I["tinylid checks the language"]
    I -->|"confident, different language"| J["Clear the text and replay the audio in the new language"]
    J --> G
    I -->|"same language or not sure"| G
    H -->|"no"| G
    G -->|"still recording"| E
    G -->|"user clicks Stop"| K["One last language check if not settled, then tinyasr finishes"]
    K --> L["Final text is shown"]
    L --> M["User copies the text"]
    L -->|"auto-detect chose the wrong language"| N["User picks a language and the same audio is transcribed again"]
    N --> L
```

The sections below explain each part.

## System overview

```mermaid
flowchart TB
    GH["GitHub: dkaraush/tinyasr"] -->|"scripts/download-models.sh, once"| Files["public/<br/>page, scripts and models"]
    Files --> Server["serve.py<br/>127.0.0.1:8000"]
    Mic["Microphone"]

    subgraph Browser
        subgraph Audio["Audio thread"]
            Worklet["recorder-worklet.js<br/>resamples to 16 kHz mono"]
        end
        subgraph Main["Main thread"]
            Recorder["recorder.js<br/>microphone and silence check"]
            App["app.js<br/>state, buttons, status"]
            Transcript["transcript.js<br/>final and partial words"]
        end
        subgraph Worker["Web Worker"]
            ASR["asr-worker.js<br/>message queue and recording"]
            Detector["language-detector.js<br/>tinylid"]
            Recognizer["speech-recognizer.js<br/>tinyasr"]
            Engine["wasm-engine.js<br/>WebAssembly engine and memory"]
        end
    end

    Server -->|"page and scripts"| App
    Server -->|"engine and models"| Engine
    Mic --> Worklet
    Worklet -->|"chunks of about 40 ms"| Recorder
    Recorder -->|"samples, peak level"| App
    App -->|"start, audio, stop"| ASR
    ASR -->|"events, language, done"| App
    App --> Transcript
    ASR --> Detector
    ASR --> Recognizer
    Detector --> Engine
    Recognizer --> Engine
```

`languages.js` is shared by the page and the worker. It maps each language to its model file.

## Page load

Models load in the background so that recording rarely has to wait for one.

1. `app.js` starts the worker and sends a `preload` message for each language, the last used one first
   (Hindi the first time).
2. The worker loads `tinyasr-relaxed.wasm`, or `tinyasr.wasm` if the browser cannot run the relaxed build.
3. It loads the voice activity model (`silero_vad`) and the language detection model (`tinylid`).
4. It loads the three speech model files. Languages in the same file share one loaded model.

Models are stored gzipped and are unzipped in the browser.

## Recording flow

```mermaid
sequenceDiagram
    actor User
    participant App as app.js
    participant Rec as recorder.js and worklet
    participant Worker as asr-worker.js
    participant LID as tinylid
    participant ASR as tinyasr

    User->>App: Click Record
    App->>Worker: start (language, autoDetect)
    Worker->>ASR: Start session
    Worker-->>App: language (selected or guess)
    App->>Rec: Open microphone

    loop While recording
        Rec->>App: 16 kHz samples and peak level
        App->>Worker: audio (samples)
        Worker->>ASR: Push samples
        ASR-->>Worker: Word events
        Worker-->>App: events
        App-->>User: Show final and partial words
        opt Auto-detect not settled, every 0.5 s of audio
            Worker->>LID: Extract speech, detect language
            LID-->>Worker: Language and confidence
            opt Confident, and a different language
                Worker->>ASR: Start new session
                Worker-->>App: reset, then language (detected)
                Worker->>ASR: Replay all audio so far
            end
        end
    end

    User->>App: Click Stop
    App->>Rec: Close microphone
    App->>Worker: stop
    opt Auto-detect still not settled
        Worker->>LID: Detect once more, switch if needed
    end
    Worker->>ASR: Finish session
    Worker-->>App: Last events, then done
    App-->>User: Show result
```

After an auto-detected recording, choosing a language sends `transcribe`. The worker still holds the audio, so it
runs the same recording again in that language.

## Language detection

With auto-detect, recognition starts immediately in the last used language, marked as a `guess`. Detection runs
alongside it, on the parts of the audio that contain speech. Less speech needs more confidence:

| When | Speech so far | Confidence needed |
|---|---|---|
| Recording | under 1 s | not attempted |
| Recording | 1 to 2 s | 0.85 |
| Recording | 2 to 5 s | 0.75 |
| Recording | 5 to 12 s | 0.60 |
| Recording | over 12 s | not attempted, left until Stop |
| After Stop | at least 0.3 s | 0.40 (reported as a guess below 0.60) |

Once a language is `detected`, detection stops for that recording. If nothing is confident enough, the starting
language is kept. Detection uses at most the first 60 seconds of audio.

## Page states

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> starting: Record
    starting --> recording: microphone open
    starting --> idle: error
    recording --> processing: Stop
    recording --> idle: error
    processing --> idle: done or error
    idle --> processing: redo in another language
```

## Worker messages

| Direction | Message | Purpose |
|---|---|---|
| Page to worker | `preload { language }` | Load the model for a language |
| Page to worker | `start { language, autoDetect }` | Begin a new recording |
| Page to worker | `audio { samples }` | Add audio |
| Page to worker | `stop` | Finish the recording |
| Page to worker | `transcribe { language }` | Redo the last recording in another language |
| Worker to page | `status { text }` | Progress, such as a model loading |
| Worker to page | `language { code, source }` | Language in use: `selected`, `detected` or `guess` |
| Worker to page | `events { events }` | Word updates: `partial`, `commit` or `replace` |
| Worker to page | `reset` | Clear the text because the language changed |
| Worker to page | `done` | The recording is finished |
| Worker to page | `error { text }` | Something failed |

## Design notes

- **One message at a time.** The worker queues messages, so audio waits in order while a model loads. After an
  error, the rest of that recording is skipped.
- **Fast catch-up.** When earlier audio is replayed in a new language, the engine's clock runs 10 times faster. The
  engine then re-reads recent audio less often and gets through the recording sooner.
- **Silent microphones.** Audio is recorded without browser processing, as the models expect. If the first 2 seconds
  are silent, the microphone is reopened with processing on. If it is still silent, the user is told.
