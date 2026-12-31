import { useEffect, useRef, useState } from "react";
import { createSTT } from "tinyasr-indic";

export default function SpeechToText({ language }) {
  const sttRef = useRef(null);
  const [microphone, setMicrophone] = useState(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("Loading…");
  const [finalText, setFinalText] = useState("");
  const [liveText, setLiveText] = useState(""); // may still change

  const showError = (error) => setStatus(`Problem: ${error.message}`);

  // Load the model once, and free its memory when the component goes away.
  useEffect(() => {
    let closed = false;
    const onProgress = ({ loaded }) => closed || setStatus(`Downloading: ${Math.round(loaded / 1e6)} MB`);
    setBusy(true);
    createSTT({ language, onProgress }).then(
      (stt) => {
        if (closed) return stt.close();
        sttRef.current = stt;
        setStatus("Ready");
        setBusy(false);
      },
      (error) => closed || showError(error),
    );
    return () => {
      closed = true;
      sttRef.current?.close();
      sttRef.current = null;
    };
  }, [language]);

  async function run(message, task) {
    setBusy(true);
    setStatus(message);
    try {
      setStatus(await task());
    } catch (error) {
      showError(error);
    }
    setBusy(false);
  }

  const transcribe = (file) =>
    run("Transcribing…", async () => {
      const { text } = await sttRef.current.transcribe(file);
      setFinalText(text);
      return "Done";
    });

  const start = () =>
    run("Starting the microphone…", async () => {
      setFinalText("");
      const onText = ({ text, isFinal }) => {
        if (isFinal) setFinalText((before) => `${before}${text} `);
        setLiveText(isFinal ? "" : text);
      };
      setMicrophone(await sttRef.current.listen({ onText, onError: showError }));
      return "Listening…";
    });

  const stop = () =>
    run("Finishing…", async () => {
      setMicrophone(null);
      await microphone.stop();
      return "Stopped";
    });

  return (
    <section>
      <h1>Speech to text</h1>
      <p>
        <label>
          Choose a recording:{" "}
          <input
            type="file"
            accept="audio/*,video/*"
            disabled={busy || microphone !== null}
            onChange={(event) => event.target.files[0] && transcribe(event.target.files[0])}
          />
        </label>
      </p>
      <p>
        <button disabled={busy} onClick={microphone ? stop : start}>
          {microphone ? "Stop microphone" : "Start microphone"}
        </button>
      </p>
      <p role="status">{status}</p>
      <p aria-live="polite">
        {finalText}
        <em>{liveText}</em>
      </p>
    </section>
  );
}
