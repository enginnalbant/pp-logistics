import initWasm, { WasmSimEngine } from './wasm/sim_wasm';
import { WASM_BASE64 } from 'virtual:sim-wasm-base64';

function decodeBase64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function createWasmEngine(): Promise<WasmSimEngine> {
  if (WASM_BASE64) {
    const bytes = decodeBase64ToBytes(WASM_BASE64);
    await initWasm({ module_or_path: bytes });
  } else {
    await initWasm();
  }
  return new WasmSimEngine();
}

export type { WasmSimEngine };
