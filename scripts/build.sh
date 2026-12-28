#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/bin:$PATH"

echo "=== 1/5 Running Rust unit tests ==="
cargo test --workspace --manifest-path "$ROOT_DIR/Cargo.toml"

echo "=== 2/5 Building Rust WASM (release) ==="
cargo build -p sim-wasm --target wasm32-unknown-unknown --release --manifest-path "$ROOT_DIR/Cargo.toml"

echo "=== 3/5 Generating wasm-bindgen JS/TS glue ==="
mkdir -p "$ROOT_DIR/web/src/wasm"
wasm-bindgen --target web --out-dir "$ROOT_DIR/web/src/wasm" \
  "$ROOT_DIR/target/wasm32-unknown-unknown/release/sim_wasm.wasm"

echo "=== 4/5 Typechecking & building standard web bundle (web/dist/) ==="
(cd "$ROOT_DIR/web" && npx tsc --noEmit && npm run build)

echo "=== 5/5 Building standalone single-file HTML (dist-single/port-pilates-sim.html) ==="
(cd "$ROOT_DIR/web" && npm run build:single)
if [ -f "$ROOT_DIR/dist-single/index.html" ]; then
  mv "$ROOT_DIR/dist-single/index.html" "$ROOT_DIR/dist-single/port-pilates-sim.html"
fi

echo "=== Build Complete ==="
ls -lh "$ROOT_DIR/web/dist/index.html" "$ROOT_DIR/dist-single/port-pilates-sim.html"
