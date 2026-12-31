#!/usr/bin/env bash
# Builds the browser engine twice: "relaxed" is faster, and "simd" is for browsers that cannot run it.
# Needs Rust with the wasm32-unknown-unknown target, and wasm-bindgen-cli in the version that Cargo.toml names.
set -euo pipefail
cd "$(dirname "$0")"
project="$(cd ../.. && pwd)"

build() {
  local name="$1" features="$2"
  # Keep the paths of this computer out of the published files.
  RUSTFLAGS="-C target-feature=$features --remap-path-prefix=$HOME= --remap-path-prefix=$project=" \
    cargo build --quiet --locked --release --target wasm32-unknown-unknown --target-dir "target/$name"
  wasm-bindgen --target web --no-typescript --out-name engine --out-dir "target/out-$name" \
    "target/$name/wasm32-unknown-unknown/release/tinyasr_indic_web.wasm"
}

build simd +simd128 &
simd=$!
build relaxed +simd128,+relaxed-simd
wait "$simd"

# Both are used with the same JavaScript.
cmp target/out-simd/engine.js target/out-relaxed/engine.js
