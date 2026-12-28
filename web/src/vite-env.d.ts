/// <reference types="vite/client" />

declare module 'virtual:sim-wasm-base64' {
  export const WASM_BASE64: string | null;
}

declare module './wasm/sim_wasm_js.mjs' {
  export const memory: { buffer: ArrayBuffer };
  export function sim_init(): void;
  export function sim_in_buf_ptr(len: number): number;
  export function sim_out_len(): number;
  export function sim_tick(rawDtSec: number, elapsedSec: number): number;
  export function sim_get_metrics(): number;
  export function sim_get_snapshot(): number;
  export function sim_get_plan_text(): number;
  export function sim_dispatch(len: number): number;
}
