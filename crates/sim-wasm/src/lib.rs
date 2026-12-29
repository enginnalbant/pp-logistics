use std::cell::RefCell;
use std::slice;

use serde::Deserialize;
use sim_core::SimEngine;

thread_local! {
    static ENGINE: RefCell<Option<SimEngine>> = const { RefCell::new(None) };
    static OUT_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static IN_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum SimCommand {
    ApplyQuantityChange { qty: i32, incremental: bool },
    RunBlockerDemo,
    ExecuteManualSwap { from_idx: usize, to_idx: usize },
    SelectContainer { key: String },
    SetAccessMode { mode: String },
    SetOrientation { orientation: String },
    Set200cmMode { enabled: bool },
    SetMaxStack { max_stack: usize },
    SetBoxDims {
        l_cm: f64,
        w_cm: f64,
        h_cm: f64,
        unit_kg: Option<f64>,
        name: Option<String>,
    },
    SetForkliftMode { enabled: bool },
    SetDoorsOpen { open: bool },
    SetShowDunnage { show: bool },
    SetUnitKg { kg: f64 },
    SetPalletTareKg { kg: f64 },
    SetSpeedMult { mult: f64 },
    SelectSlot { slot_idx: i32 },
}

fn store_out(s: String) -> u32 {
    OUT_BUF.with(|buf| {
        let mut b = buf.borrow_mut();
        b.clear();
        b.extend_from_slice(s.as_bytes());
        b.as_ptr() as u32
    })
}

fn with_engine<F, R>(f: F) -> R
where
    F: FnOnce(&mut SimEngine) -> R,
{
    ENGINE.with(|cell| {
        let mut opt = cell.borrow_mut();
        let eng = opt.get_or_insert_with(SimEngine::new);
        f(eng)
    })
}

#[no_mangle]
pub extern "C" fn sim_init() {
    ENGINE.with(|cell| {
        *cell.borrow_mut() = Some(SimEngine::new());
    });
}

#[no_mangle]
pub extern "C" fn sim_in_buf_ptr(len: u32) -> u32 {
    IN_BUF.with(|buf| {
        let mut b = buf.borrow_mut();
        b.resize(len as usize, 0);
        b.as_mut_ptr() as u32
    })
}

#[no_mangle]
pub extern "C" fn sim_out_len() -> u32 {
    OUT_BUF.with(|buf| buf.borrow().len() as u32)
}

#[no_mangle]
pub extern "C" fn sim_tick(raw_dt_sec: f64, elapsed_sec: f64) -> u32 {
    let json = with_engine(|eng| {
        let update = eng.tick(raw_dt_sec, elapsed_sec);
        serde_json::to_string(&update).unwrap_or_else(|_| "{}".to_string())
    });
    store_out(json)
}

#[no_mangle]
pub extern "C" fn sim_get_metrics() -> u32 {
    let json = with_engine(|eng| {
        let m = eng.metrics();
        serde_json::to_string(&m).unwrap_or_else(|_| "{}".to_string())
    });
    store_out(json)
}

#[no_mangle]
pub extern "C" fn sim_get_snapshot() -> u32 {
    let json = with_engine(|eng| {
        let s = eng.snapshot();
        serde_json::to_string(&s).unwrap_or_else(|_| "{}".to_string())
    });
    store_out(json)
}

#[no_mangle]
pub extern "C" fn sim_get_plan_text() -> u32 {
    let text = with_engine(|eng| eng.loading_plan_text());
    store_out(text)
}

#[no_mangle]
pub extern "C" fn sim_get_catalog() -> u32 {
    let json = serde_json::to_string(&SimEngine::vehicle_catalog()).unwrap_or_else(|_| "[]".to_string());
    store_out(json)
}

#[no_mangle]
pub extern "C" fn sim_dispatch(len: u32) -> u32 {
    let input = IN_BUF.with(|buf| {
        let b = buf.borrow();
        let slice_len = (len as usize).min(b.len());
        let s = unsafe { slice::from_raw_parts(b.as_ptr(), slice_len) };
        String::from_utf8_lossy(s).into_owned()
    });

    let Ok(cmd) = serde_json::from_str::<SimCommand>(&input) else {
        return store_out("null".to_string());
    };

    let result_json = with_engine(|eng| match cmd {
        SimCommand::ApplyQuantityChange { qty, incremental } => {
            eng.apply_quantity_change(qty, incremental);
            "null".to_string()
        }
        SimCommand::RunBlockerDemo => {
            eng.run_blocker_demo();
            "null".to_string()
        }
        SimCommand::ExecuteManualSwap { from_idx, to_idx } => {
            eng.execute_manual_swap(from_idx, to_idx);
            "null".to_string()
        }
        SimCommand::SelectContainer { key } => {
            eng.select_container(&key);
            "null".to_string()
        }
        SimCommand::SetAccessMode { mode } => {
            eng.set_access_mode(&mode);
            "null".to_string()
        }
        SimCommand::SetOrientation { orientation } => {
            eng.set_orientation(&orientation);
            "null".to_string()
        }
        SimCommand::Set200cmMode { enabled } => {
            eng.set_200cm_mode(enabled);
            "null".to_string()
        }
        SimCommand::SetMaxStack { max_stack } => {
            eng.set_max_stack(max_stack);
            "null".to_string()
        }
        SimCommand::SetBoxDims {
            l_cm,
            w_cm,
            h_cm,
            unit_kg,
            name,
        } => {
            eng.set_box_dims(l_cm, w_cm, h_cm, unit_kg, name);
            "null".to_string()
        }
        SimCommand::SetForkliftMode { enabled } => {
            eng.set_forklift_mode(enabled);
            "null".to_string()
        }
        SimCommand::SetDoorsOpen { open } => {
            eng.set_doors_open(open);
            "null".to_string()
        }
        SimCommand::SetShowDunnage { show } => {
            eng.set_show_dunnage(show);
            "null".to_string()
        }
        SimCommand::SetUnitKg { kg } => {
            eng.set_unit_kg(kg);
            "null".to_string()
        }
        SimCommand::SetPalletTareKg { kg } => {
            eng.set_pallet_tare_kg(kg);
            "null".to_string()
        }
        SimCommand::SetSpeedMult { mult } => {
            eng.set_speed_mult(mult);
            "null".to_string()
        }
        SimCommand::SelectSlot { slot_idx } => {
            let focus = eng.select_slot(slot_idx);
            serde_json::to_string(&focus).unwrap_or_else(|_| "null".to_string())
        }
    });

    store_out(result_json)
}
