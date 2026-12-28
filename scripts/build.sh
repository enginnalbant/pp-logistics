#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== 1/5 Running Rust unit tests ==="
cargo test --workspace --manifest-path "$ROOT_DIR/Cargo.toml"

echo "=== 2/5 Building Rust WASM (release, MVP-compatible for wasm2js fallback) ==="
RUSTFLAGS="-C target-feature=-reference-types,-multivalue,-bulk-memory,-sign-ext,-nontrapping-fptoint" \
  cargo build -p sim-wasm --target wasm32-unknown-unknown --release --manifest-path "$ROOT_DIR/Cargo.toml"

echo "=== 3/5 Copying WASM & generating CSP-safe Rust wasm2js fallback (binaryen) ==="
mkdir -p "$ROOT_DIR/web/src/wasm"
cp "$ROOT_DIR/target/wasm32-unknown-unknown/release/sim_wasm.wasm" "$ROOT_DIR/web/src/wasm/sim_wasm_mvp.wasm"
(cd "$ROOT_DIR/web" && node --input-type=module -e "
import fs from 'node:fs';
import binaryen from 'binaryen';
const wasm = fs.readFileSync('src/wasm/sim_wasm_mvp.wasm');
const mod = binaryen.readBinary(wasm);
fs.writeFileSync('src/wasm/sim_wasm_js.mjs', mod.emitAsmjs());
fs.writeFileSync('src/wasm/sim_wasm_js.d.mts', \`export declare const memory: { buffer: ArrayBuffer };
export declare function sim_init(): void;
export declare function sim_in_buf_ptr(len: number): number;
export declare function sim_out_len(): number;
export declare function sim_tick(rawDtSec: number, elapsedSec: number): number;
export declare function sim_get_metrics(): number;
export declare function sim_get_snapshot(): number;
export declare function sim_get_plan_text(): number;
export declare function sim_get_catalog(): number;
export declare function sim_dispatch(len: number): number;
\`);
")

echo "=== 4/5 Typechecking & building standard web bundle (web/dist/) ==="
(cd "$ROOT_DIR/web" && npx tsc --noEmit && npm run build)

echo "=== 5/5 Building standalone single-file HTML (dist-single/port-pilates-sim.html) ==="
(cd "$ROOT_DIR/web" && npm run build:single)
if [ -f "$ROOT_DIR/dist-single/index.html" ]; then
  mv "$ROOT_DIR/dist-single/index.html" "$ROOT_DIR/dist-single/port-pilates-sim.html"
fi

echo "=== Build Complete ==="
ls -lh "$ROOT_DIR/web/dist/index.html" "$ROOT_DIR/dist-single/port-pilates-sim.html"
