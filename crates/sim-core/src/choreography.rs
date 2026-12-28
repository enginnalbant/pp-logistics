use serde::{Deserialize, Serialize};

use crate::constants::{AccessMode, ContainerKey, PalletOrientation};

pub fn ease_in_out_cubic(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 {
        4.0 * t * t * t
    } else {
        1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
    }
}

pub fn ease_in_out_sine(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    -((std::f64::consts::PI * t).cos() - 1.0) / 2.0
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PayloadKind {
    /// Whole pallet (wooden base + box_count cartons)
    Pallet,
    /// Exact delta cartons being added/removed on top of an existing pallet (no wooden base)
    DeltaBoxes,
    /// Exact delta cartons carried sideways (90°) when loading from side of Tenteli/Open vehicle
    SideBox,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PayloadVisual {
    pub kind: PayloadKind,
    pub slot_idx: usize,
    pub box_count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ForkliftPose {
    pub x: f64,
    pub z: f64,
    pub rot_y: f64,
    pub fork_y: f64,
    pub inner_mast_y: f64,
    pub wheel_angle: f64,
    pub beacon_intensity: f64,
    pub visible: bool,
    pub active: bool,
    pub payload: Option<PayloadVisual>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LivePalletVisual {
    pub slot_idx: usize,
    pub box_count: usize,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StagedPalletVisual {
    pub id: u64,
    pub slot_idx: usize,
    pub box_count: usize,
    pub x: f64,
    pub z: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HoloBeamVisual {
    pub x: f64,
    pub z: f64,
    pub height: f64,
    pub scan_y: f64,
    pub color_hex: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SoundEvent {
    Hydraulic { dur: f64, f0: f64, f1: f64 },
    HoloBeam { dur: f64, f0: f64, f1: f64 },
    SoftSeat,
    Complete,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum FxEvent {
    SoftRing {
        x: f64,
        y: f64,
        z: f64,
        color_hex: u32,
        max_scale: f64,
    },
    MicroSparks {
        x: f64,
        y: f64,
        z: f64,
        color_hex: u32,
        count: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToastEvent {
    pub icon: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameSnapshot {
    pub forklift: ForkliftPose,
    pub door_open_frac: f64,
    pub curtain_open_frac: f64,
    pub live_pallets: Vec<LivePalletVisual>,
    pub staged_pallets: Vec<StagedPalletVisual>,
    pub holo_beam: Option<HoloBeamVisual>,
    pub status_text: String,
    pub is_busy: bool,
    pub container_key: ContainerKey,
    pub access_mode: AccessMode,
    pub orientation: PalletOrientation,
    pub selected_slot_idx: i32,
}

#[derive(Debug, Clone)]
pub enum ChoreoStep {
    SetStatus {
        text: String,
        busy: bool,
    },
    EnsureAccessOpen {
        dur: f64,
    },
    MoveForklift {
        to_x: f64,
        to_z: f64,
        to_rot_y: f64,
        dur: f64,
    },
    LiftForks {
        to_y: f64,
        dur: f64,
    },
    SetPayload {
        payload: Option<PayloadVisual>,
    },
    PickupLiveSlot {
        slot_idx: usize,
    },
    PlaceStaged {
        stage_id: u64,
        slot_idx: usize,
        box_count: usize,
        x: f64,
        z: f64,
    },
    PickupStaged {
        stage_id: u64,
    },
    CommitSlot {
        slot_idx: usize,
        box_count: usize,
        x: f64,
        z: f64,
        ring_y: f64,
        ring_color: u32,
        ring_scale: f64,
        sparks: bool,
    },
    HoloLift {
        slot_idx: usize,
        old_count: usize,
        new_count: usize,
        x: f64,
        z: f64,
        height: f64,
        dur: f64,
    },
    ArcSwap {
        from_idx: usize,
        to_idx: usize,
        from_start: (f64, f64),
        to_start: (f64, f64),
        has_from: bool,
        has_to: bool,
        dur: f64,
    },
    FinishJob {
        status_text: String,
        play_complete: bool,
        toast: Option<ToastEvent>,
    },
}

#[derive(Debug, Clone)]
pub struct ActiveStepState {
    pub step: ChoreoStep,
    pub age: f64,
    pub started: bool,
    pub start_x: f64,
    pub start_z: f64,
    pub start_rot_y: f64,
    pub start_y: f64,
    pub start_door: f64,
    pub start_curtain: f64,
}

impl ActiveStepState {
    pub fn new(step: ChoreoStep) -> Self {
        Self {
            step,
            age: 0.0,
            started: false,
            start_x: 0.0,
            start_z: 0.0,
            start_rot_y: 0.0,
            start_y: 0.0,
            start_door: 0.0,
            start_curtain: 0.0,
        }
    }
}
