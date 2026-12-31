// Serves the demo to phones on the same Wi-Fi: node demo/serve.mjs [port]
// Browsers allow the microphone only on https, so this makes a temporary certificate, which the phone warns about.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";

const port = Number(process.argv[2] ?? 8443);
const addresses = Object.values(networkInterfaces()).flat().filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address);

// Only these files can be opened from the network.
const read = (path) => readFileSync(new URL(path, import.meta.url));
const files = { "/": ["text/html; charset=utf-8", read("index.html")] };
for (const name of ["index", "worker-source", "engine-simd", "engine-relaxed"]) {
  files[`/dist/${name}.js`] = ["text/javascript; charset=utf-8", read(`../dist/${name}.js`)];
}

const folder = mkdtempSync(join(tmpdir(), "tinyasr-demo-"));
const [keyFile, certFile] = [join(folder, "key.pem"), join(folder, "cert.pem")];
const names = ["DNS:localhost", ...addresses.map((address) => `IP:${address}`)].join();
execFileSync("openssl", [
  "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "7", "-subj", "/CN=tinyasr-indic demo",
  "-addext", `subjectAltName=${names}`, "-keyout", keyFile, "-out", certFile,
], { stdio: "ignore" });
const credentials = { key: readFileSync(keyFile), cert: readFileSync(certFile) };
rmSync(folder, { recursive: true });

createServer(credentials, ({ url, headers }, response) => {
  const file = files[url.split("?")[0]];
  if (!file) return response.writeHead(404).end();
  if (url === "/") console.log("Opened by", headers["user-agent"]);
  response.writeHead(200, { "content-type": file[0], "cache-control": "no-store" }).end(file[1]);
}).listen(port, () => {
  for (const address of addresses) console.log(`On your phone, open https://${address}:${port}`);
});
