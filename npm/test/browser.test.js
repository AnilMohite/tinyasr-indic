// Uses the built package on a real page. BROWSER is chromium (default), firefox or webkit.
// Needs ../scripts/download-models.sh and ../python/tests/fetch_samples.py.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import * as playwright from "playwright";

const BROWSER = process.env.BROWSER ?? "chromium";
const LANGUAGES = ["hi", "mr", "ur", "bn", "gu", "pa", "or", "as", "ta", "te", "kn", "ml", "en"];
const FOLDERS = {
  dist: new URL("../dist/", import.meta.url),
  models: new URL("../../public/models/", import.meta.url),
  samples: new URL("../../python/tests/samples/", import.meta.url),
};
const TYPES = { js: "text/javascript", wav: "audio/wav", txt: "text/plain; charset=utf-8" };
const HINDI_CLIP = new URL("hi/00.wav", FOLDERS.samples);

let server, browser, page;
let modelRequests = [];

before(async () => {
  server = createServer(async ({ url }, response) => {
    if (url === "/") return response.setHeader("content-type", "text/html").end("<!doctype html><button>Start</button>");
    const [, folder, ...path] = url.split("/");
    if (folder === "models") modelRequests.push(path.join("/"));
    try {
      const body = await readFile(new URL(path.join("/"), FOLDERS[folder]));
      response.setHeader("content-type", TYPES[url.split(".").pop()] ?? "application/octet-stream").end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const args = [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${fileURLToPath(HINDI_CLIP)}%noloop`,
  ];
  browser = await playwright[BROWSER].launch(BROWSER === "chromium" ? { args } : {});
  page = await (await browser.newContext()).newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.evaluate(async () => {
    const { createSTT } = await import("/dist/index.js");
    window.create = (options) => createSTT({ modelsUrl: "/models", ...options });
    window.getClip = async (path) => (await fetch(`/samples/${path}.wav`)).blob();
    window.getSamples = async (path) => {
      const bytes = await (await window.getClip(path)).arrayBuffer();
      return (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes)).getChannelData(0);
    };
  });
});

after(async () => {
  await browser?.close();
  server?.close();
});

const toWords = (text) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]/gu, " ").split(/\s+/).filter(Boolean);

async function assertMostWordsAreRight(text, path) {
  const expected = toWords(await readFile(new URL(`${path}.txt`, FOLDERS.samples), "utf-8"));
  const recognized = new Set(toWords(text));
  const share = expected.filter((word) => recognized.has(word)).length / expected.length;
  assert.ok(share > 0.5, `${path}: ${Math.round(share * 100)}% in "${text}"`);
}

for (const language of LANGUAGES) {
  test(`transcribes a ${language} file`, async () => {
    const result = await page.evaluate(async (language) => {
      const stt = await create({ language });
      const result = await stt.transcribe(await getClip(`${language}/00`));
      stt.close();
      return result;
    }, language);
    assert.equal(result.language, language);
    assert.ok(result.isFinal);
    assert.ok(result.words.every((word, i) => word.end >= word.start && word.start >= (result.words[i - 1]?.start ?? 0)));
    await assertMostWordsAreRight(result.text, `${language}/00`);
  });
}

test("detects the language", async () => {
  const languages = await page.evaluate(async () => {
    const stt = await create({ languages: ["hi", "ta", "en"] });
    const found = [];
    for (const language of ["hi", "ta", "en"]) found.push((await stt.transcribe(await getClip(`${language}/00`))).language);
    found.push((await stt.transcribe(new Float32Array(32000))).language);
    stt.close();
    return found;
  });
  assert.deepEqual(languages, ["hi", "ta", "en", null]);
});

for (const [name, options] of [["a given", { language: "hi" }], ["a detected", { languages: ["hi", "en"] }]]) {
  test(`streams in ${name} language, and a pause makes the text final`, async () => {
    const { beforeFlush, all } = await page.evaluate(async (options) => {
      const stt = await create(options);
      const samples = await getSamples("hi/01");
      const all = [];
      const stream = stt.stream({ onText: (transcript) => all.push(transcript) });
      const audio = new Float32Array(samples.length + 24000);
      audio.set(samples);
      for (let i = 0; i < audio.length; i += 640) await stream.push(audio.subarray(i, i + 640));
      const beforeFlush = all.filter((transcript) => transcript.isFinal).length;
      await stream.flush();
      await stream.close();
      stt.close();
      return { beforeFlush, all };
    }, options);
    assert.ok(beforeFlush > 0);
    assert.ok(all.some((transcript) => !transcript.isFinal));
    const final = all.filter((transcript) => transcript.isFinal);
    await assertMostWordsAreRight(final.map((transcript) => transcript.text).join(" "), "hi/01");
  });
}

test("accepts other sample rates and leaves the caller's audio alone", async () => {
  const { text, length } = await page.evaluate(async () => {
    const stt = await create({ language: "hi" });
    const samples = await getSamples("hi/00");
    const tripled = Float32Array.from({ length: samples.length * 3 }, (_, i) => samples[Math.floor(i / 3)]);
    const { text } = await stt.transcribe(tripled, { sampleRate: 48000 });
    stt.close();
    return { text, length: tripled.length };
  });
  assert.ok(length > 0);
  await assertMostWordsAreRight(text, "hi/00");
});

test("listens to the microphone", { skip: BROWSER !== "chromium" && "only Chromium can play a file as microphone" }, async () => {
  const text = await page.evaluate(async () => {
    const stt = await create({ language: "hi" });
    const final = [];
    const errors = [];
    const onText = ({ text, isFinal }) => isFinal && final.push(text);
    const microphone = await stt.listen({ onText, onError: (error) => errors.push(error.message) });
    const seconds = (await getSamples("hi/00")).length / 16000;
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 500));
    await microphone.stop();
    stt.close();
    if (errors.length) throw new Error(errors.join());
    return final.join(" ");
  });
  await assertMostWordsAreRight(text, "hi/00");
});

test("downloads a model only once", async () => {
  modelRequests = [];
  await page.evaluate(async () => (await create({ language: "hi" })).close());
  assert.deepEqual(modelRequests, []);
});

test("explains what went wrong", async () => {
  const errors = await page.evaluate(async () => {
    const getError = (promise) => promise.then(() => null, (error) => error.message);
    const stt = await create({ language: "hi" });
    const errors = {
      language: await getError(create({ language: "xx" })),
      models: await getError(create({ language: "hi", modelsUrl: "/missing" })),
      audio: await getError(stt.transcribe(new Blob(["not audio"]))),
      type: await getError(stt.transcribe("call.wav")),
    };
    const pending = getError(stt.transcribe(await getClip("hi/00")));
    await new Promise((resolve) => setTimeout(resolve, 100));
    stt.close();
    errors.closed = await pending;
    return errors;
  });
  assert.match(errors.language, /Unsupported language: xx/);
  assert.match(errors.models, /HTTP 404/);
  assert.match(errors.audio, /cannot read the audio/);
  assert.match(errors.type, /must be a File/);
  assert.match(errors.closed, /closed/);
});
