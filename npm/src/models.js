// Downloads model files, and keeps them in the browser's cache for the next visit.
export const VAD_FILE = "silero_vad.onnx.gz";
export const DETECTOR_FILE = "tinylid.bin.gz";

const CACHE_NAME = "tinyasr-indic-models";
// The official copy, in a fixed version.
const DEFAULT_URL =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/";
const CHECKSUMS = {
  "silero_vad.onnx.gz": "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  "tinylid.bin.gz": "40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876",
  "hi-mr-ur.tzf.gz": "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed",
  "gu-bn-pa-si-or-as.tzf.gz": "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d",
  "ta-te-kn-ml.tzf.gz": "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853",
  "en-es-it-pt.tzf.gz": "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
};

// Returns the zipped file. onProgress gets { file, loaded, total } in bytes while it downloads.
// Runs on the page, not in the worker: Safari throws away what a worker made from a blob puts into the cache.
export async function fetchModel(file, modelsUrl, onProgress) {
  const url = (modelsUrl ?? DEFAULT_URL) + file;
  const cache = await openCache();
  const cached = await cache?.match(url);
  if (cached) return new Uint8Array(await cached.arrayBuffer());

  const bytes = await download(url, file, onProgress);
  if (!modelsUrl) await verify(bytes, file);
  // A full disk or private browsing must not stop recognition: the file is just downloaded again next time.
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

async function openCache() {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null; // not available on http:// pages and in some private windows
  }
}

async function download(url, file, onProgress) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(`Could not download the speech model ${file}. Check the internet connection.`);
  }
  if (!response.ok) throw new Error(`Could not download the speech model ${file} (HTTP ${response.status}).`);

  const total = Number(response.headers.get("content-length")) || undefined;
  const chunks = [];
  let loaded = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress({ file, loaded, total });
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function verify(bytes, file) {
  if (!globalThis.crypto?.subtle) return; // only on https:// and localhost
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const checksum = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (checksum !== CHECKSUMS[file]) throw new Error(`The speech model ${file} was damaged while downloading. Try again.`);
}

export async function unzip(bytes) {
  // Some servers mark .gz files as compressed content, and then the browser has already unzipped them.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
