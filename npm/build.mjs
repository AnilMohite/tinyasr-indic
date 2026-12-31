// Bundles the package into dist/. Run engine/build.sh first.
//
// The engine, worker and audio worklet are stored as text, so that every bundler and framework can use the package
// without setup. They load only when createSTT is called.
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const asModule = (text) => `export default ${JSON.stringify(text)};\n`;
const bundle = async (entry, options = {}) => {
  const result = await build({ entryPoints: [entry], bundle: true, minify: true, write: false, target: "es2022", ...options });
  return result.outputFiles[0].text;
};

await rm("dist", { recursive: true, force: true });
await mkdir("dist");

for (const name of ["simd", "relaxed"]) {
  const engine = await readFile(`engine/target/out-${name}/engine_bg.wasm`);
  await writeFile(`dist/engine-${name}.js`, asModule(gzipSync(engine, { level: 9 }).toString("base64")));
}

// The engine's own way to find its file is never used: the page passes the engine to the worker.
const worker = await bundle("src/worker.js", { format: "iife", define: { "import.meta.url": '""' } });
await writeFile("dist/worker-source.js", asModule(worker));

const worklet = await bundle("src/worklet.js", { format: "iife" });
const workletPlugin = {
  name: "worklet-source",
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /^worklet-source$/ }, () => ({ path: "worklet-source", namespace: "worklet" }));
    onLoad({ filter: /.*/, namespace: "worklet" }, () => ({ contents: asModule(worklet) }));
  },
};
const index = await bundle("src/index.js", {
  format: "esm",
  minify: false,
  plugins: [workletPlugin],
  external: ["./engine-simd.js", "./engine-relaxed.js", "./worker-source.js"],
});
await writeFile("dist/index.js", index);
await copyFile("src/index.d.ts", "dist/index.d.ts");
