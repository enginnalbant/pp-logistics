import { WASM_BASE64 } from 'virtual:sim-wasm-base64';
import wasmAssetUrl from './wasm/sim_wasm_mvp.wasm?url';
import type { FrameSnapshot, FrameUpdate, MetricsSnapshot } from './types';

interface SimExports {
  memory: WebAssembly.Memory | { buffer: ArrayBuffer };
  sim_init: () => void;
  sim_in_buf_ptr: (len: number) => number;
  sim_out_len: () => number;
  sim_tick: (rawDtSec: number, elapsedSec: number) => number;
  sim_get_metrics: () => number;
  sim_get_snapshot: () => number;
  sim_get_plan_text: () => number;
  sim_get_catalog: () => number;
  sim_dispatch: (len: number) => number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export class WasmSimEngine {
  public readonly runtimeMode: 'WASM' | 'WASM→JS';

  constructor(private exports: SimExports, runtimeMode: 'WASM' | 'WASM→JS') {
    this.runtimeMode = runtimeMode;
    this.exports.sim_init();
  }

  private readOutString(ptr: number): string {
    const len = this.exports.sim_out_len();
    const view = new Uint8Array(this.exports.memory.buffer, ptr, len);
    return textDecoder.decode(view);
  }

  private dispatch(payload: Record<string, unknown>): unknown {
    const encoded = textEncoder.encode(JSON.stringify(payload));
    const inPtr = this.exports.sim_in_buf_ptr(encoded.length);
    new Uint8Array(this.exports.memory.buffer, inPtr, encoded.length).set(encoded);
    const outPtr = this.exports.sim_dispatch(encoded.length);
    return JSON.parse(this.readOutString(outPtr));
  }

  public tick(rawDtSec: number, elapsedSec: number): FrameUpdate {
    const ptr = this.exports.sim_tick(rawDtSec, elapsedSec);
    return JSON.parse(this.readOutString(ptr)) as FrameUpdate;
  }

  public get_metrics(): MetricsSnapshot {
    const ptr = this.exports.sim_get_metrics();
    return JSON.parse(this.readOutString(ptr)) as MetricsSnapshot;
  }

  public get_snapshot(): FrameSnapshot {
    const ptr = this.exports.sim_get_snapshot();
    return JSON.parse(this.readOutString(ptr)) as FrameSnapshot;
  }

  public get_plan_text(): string {
    const ptr = this.exports.sim_get_plan_text();
    return this.readOutString(ptr);
  }

  public get_catalog(): import('./types').ContainerSpec[] {
    const ptr = this.exports.sim_get_catalog();
    return JSON.parse(this.readOutString(ptr)) as import('./types').ContainerSpec[];
  }

  public apply_quantity_change(qty: number, incremental: boolean): void {
    this.dispatch({ cmd: 'apply_quantity_change', qty, incremental });
  }

  public run_blocker_demo(): void {
    this.dispatch({ cmd: 'run_blocker_demo' });
  }

  public execute_manual_swap(from_idx: number, to_idx: number): void {
    this.dispatch({ cmd: 'execute_manual_swap', from_idx, to_idx });
  }

  public select_container(key: string): void {
    this.dispatch({ cmd: 'select_container', key });
  }

  public set_access_mode(mode: string): void {
    this.dispatch({ cmd: 'set_access_mode', mode });
  }

  public set_orientation(orientation: string): void {
    this.dispatch({ cmd: 'set_orientation', orientation });
  }

  public set_200cm_mode(enabled: boolean): void {
    this.dispatch({ cmd: 'set_200cm_mode', enabled });
  }

  public set_max_stack(max_stack: number): void {
    this.dispatch({ cmd: 'set_max_stack', max_stack });
  }

  public set_box_dims(
    l_cm: number,
    w_cm: number,
    h_cm: number,
    unit_kg?: number,
    name?: string,
  ): void {
    this.dispatch({
      cmd: 'set_box_dims',
      l_cm,
      w_cm,
      h_cm,
      unit_kg: unit_kg ?? null,
      name: name ?? null,
    });
  }

  public set_forklift_mode(enabled: boolean): void {
    this.dispatch({ cmd: 'set_forklift_mode', enabled });
  }

  public set_doors_open(open: boolean): void {
    this.dispatch({ cmd: 'set_doors_open', open });
  }

  public set_show_dunnage(show: boolean): void {
    this.dispatch({ cmd: 'set_show_dunnage', show });
  }

  public set_unit_kg(kg: number): void {
    this.dispatch({ cmd: 'set_unit_kg', kg });
  }

  public set_pallet_tare_kg(kg: number): void {
    this.dispatch({ cmd: 'set_pallet_tare_kg', kg });
  }

  public set_speed_mult(mult: number): void {
    this.dispatch({ cmd: 'set_speed_mult', mult });
  }

  public select_slot(slot_idx: number): [number, number, number] | null {
    return this.dispatch({ cmd: 'select_slot', slot_idx }) as [number, number, number] | null;
  }
}

async function tryNativeWasm(): Promise<SimExports> {
  let bytes: ArrayBuffer | Uint8Array<ArrayBuffer>;
  if (WASM_BASE64) {
    bytes = decodeBase64ToBytes(WASM_BASE64);
  } else {
    const resp = await fetch(wasmAssetUrl);
    if (!resp.ok) throw new Error(`Failed to fetch WASM (${resp.status})`);
    bytes = await resp.arrayBuffer();
  }
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return instance.exports as unknown as SimExports;
}

export async function createWasmEngine(): Promise<WasmSimEngine> {
  try {
    const exports = await tryNativeWasm();
    return new WasmSimEngine(exports, 'WASM');
  } catch (wasmErr) {
    console.warn('Native WebAssembly blocked (likely CSP), falling back to Rust wasm2js:', wasmErr);
    const fallback = (await import('./wasm/sim_wasm_js.mjs')) as unknown as SimExports;
    return new WasmSimEngine(fallback, 'WASM→JS');
  }
}
