// Loads the tinyasr WebAssembly module and moves data in and out of its memory.
const MODELS_URL = new URL("../models/", import.meta.url);
const FLOAT_BYTES = 4;
const CATCH_UP_CLOCK_SPEED = 10;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function fetchFile(name) {
  const response = await fetch(new URL(name, MODELS_URL));
  if (!response.ok) {
    throw new Error(`Could not load ${name}. Run ./scripts/download-models.sh first.`);
  }
  return response;
}

export async function fetchModel(name) {
  const { body } = await fetchFile(name);
  const unzipped = body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

const fetchBytes = async (name) => (await fetchFile(name)).arrayBuffer();

// The relaxed build is faster, but not every browser can run it.
async function fetchEngineModule() {
  const relaxed = await fetchBytes("tinyasr-relaxed.wasm");
  return WebAssembly.validate(relaxed) ? relaxed : fetchBytes("tinyasr.wasm");
}

export async function loadEngine() {
  const clock = createClock();
  const { instance } = await WebAssembly.instantiate(await fetchEngineModule(), {
    env: { now: clock.now },
  });
  return new WasmEngine(instance.exports, clock);
}

// tinyasr times its own work and re-reads recent audio less often when that work is slow.
// A faster clock makes it skip most of that re-reading, which is what we want when catching up.
function createClock() {
  let speed = 1;
  let engineTime = 0;
  let lastRead = performance.now();

  const now = () => {
    const current = performance.now();
    engineTime += ((current - lastRead) / 1000) * speed;
    lastRead = current;
    return engineTime;
  };
  return {
    now,
    setSpeed(nextSpeed) {
      now();
      speed = nextSpeed;
    },
  };
}

class WasmEngine {
  constructor(api, clock) {
    this.api = api;
    this.clock = clock;
  }

  // Runs callback with live updates reduced, to get through already recorded audio quickly.
  catchUp(callback) {
    this.clock.setSpeed(CATCH_UP_CLOCK_SPEED);
    try {
      return callback();
    } finally {
      this.clock.setSpeed(1);
    }
  }

  // Gives callback a temporary block of memory, which is freed when callback returns.
  withMemory(size, callback) {
    const pointer = this.api.tinyasr_alloc(size);
    try {
      return callback(pointer);
    } finally {
      this.api.tinyasr_dealloc(pointer, size);
    }
  }

  withBytes(bytes, callback) {
    return this.withMemory(bytes.length, (pointer) => {
      new Uint8Array(this.api.memory.buffer).set(bytes, pointer);
      return callback(pointer, bytes.length);
    });
  }

  withString(text, callback) {
    return this.withBytes(encoder.encode(`${text}\0`), callback);
  }

  withAudio(samples, callback) {
    return this.withMemory(samples.length * FLOAT_BYTES, (pointer) => {
      new Float32Array(this.api.memory.buffer, pointer, samples.length).set(samples);
      return callback(pointer, samples.length);
    });
  }

  // Runs a tinyasr function that returns a null pointer and writes a message when it fails.
  createOrThrow(create) {
    const errorSize = 512;
    return this.withMemory(errorSize, (errorPointer) => {
      new Uint8Array(this.api.memory.buffer)[errorPointer] = 0;
      const result = create(errorPointer, errorSize);
      if (!result) throw new Error(this.readString(errorPointer) || "The speech engine failed.");
      return result;
    });
  }

  readString(pointer) {
    const memory = new Uint8Array(this.api.memory.buffer);
    return decoder.decode(memory.subarray(pointer, memory.indexOf(0, pointer)));
  }

  readFloats(pointer, count) {
    return new Float32Array(this.api.memory.buffer, pointer, count).slice();
  }
}
