use serde::Serialize;
use sim_core::SimEngine;
use wasm_bindgen::prelude::*;

fn to_js<T: Serialize>(value: &T) -> Result<JsValue, JsValue> {
    let serializer = serde_wasm_bindgen::Serializer::new().serialize_maps_as_objects(true);
    value
        .serialize(&serializer)
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub struct WasmSimEngine {
    inner: SimEngine,
}

impl Default for WasmSimEngine {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl WasmSimEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        console_error_panic_hook::set_once();
        Self {
            inner: SimEngine::new(),
        }
    }

    pub fn tick(&mut self, raw_dt_sec: f64, elapsed_sec: f64) -> Result<JsValue, JsValue> {
        let update = self.inner.tick(raw_dt_sec, elapsed_sec);
        to_js(&update)
    }

    pub fn get_snapshot(&self) -> Result<JsValue, JsValue> {
        to_js(&self.inner.snapshot())
    }

    pub fn get_metrics(&self) -> Result<JsValue, JsValue> {
        to_js(&self.inner.metrics())
    }

    pub fn get_plan_text(&self) -> String {
        self.inner.loading_plan_text()
    }

    pub fn apply_quantity_change(&mut self, qty: i32, incremental: bool) {
        self.inner.apply_quantity_change(qty, incremental);
    }

    pub fn run_blocker_demo(&mut self) {
        self.inner.run_blocker_demo();
    }

    pub fn execute_manual_swap(&mut self, from_idx: usize, to_idx: usize) {
        self.inner.execute_manual_swap(from_idx, to_idx);
    }

    pub fn select_container(&mut self, key: &str) {
        self.inner.select_container(key);
    }

    pub fn set_access_mode(&mut self, mode: &str) {
        self.inner.set_access_mode(mode);
    }

    pub fn set_200cm_mode(&mut self, enabled: bool) {
        self.inner.set_200cm_mode(enabled);
    }

    pub fn set_forklift_mode(&mut self, enabled: bool) {
        self.inner.set_forklift_mode(enabled);
    }

    pub fn set_doors_open(&mut self, open: bool) {
        self.inner.set_doors_open(open);
    }

    pub fn set_show_dunnage(&mut self, show: bool) {
        self.inner.set_show_dunnage(show);
    }

    pub fn set_unit_kg(&mut self, kg: f64) {
        self.inner.set_unit_kg(kg);
    }

    pub fn set_pallet_tare_kg(&mut self, kg: f64) {
        self.inner.set_pallet_tare_kg(kg);
    }

    pub fn set_speed_mult(&mut self, mult: f64) {
        self.inner.set_speed_mult(mult);
    }

    pub fn select_slot(&mut self, slot_idx: i32) -> Result<JsValue, JsValue> {
        let focus = self.inner.select_slot(slot_idx);
        to_js(&focus)
    }
}
