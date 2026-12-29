# PORT PILATES Rust (WASM) Hybrid 3D Loading Simulator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the PORT PILATES 3D Container & Tenteli Smart Loading Simulator into a Rust (WASM) core with a hybrid Three.js + PixiJS v8 + WebGPU/WebGL2 + anime.js + Motion web frontend, producing both a standard `dist/` bundle and a standalone single-file HTML output.

**Architecture:** All logistics, balanced palletization, CoG/telemetry calculations, blocker detection, and deterministic frame-based forklift/Holo-Lift/arc-swap choreography live in a pure-Rust crate (`sim-core`) exposed via `wasm-bindgen` (`sim-wasm`). The TypeScript/Vite frontend (`web/`) is a pure view/input layer: Three.js renders the 3D scene (WebGPU with automatic WebGL2 fallback), PixiJS v8 renders the interactive 2D top-down loading map and CoG radar (WebGPU with WebGL fallback), `anime.js` animates SVG telemetry rings/counters/CoG indicators, and `Motion` drives Liquid Glass UI transitions.

**Tech Stack:** Rust (`rustc 1.100.0`, `wasm32-unknown-unknown`, `wasm-bindgen`, `serde`, `serde-wasm-bindgen`), TypeScript, Vite 8, Three.js (`0.188`), PixiJS (`8.24`), anime.js (`5.1`), Motion (`15.0`), Web Audio API.

