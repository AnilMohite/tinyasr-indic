# Development

Needs Node.js, and [Rust](https://rustup.rs) with the browser target and the matching wasm-bindgen:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.132 --locked   # the version in engine/Cargo.toml
npm install
npm run build
```

The tests use the built package in a real browser:

```bash
../scripts/download-models.sh
python3 ../python/tests/fetch_samples.py 3
npx playwright install chromium firefox webkit
BROWSER=chromium npm test     # or firefox or webkit
```

To try the built package on a phone on the same Wi-Fi, run `node demo/serve.mjs` and open the address it shows.

`engine/` is the Rust code. It shares the vendored engine, the resampler and the splitting of recordings with
`../python`. `src/index.js` runs on the page, and `src/worker.js` does the recognition in the background.

The "npm package" workflow on GitHub builds the package, tests it in all three browsers and keeps the `.tgz` file.
Publish that file, not one built on your own computer.
