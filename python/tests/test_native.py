import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from tinyasr_indic._native import Event, Model

CHUNK_BYTES = 1280  # 40 ms
LANGUAGES = ["hi", "bn", "ta", "te", "kn"]


def join(words):
    return "".join(("" if i == 0 or w.join else " ") + w.text for i, w in enumerate(words))


def stream(model, pcm, language):
    session = model.session(language)
    events = []
    for i in range(0, len(pcm), CHUNK_BYTES):
        events += session.push(pcm[i : i + CHUNK_BYTES])
    return events + session.finish()


def final_text(events):
    return join([word for event in events if isinstance(event, Event.Commit) for word in event.words])


@pytest.fixture(scope="module")
def web_results(get_speech):
    """Runs the web app's engine for every language, a few at a time because it is slow to start."""
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    script = Path(__file__).with_name("web_transcribe.mjs")
    if not (script.parents[2] / "public" / "models" / "tinyasr.wasm").exists():
        pytest.skip("needs the web app's files; run ../scripts/download-models.sh")

    def run(language, pcm):
        return subprocess.run(["node", script, language], input=pcm, capture_output=True, timeout=60)

    speech = [get_speech(language) for language in LANGUAGES]
    with ThreadPoolExecutor(3) as pool:
        return dict(zip(LANGUAGES, pool.map(run, LANGUAGES, speech)))


@pytest.mark.parametrize("language", LANGUAGES)
def test_matches_web_app(web_results, get_model, get_speech, language):
    web = web_results[language]
    assert web.returncode == 0, web.stderr.decode()
    text = final_text(stream(get_model(language), get_speech(language), language))
    assert text
    assert text == web.stdout.decode()


def test_streaming_events(get_model, get_speech):
    events = stream(get_model("hi"), get_speech("hi"), "hi")
    assert any(isinstance(event, Event.Partial) and event.words for event in events)
    words = [word for event in events if isinstance(event, Event.Commit) for word in event.words]
    assert "नमस्ते" in words[0].text
    assert all(word.start <= word.end for word in words)
    assert [word.start for word in words] == sorted(word.start for word in words)


def test_pause_makes_words_final(get_model, get_speech):
    # The Indian language models cannot detect the end of a turn, so the engine waits for 1.6 s of silence.
    session = get_model("hi").session("hi")
    events = session.push(get_speech("hi") + bytes(32000 * 2))
    assert final_text(events)
    assert not any(isinstance(event, Event.EndOfTurn) for event in events)


def test_transcribe(get_model, get_speech):
    assert "मौसम" in join(get_model("hi").transcribe(get_speech("hi"), "hi"))


@pytest.mark.parametrize("language", LANGUAGES)
def test_detects_language(detector, get_speech, language):
    code, probability = detector.detect(get_speech(language), LANGUAGES)
    assert code == language
    assert 0 < probability <= 1


def test_silence(detector, get_model):
    silence = bytes(32000 * 3)
    assert detector.extract_speech(silence) == b""
    assert detector.detect(silence, LANGUAGES) is None
    assert final_text(stream(get_model("hi"), silence, "hi")) == ""


def test_parallel_sessions_give_the_same_text(get_model, get_speech):
    model, pcm = get_model("hi"), get_speech("hi")
    expected = join(model.transcribe(pcm, "hi"))
    with ThreadPoolExecutor(4) as pool:
        assert set(pool.map(lambda _: join(model.transcribe(pcm, "hi")), range(8))) == {expected}


def test_other_threads_run_during_recognition(get_model, get_speech):
    model, pcm = get_model("hi"), get_speech("hi") * 5
    worker = threading.Thread(target=model.transcribe, args=(pcm, "hi"))
    ticks = 0
    worker.start()
    while worker.is_alive():
        time.sleep(0.001)
        ticks += 1
    assert ticks > 10


def test_session_outlives_model(vad, get_speech):
    from conftest import read_model

    session = Model(read_model("hi-mr-ur.tzf.gz"), vad).session("hi")  # nothing else refers to the model
    session.push(get_speech("hi"))
    assert final_text(session.finish())


def test_errors(get_model, vad):
    model = get_model("hi")
    with pytest.raises(ValueError, match="does not have the language"):
        model.session("ta")
    with pytest.raises(ValueError, match="odd number of bytes"):
        model.session("hi").push(b"123")
    with pytest.raises(ValueError):
        Model(b"not a model", vad)
    session = model.session("hi")
    session.finish()
    assert session.finish() == []
    with pytest.raises(RuntimeError, match="finished"):
        session.push(bytes(CHUNK_BYTES))