**Spec:** [2026-12-28-port-pilates-rust-hybrid-design.md](file:///home/antigravity/docs/superpowers/specs/2026-12-28-port-pilates-rust-hybrid-design.md)

## Global Constraints

- Workspace root: `/home/antigravity/port-pilates-sim/` (git repository).
- Rust `sim-core` is the single source of truth for all domain math, palletization, CoG, blocker resolution, and choreography; no duplicated logistics logic in TypeScript.
- 100% feature parity with [20_konteyner_ak_ll_y_kleme_sim_lat_r_(2).html](file:///home/antigravity/upload/aa8a5839-618e-4a5d-8220-e7ab0a95dda1/20_konteyner_ak_ll_y_kleme_sim_lat_r_(2).html) including all Turkish UI labels and Liquid Glass dark aesthetic.
- Zero external CDN dependencies at runtime (no Tailwind CDN, no Three.js CDN); works completely offline.
- Both Three.js and PixiJS attempt WebGPU first and fall back cleanly to WebGL2/WebGL with zero uncaught errors and a visible GPU backend badge (`WebGPU` or `WebGL2`).
- Produce both `web/dist/` (standard static bundle) and `dist-single/port-pilates-sim.html` (self-contained single HTML with embedded base64 WASM).

## Review Focus

1. **Rapid input / mid-animation interruption:** Changing quantity, switching containers, or clicking "Blokaj Senaryosunu Test Et" while a forklift animation is mid-flight must increment `job_id`, clear staged/payload visuals cleanly, and never leave ghost pallets or negative/stale slot counts.
2. **WebGPU unavailable / headless fallback:** Running in a browser without `navigator.gpu` or where `WebGPURenderer.init()` throws must seamlessly fall back to `THREE.WebGLRenderer` and PixiJS WebGL without crashing or rendering a blank canvas.
3. **Boundary & extreme inputs:** `qty = 0`, `qty > max_equip` (overflow up to 40, e.g. 40 items in a 20' DC with max 12), unit weight clamped `[20, 500]`, pallet tare clamped `[5, 100]`, and `raw_dt` spikes (tab switch `raw_dt = 10.0s`) clamped to `0.05s`.
4. **Manual swap edge cases:** Swapping an occupied slot with an empty slot, swapping two occupied slots, swapping a slot with itself (no-op), or attempting a swap while `is_busy == true` (ignored) or with out-of-range indices (ignored).
5. **Container switch state resize:** Switching from a 10-slot container (`40dc`/`40hc`/`tenteli`) to a 4-slot container (`20dc`/`20hc`) while `selected_slot_idx >= 4` or with 10 occupied slots must reset `selected_slot_idx = -1`, resize `slot_contents` to 4, and move excess stacks to `overflow_stacks`.

---

### Task 1: Rust Workspace & `sim-core` Domain Foundation (`constants`, `packing`, `metrics`)

**Files:**
- Create: `/home/antigravity/port-pilates-sim/Cargo.toml`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/Cargo.toml`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/lib.rs`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/constants.rs`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/packing.rs`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/metrics.rs`

**Interfaces:**
- Produces:
  - `constants`: `BOX_H_CM = 50.0`, `BOX_L_CM = 240.0`, `BOX_W_CM = 90.0`, `PALLET_H_CM = 15.0`, `PALLET_L_CM = 240.0`, `PALLET_W_CM = 90.0`; `ContainerKey` (`Dc20`, `Hc20`, `Dc40`, `Hc40`, `Tenteli`) with `from_str_key(&str) -> Option<Self>`, `as_str(&self) -> &'static str`, `spec(&self) -> ContainerSpec`; `AccessMode` (`Closed`, `Tenteli`); `Lane` (`Right`, `Left`).
  - `packing`: `SlotDef { slot_idx: usize, row: usize, col: usize, lane: Lane, x: f64, z: f64, label: String }`, `Vec2Pos { x: f64, z: f64 }`, `distribute_items(total_items: usize, allow_200cm: bool) -> Vec<usize>`, `get_slots_for_container(key: ContainerKey) -> Vec<SlotDef>`, `get_staging_slot_pos(key: ContainerKey, stage_idx: usize) -> Vec2Pos`, `get_blocking_slots(key: ContainerKey, live_counts: &[usize], target_slot_idx: usize) -> Vec<SlotDef>`.
  - `metrics`: `OccupiedPallet`, `CogData`, `AdvisoryItem`, `MetricsSnapshot`, `compute_metrics(key: ContainerKey, access_mode: AccessMode, slot_contents: &[usize], overflow_stacks: &[usize], unit_kg: f64, pallet_tare_kg: f64, allow_200cm: bool, show_dunnage: bool) -> MetricsSnapshot`, `format_loading_plan(metrics: &MetricsSnapshot, access_mode: AccessMode, allow_200cm: bool) -> String`.

- [ ] **Step 1: Initialize git repo and Cargo workspace**
  Create `/home/antigravity/port-pilates-sim/`, `git init`, workspace `Cargo.toml` with members `["crates/sim-core", "crates/sim-wasm"]`, and `crates/sim-core/Cargo.toml` depending on `serde = { version = "1", features = ["derive"] }`.

- [ ] **Step 2: Write unit tests for `constants`, `packing`, and `metrics`**
  Add `#[cfg(test)]` test modules asserting:
  - `distribute_items(0, false) == []`, `distribute_items(3, false) == [3]`, `distribute_items(4, false) == [2, 2]`, `distribute_items(4, true) == [4]`, `distribute_items(6, false) == [3, 3]`, `distribute_items(7, false) == [3, 2, 2]`, `distribute_items(16, true) == [4, 4, 4, 4]`.
  - `get_slots_for_container(ContainerKey::Dc20)` returns 4 slots ordered `Sağ Arka`, `Sol Arka`, `Sağ Ön`, `Sol Ön` with `col 0` at negative Z (`-W/2 + 0.47`) and `col 1` at positive Z (`+W/2 - 0.47`).
  - `get_blocking_slots(ContainerKey::Dc20, &[3, 3, 2, 2], 0)` returns `[slot 2 (Sağ Ön)]`, and for `Dc40` with all 10 slots full targeting slot 0 returns slots `[8, 6, 4, 2]` (front-most to deepest).
  - `compute_metrics` for `Dc20`, 6 items (`[3, 3, 0, 0]`, `unit_kg=95`, `pallet_tare_kg=25`): `inside_boxes == 6`, `total_net_kg == 570`, `total_tare_kg == 50`, `total_gross_kg == 620`, `rem_cap == 6`, `grade == "B"`, `stability` checks for balanced, side-heavy (`|cog_z_cm| > 35`), and front/back-heavy (`|cog_x_cm| > 0.22 * L`).
  - Boundary test: `qty = 0` gives `stability == "Boş"`, `total_gross_kg == 0`, `cog_x_cm == 0`, `cog_z_cm == 0`; overflow stacks populate overflow advisory.

- [ ] **Step 3: Implement `constants.rs`, `packing.rs`, `metrics.rs`, and `lib.rs`**
  Use exact container dimensions from the spec (`20dc`: 589.8×235.2×239.3, vol 33.2, maxKg 28200, nx 2, maxPallets 4; `20hc`: H 269.8, vol 37.4, maxKg 28000; `40dc`: L 1203.2, vol 67.7, maxKg 26500, nx 5, maxPallets 10; `40hc`: H 269.8, vol 76.4, maxKg 26460; `tenteli`: 1360×248×270, vol 91.0, maxKg 24000, nx 5, maxPallets 10).

- [ ] **Step 4: Run tests to verify they pass**
  Run: `cargo test -p sim-core`
  Expected: All unit tests PASS with 0 warnings.

- [ ] **Step 5: Commit**
  `git add Cargo.toml crates/sim-core && git commit -m "feat(sim-core): add container constants, packing, and metrics"`

---

### Task 2: `sim-core` Deterministic Choreography & `SimEngine`

**Files:**
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/choreography.rs`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-core/src/engine.rs`
- Modify: `/home/antigravity/port-pilates-sim/crates/sim-core/src/lib.rs`

**Interfaces:**
- Consumes: Task 1 (`constants`, `packing`, `metrics`).
- Produces:
  - `choreography`: `ChoreoStep`, `ForkliftPose { x, z, rot_y, fork_y, inner_mast_y, wheel_angle, beacon_intensity, visible, active, payload: Option<PayloadVisual> }`, `LivePalletVisual { slot_idx, box_count, x, y, z }`, `StagedPalletVisual { id, slot_idx, box_count, x, z }`, `HoloBeamVisual { x, z, height, scan_y, color_hex }`, `SoundEvent` (`Hydraulic { dur, f0, f1 }`, `HoloBeam { dur, f0, f1 }`, `SoftSeat`, `Complete`), `FxEvent` (`SoftRing { x, y, z, color_hex, max_scale }`, `MicroSparks { x, y, z, color_hex, count }`), `ToastEvent { icon, message }`.
  - `engine`: `SimEngine` with `new()`, `apply_quantity_change(qty: i32, incremental: bool)`, `run_blocker_demo()`, `execute_manual_swap(from_idx: usize, to_idx: usize)`, `select_container(key: &str)`, `set_access_mode(mode: &str)`, `set_200cm_mode(enabled: bool)`, `set_forklift_mode(enabled: bool)`, `set_doors_open(open: bool)`, `set_show_dunnage(show: bool)`, `set_unit_kg(kg: f64)`, `set_pallet_tare_kg(kg: f64)`, `set_speed_mult(mult: f64)`, `select_slot(slot_idx: i32) -> Option<[f64; 3]>`, `tick(raw_dt_sec: f64, elapsed_sec: f64) -> FrameUpdate`, `metrics(&self) -> MetricsSnapshot`, `loading_plan_text(&self) -> String`.

- [ ] **Step 1: Write unit tests for choreography & `SimEngine`**
  Test cases in `crates/sim-core/src/engine.rs`:
  - `test_initial_state_and_full_optimize`: `apply_quantity_change(6, false)` queues steps, ticking to completion places `[3, 3, 0, 0]` into `live_pallets`, emits `SoundEvent::Complete`, and sets `is_busy = false`.
  - `test_closed_blocker_3_phase_choreography`: `run_blocker_demo()` in `AccessMode::Closed` moves blocker slot 2 to staging bay, updates slot 0 from 3 to 4, then reloads slot 2 back to its original position with 2 boxes.
  - `test_tenteli_side_access_choreography`: `run_blocker_demo()` in `AccessMode::Tenteli` rotates forklift `±PI/2` outside the trailer and updates slot 0 without staging slot 2.
  - `test_holo_lift_mode`: With `forklift_enabled = false`, `apply_quantity_change(3, false)` emits `SoundEvent::HoloBeam`, activates `holo_beam` during tween, and clears it on completion.
  - `test_mid_animation_interruption_clears_ghosts`: Start `run_blocker_demo()`, tick partway (while blocker is staged), then call `apply_quantity_change(2, false)` and tick to completion; assert `staged_pallets.is_empty()`, `payload.is_none()`, and final live pallets match `[2, 0, 0, 0]`.
  - `test_container_switch_resizes_and_resets_selection`: Select `40dc`, load 20 items, select slot 7, switch to `20dc`; assert `selected_slot_idx == -1`, `slot_contents.len() == 4`, and `overflow_stacks` captures excess.
  - `test_manual_swap_and_edge_cases`: Occupied↔empty swap sets `is_manual_layout = true` and animates arc; self-swap, out-of-range swap, empty-source swap, and swap while `is_busy` are safe no-ops; `raw_dt = 10.0` is clamped to `0.05`.

- [ ] **Step 2: Implement `choreography.rs` and `engine.rs`**
  Implement step queue progression with `ease_in_out_cubic`, `ease_in_out_sine`, door/curtain interpolation, forklift wheel rotation accumulation (`dist_moved / 0.26`), beacon pulse, and `FrameUpdate { frame, metrics_if_dirty, sounds, fx, toasts }`.

- [ ] **Step 3: Run `cargo test -p sim-core`**
  Expected: All unit tests PASS.

- [ ] **Step 4: Commit**
  `git add crates/sim-core && git commit -m "feat(sim-core): add deterministic choreography and SimEngine state machine"`

---

### Task 3: `sim-wasm` Bindings & WASM Build Pipeline

**Files:**
- Create: `/home/antigravity/port-pilates-sim/crates/sim-wasm/Cargo.toml`
- Create: `/home/antigravity/port-pilates-sim/crates/sim-wasm/src/lib.rs`

**Interfaces:**
- Consumes: Task 2 (`sim_core::SimEngine`).
- Produces: `#[wasm_bindgen] pub struct WasmSimEngine` with JS methods `new()`, `tick(raw_dt_sec, elapsed_sec)`, `get_snapshot()`, `get_metrics()`, `get_plan_text()`, `apply_quantity_change(qty, incremental)`, `run_blocker_demo()`, `execute_manual_swap(from_idx, to_idx)`, `select_container(key)`, `set_access_mode(mode)`, `set_200cm_mode(enabled)`, `set_forklift_mode(enabled)`, `set_doors_open(open)`, `set_show_dunnage(show)`, `set_unit_kg(kg)`, `set_pallet_tare_kg(kg)`, `set_speed_mult(mult)`, `select_slot(slot_idx)`.

- [ ] **Step 1: Add `wasm32-unknown-unknown` target and install `wasm-bindgen-cli`**
  Run: `rustup target add wasm32-unknown-unknown` and install `wasm-bindgen-cli` matching the `wasm-bindgen` version in `crates/sim-wasm/Cargo.toml` (e.g. `0.2.100`).

- [ ] **Step 2: Create `crates/sim-wasm/Cargo.toml` and `src/lib.rs`**
  Configure `crate-type = ["cdylib", "rlib"]`, depend on `sim-core`, `wasm-bindgen`, `serde`, `serde-wasm-bindgen`, and `console_error_panic_hook`. Wrap `SimEngine` and serialize return structs via `serde_wasm_bindgen::to_value` (with `serialize_maps_as_objects(true)`).

- [ ] **Step 3: Compile WASM and generate JS/TS bindings**
  Run:
  ```bash
  cargo test --workspace
  cargo build -p sim-wasm --target wasm32-unknown-unknown --release
  wasm-bindgen --target web --out-dir web/src/wasm target/wasm32-unknown-unknown/release/sim_wasm.wasm
  ```
  Expected: `web/src/wasm/sim_wasm.js`, `sim_wasm.d.ts`, and `sim_wasm_bg.wasm` generated cleanly.

- [ ] **Step 4: Commit**
  `git add crates/sim-wasm Cargo.lock && git commit -m "feat(sim-wasm): expose WasmSimEngine via wasm-bindgen"`

---

### Task 4: Frontend Scaffold, Liquid Glass Styles, Audio, Animations (`anime.js` + `Motion`) & PixiJS v8 2D Map

**Files:**
- Create: `/home/antigravity/port-pilates-sim/web/package.json`
- Create: `/home/antigravity/port-pilates-sim/web/tsconfig.json`
- Create: `/home/antigravity/port-pilates-sim/web/vite.config.ts`
- Create: `/home/antigravity/port-pilates-sim/web/index.html`
- Create: `/home/antigravity/port-pilates-sim/web/src/styles.css`
- Create: `/home/antigravity/port-pilates-sim/web/src/types.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/wasmBridge.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/audio.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/animations.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/pixiMap.ts`

**Interfaces:**
- Consumes: Task 3 (`web/src/wasm/sim_wasm.js`).
- Produces:
  - `wasmBridge.ts`: `initWasmEngine(): Promise<WasmSimEngine>` (supports both normal Vite URL loading and base64 inline WASM for single-file build).
  - `audio.ts`: `AudioFX` (`setEnabled(bool)`, `playEvents(SoundEvent[])`).
  - `animations.ts`: `TelemetryAnimator` (using `anime.js` for SVG rings, KPI numbers, CoG dots) and `UiMotion` (using `motion` for toast spring banner, right panel collapse, mobile drawers, card stagger, button tap).
  - `pixiMap.ts`: `PixiMap2D` (`init(hostEl): Promise<'WebGPU' | 'WebGL'>`, `sync(metrics, selectedSlotIdx, isBusy, showDunnage)`, `onSelectSlot`, `onSwapSlots`, `destroy()`).

- [ ] **Step 1: Initialize `web/` with Vite, TypeScript, and dependencies**
  Install `three`, `@types/three`, `pixi.js`, `animejs`, `motion`, `vite`, `typescript`, `vite-plugin-singlefile`. Verify exact ESM exports of installed `animejs` v5 and `motion` v15 before writing `animations.ts`.

- [ ] **Step 2: Create `index.html` and `styles.css`**
  Recreate the full 3-column Liquid Glass layout (mobile header, 320px left sidebar, flexible 3D center viewport with top status pill + GPU backend badge + bottom camera/quick toolbar, 375px right telemetry panel) using clean, self-contained CSS (zero Tailwind CDN).

- [ ] **Step 3: Implement `types.ts`, `wasmBridge.ts`, `audio.ts`, `animations.ts`, and `pixiMap.ts`**
  - `pixiMap.ts` initializes `PIXI.Application` with `preference: 'webgpu'` (falling back cleanly to WebGL), draws crisp interactive slot tiles (top=ARKA, bottom=KAPI; left=SOL, right=SAĞ; center dunnage channel), supports pointer drag-and-drop with ghost preview and drop highlight, and animates a pulsing CoG radar dot.

- [ ] **Step 4: Verify TypeScript compilation**
  Run: `cd web && npx tsc --noEmit`
  Expected: 0 errors.

- [ ] **Step 5: Commit**
  `git add web && git commit -m "feat(web): scaffold frontend, Liquid Glass CSS, audio, anime.js/Motion, and PixiJS v8 2D map"`

---

### Task 5: Three.js WebGPU/WebGL2 3D Scene & Full UI Integration

**Files:**
- Create: `/home/antigravity/port-pilates-sim/web/src/threeScene.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/ui.ts`
- Create: `/home/antigravity/port-pilates-sim/web/src/main.ts`

**Interfaces:**
- Consumes: Tasks 3 & 4 (`wasmBridge`, `types`, `audio`, `animations`, `pixiMap`).
- Produces:
  - `threeScene.ts`: `ThreeSceneManager` (`init(canvas, container, hudLayer): Promise<'WebGPU' | 'WebGL2'>`, `rebuildContainer(spec, accessMode, xray, slots)`, `applyFrame(frame, fxEvents, rawDt)`, `syncStaticOverlays(metrics, showDunnage, showCoG, showDims)`, `setLightTheme(light)`, `setCameraPreset(preset, isLong)`, `focusSlot(pos | null)`, `setDragMode(enabled)`, `setCallbacks({ onSwap, onSelect })`, `resize()`).
  - `ui.ts`: `SimUI` binding all left/right/viewport controls to `WasmSimEngine` and updating DOM + `TelemetryAnimator` + `UiMotion` + `PixiMap2D`.

- [ ] **Step 1: Implement `threeScene.ts` with WebGPU-first + WebGL2 fallback**
  - Attempt `WebGPURenderer` from `three/webgpu` when `navigator.gpu` is present; catch any init failure and fall back to `THREE.WebGLRenderer`.
  - Port all procedural 2D canvas textures (`PORT PILATES` long/short carton, wood pallet, corrugated steel, container wood floor, slot floor decals, temporary staging bay).
  - Build articulated 3D forklift, container/tenteli walls + doors + accordion curtains, dunnage airbags, 3D CoG sphere/ring/line, Holo-Lift tractor beam, expanding rings, micro sparks, 3D raycast hover/drag-and-drop with colored target pads, 6 camera presets, and projected 3D HUD labels.
  - Properly dispose geometries/materials on rebuilds to prevent GPU memory leaks.

- [ ] **Step 2: Implement `ui.ts` and `main.ts`**
  - Wire every control: 5 vehicle buttons, 2 access modes, qty stepper/input/chips, auto-optimize, fill-max, clear, blocker demo, 200cm toggle, forklift/Holo-Lift toggle, speed selector, 6 visual layer checkboxes, 6 camera presets, drag/audio pills, editable unit/pallet weights, pallet inventory list, smart advisory cards with action buttons, copy-plan button, mobile drawers, and desktop right-panel toggle.
  - Display GPU backend badges (Three.js `WebGPU`/`WebGL2` & PixiJS `WebGPU`/`WebGL`) in the top status pill.
  - Run `requestAnimationFrame` loop calling `engine.tick(rawDt, elapsedSec)` and dispatching snapshots/events to `ThreeSceneManager`, `PixiMap2D`, `SimUI`, and `AudioFX`.

- [ ] **Step 3: Typecheck and build standard bundle**
  Run: `cd web && npx tsc --noEmit && npm run build`
  Expected: Clean production build in `web/dist/`.

- [ ] **Step 4: Commit**
  `git add web/src && git commit -m "feat(web): add Three.js WebGPU/WebGL2 3D scene and full UI integration"`

---

### Task 6: Single-File HTML Packaging & End-to-End Verification

**Files:**
- Create: `/home/antigravity/port-pilates-sim/scripts/build.sh`
- Modify: `/home/antigravity/port-pilates-sim/web/vite.config.ts`
- Modify: `/home/antigravity/port-pilates-sim/web/src/wasmBridge.ts` (inline base64 WASM support when `SINGLE_FILE=true`)

**Interfaces:**
- Produces:
  - `scripts/build.sh` — single command to test Rust, compile WASM, run `wasm-bindgen`, build standard `web/dist/`, and build standalone `dist-single/port-pilates-sim.html`.

- [ ] **Step 1: Configure single-file build mode & `scripts/build.sh`**
  Add `build:single` script using `vite-plugin-singlefile` and inline base64 WASM embedding so `dist-single/port-pilates-sim.html` opens standalone with zero external network requests.

- [ ] **Step 2: Run full build and test suite**
  Run: `bash /home/antigravity/port-pilates-sim/scripts/build.sh`
  Expected: `cargo test --workspace` passes, `web/dist/` built, `dist-single/port-pilates-sim.html` generated.

- [ ] **Step 3: Live browser verification**
  Start a local static server for `dist-single/` (or `web/dist/`) and verify in the browser:
  - Page loads with zero console errors and zero failed network requests.
  - Three.js 3D scene renders container, pallets, and forklift; GPU badge displays active backend.
  - PixiJS 2D map renders slots and CoG dot; clicking a slot focuses camera.
  - Clicking "⚡ Blokaj Senaryosunu Test Et" runs the 3-phase choreography and completes cleanly.
  - Switching to Tenteli mode, toggling 200cm mode, and toggling Holo-Lift all work smoothly.

- [ ] **Step 4: Final commit**
  `git add scripts web && git commit -m "chore: add single-file HTML build script and verify end-to-end"`
