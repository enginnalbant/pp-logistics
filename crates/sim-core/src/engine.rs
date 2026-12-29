use std::collections::VecDeque;
use std::f64::consts::FRAC_PI_2;

use serde::{Deserialize, Serialize};

use crate::choreography::{
    ActiveStepState, ChoreoStep, ForkliftPose, FrameSnapshot, FxEvent, HoloBeamVisual,
    LivePalletVisual, PayloadKind, PayloadVisual, SoundEvent, StagedPalletVisual, ToastEvent,
    ease_in_out_cubic, ease_in_out_sine,
};
use crate::constants::{
    AccessMode, BOX_H_CM, BOX_L_CM, BOX_W_CM, ContainerKey, ContainerSpec, MAX_PALLET_TARE_KG,
    MAX_QTY, MAX_UNIT_KG, MIN_PALLET_TARE_KG, MIN_UNIT_KG, PALLET_H_CM, PalletOrientation,
};
use crate::metrics::{MetricsSnapshot, compute_metrics, format_loading_plan};
use crate::packing::{
    distribute_items, get_blocking_slots, get_forklift_park_x, get_slots_for_container,
    get_staging_slot_pos, grid_dims,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameUpdate {
    pub frame: FrameSnapshot,
    pub metrics: Option<MetricsSnapshot>,
    pub sounds: Vec<SoundEvent>,
    pub fx: Vec<FxEvent>,
    pub toasts: Vec<ToastEvent>,
    pub container_rebuilt: bool,
}

pub struct SimEngine {
    pub container_key: ContainerKey,
    pub access_mode: AccessMode,
    pub orientation: PalletOrientation,
    pub box_l_cm: f64,
    pub box_w_cm: f64,
    pub box_h_cm: f64,
    pub product_preset_name: String,
    pub max_stack: usize,
    pub qty: usize,
    pub unit_kg: f64,
    pub pallet_tare_kg: f64,
    pub allow_200cm: bool,
    pub forklift_enabled: bool,
    pub is_manual_layout: bool,
    pub slot_contents: Vec<usize>,
    pub overflow_stacks: Vec<usize>,
    pub speed_mult: f64,
    pub doors_open: bool,
    pub show_dunnage: bool,
    pub selected_slot_idx: i32,

    // Visual/animation runtime state
    pub door_open_frac: f64,
    pub curtain_open_frac: f64,
    pub forklift: ForkliftPose,
    pub live_pallets: Vec<Option<LivePalletVisual>>,
    pub staged_pallets: Vec<StagedPalletVisual>,
    pub holo_beam: Option<HoloBeamVisual>,
    pub status_text: String,
    pub is_busy: bool,

    // Queue & pending output
    job_id: u64,
    next_stage_id: u64,
    queue: VecDeque<ChoreoStep>,
    active_step: Option<ActiveStepState>,
    door_tween: Option<(f64, f64, f64, f64, f64)>,
    pending_sounds: Vec<SoundEvent>,
    pending_fx: Vec<FxEvent>,
    pending_toasts: Vec<ToastEvent>,
    ui_dirty: bool,
    container_rebuilt: bool,
}

impl Default for SimEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl SimEngine {
    pub fn new() -> Self {
        let key = ContainerKey::Dc20;
        let orient = PalletOrientation::Lengthwise;
        let (_, _, max_pallets) = grid_dims(key, orient, BOX_L_CM, BOX_W_CM);
        let park_x = get_forklift_park_x(key);
        let mut engine = Self {
            container_key: key,
            access_mode: AccessMode::Closed,
            orientation: orient,
            box_l_cm: BOX_L_CM,
            box_w_cm: BOX_W_CM,
            box_h_cm: BOX_H_CM,
            product_preset_name: "Standart Pilates (240×90×50)".to_string(),
            max_stack: 3,
            qty: 6,
            unit_kg: 95.0,
            pallet_tare_kg: 25.0,
            allow_200cm: false,
            forklift_enabled: false,
            is_manual_layout: false,
            slot_contents: vec![0; max_pallets],
            overflow_stacks: Vec::new(),
            speed_mult: 1.0,
            doors_open: true,
            show_dunnage: false,
            selected_slot_idx: -1,
            door_open_frac: 1.0,
            curtain_open_frac: 0.0,
            forklift: ForkliftPose {
                x: park_x,
                z: 0.0,
                rot_y: 0.0,
                fork_y: 0.04,
                inner_mast_y: 0.0,
                wheel_angle: 0.0,
                beacon_intensity: 0.25,
                visible: false,
                active: false,
                payload: None,
            },
            live_pallets: vec![None; max_pallets],
            staged_pallets: Vec::new(),
            holo_beam: None,
            status_text: "Arkadan Öne • Sağ→Sol Yükleme Hazır".to_string(),
            is_busy: false,
            job_id: 0,
            next_stage_id: 1,
            queue: VecDeque::new(),
            active_step: None,
            door_tween: None,
            pending_sounds: Vec::new(),
            pending_fx: Vec::new(),
            pending_toasts: Vec::new(),
            ui_dirty: true,
            container_rebuilt: true,
        };
        engine.apply_quantity_change(6, false);
        engine
    }

    pub fn vehicle_catalog() -> Vec<ContainerSpec> {
        ContainerKey::all().iter().map(|k| k.spec()).collect()
    }

    fn cancel_active_jobs(&mut self) {
        self.job_id += 1;
        self.queue.clear();
        self.active_step = None;
        self.holo_beam = None;
        self.staged_pallets.clear();
        self.forklift.payload = None;
        self.is_busy = false;
        self.forklift.active = false;
    }

    fn park_forklift_immediate(&mut self) {
        let px = get_forklift_park_x(self.container_key);
        self.forklift.x = px;
        self.forklift.z = 0.0;
        self.forklift.rot_y = 0.0;
        self.set_forklift_height(0.04);
        self.forklift.visible = self.forklift_enabled;
        self.forklift.active = false;
        self.forklift.payload = None;
    }

    fn set_forklift_height(&mut self, y: f64) {
        let clamped = y.max(0.04);
        self.forklift.fork_y = clamped;
        self.forklift.inner_mast_y = (clamped - 0.75).max(0.0);
    }

    fn sync_scene_immediate(&mut self) {
        self.staged_pallets.clear();
        self.holo_beam = None;
        self.forklift.payload = None;
        let slots = get_slots_for_container(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        self.live_pallets = slots
            .iter()
            .enumerate()
            .map(|(idx, s)| {
                let cnt = self.slot_contents.get(idx).copied().unwrap_or(0);
                if cnt > 0 {
                    Some(LivePalletVisual {
                        slot_idx: idx,
                        box_count: cnt,
                        x: s.x,
                        y: 0.0,
                        z: s.z,
                    })
                } else {
                    None
                }
            })
            .collect();
        self.park_forklift_immediate();
    }

    pub fn metrics(&self) -> MetricsSnapshot {
        compute_metrics(
            self.container_key,
            self.access_mode,
            self.orientation,
            self.box_l_cm,
            self.box_w_cm,
            self.box_h_cm,
            &self.product_preset_name,
            self.max_stack,
            &self.slot_contents,
            &self.overflow_stacks,
            self.qty,
            self.unit_kg,
            self.pallet_tare_kg,
            self.forklift_enabled,
            self.is_manual_layout,
            self.selected_slot_idx,
            self.show_dunnage,
            self.doors_open,
        )
    }

    pub fn loading_plan_text(&self) -> String {
        format_loading_plan(&self.metrics())
    }

    pub fn snapshot(&self) -> FrameSnapshot {
        FrameSnapshot {
            forklift: self.forklift.clone(),
            door_open_frac: self.door_open_frac,
            curtain_open_frac: self.curtain_open_frac,
            live_pallets: self.live_pallets.iter().flatten().cloned().collect(),
            staged_pallets: self.staged_pallets.clone(),
            holo_beam: self.holo_beam.clone(),
            status_text: self.status_text.clone(),
            is_busy: self.is_busy,
            container_key: self.container_key,
            access_mode: self.access_mode,
            orientation: self.orientation,
            selected_slot_idx: self.selected_slot_idx,
        }
    }

    pub fn apply_quantity_change(&mut self, new_qty: i32, incremental: bool) {
        let clamped = new_qty.clamp(0, MAX_QTY as i32) as usize;
        let (_, _, max_pallets) = grid_dims(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        let stacks = distribute_items(clamped, self.max_stack);

        self.cancel_active_jobs();

        let prev_contents = self.slot_contents.clone();
        if incremental {
            self.sync_scene_immediate();
        }

        self.qty = clamped;
        self.is_manual_layout = false;
        self.selected_slot_idx = -1;
        self.slot_contents = vec![0; max_pallets];
        self.overflow_stacks.clear();
        for (idx, cnt) in stacks.into_iter().enumerate() {
            if idx < max_pallets {
                self.slot_contents[idx] = cnt;
            } else {
                self.overflow_stacks.push(cnt);
            }
        }

        self.ui_dirty = true;

        if incremental {
            let mut shadow_live = prev_contents;
            shadow_live.resize(max_pallets, 0);
            let mut had_ops = false;
            for i in 0..max_pallets {
                let target_cnt = self.slot_contents[i];
                if shadow_live[i] != target_cnt {
                    self.enqueue_slot_operation(&mut shadow_live, i, target_cnt);
                    had_ops = true;
                }
            }
            if had_ops {
                self.queue.push_back(ChoreoStep::FinishJob {
                    status_text: "Arkadan Öne • Sağ→Sol Yükleme Hazır".to_string(),
                    play_complete: false,
                    toast: None,
                });
            }
        } else {
            self.enqueue_full_optimize();
        }
    }

    fn enqueue_full_optimize(&mut self) {
        let (_, _, max_pallets) = grid_dims(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        self.live_pallets = vec![None; max_pallets];
        self.staged_pallets.clear();
        self.park_forklift_immediate();

        let non_empty: Vec<(usize, usize)> = self
            .slot_contents
            .iter()
            .enumerate()
            .filter_map(|(idx, &cnt)| if cnt > 0 { Some((idx, cnt)) } else { None })
            .collect();

        if non_empty.is_empty() {
            self.status_text = "Araç temizlendi (0 Ürün)".to_string();
            self.is_busy = false;
            return;
        }

        let mut shadow_live = vec![0usize; max_pallets];
        for (idx, cnt) in non_empty {
            self.enqueue_slot_operation(&mut shadow_live, idx, cnt);
        }

        let m = self.metrics();
        self.queue.push_back(ChoreoStep::FinishJob {
            status_text: "Optimizasyon Tamamlandı • Arkadan Öne Sağ→Sol".to_string(),
            play_complete: true,
            toast: Some(ToastEvent {
                icon: "✨".to_string(),
                message: format!(
                    "{} Palet • {} Ekipman • %{:.1} Hacim",
                    m.occupied.len(),
                    m.inside_boxes,
                    m.vol_util
                ),
            }),
        });
    }

    fn enqueue_slot_operation(
        &mut self,
        shadow_live: &mut [usize],
        target_slot_idx: usize,
        new_box_count: usize,
    ) {
        let slots = get_slots_for_container(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        let Some(target) = slots.get(target_slot_idx).cloned() else {
            return;
        };
        let old_count = shadow_live.get(target_slot_idx).copied().unwrap_or(0);
        if old_count == new_box_count {
            return;
        }

        let cont = self.container_key.spec();
        let is_adding = new_box_count > old_count;
        let delta = new_box_count.abs_diff(old_count);

        if !self.forklift_enabled {
            let h_m = cont.height_cm / 100.0;
            self.queue.push_back(ChoreoStep::SetStatus {
                text: format!(
                    "Holo-Lift: #{} {} ({}{} ürün)",
                    target_slot_idx + 1,
                    target.label,
                    if is_adding { "+" } else { "-" },
                    delta
                ),
                busy: true,
            });
            self.queue.push_back(ChoreoStep::HoloLift {
                slot_idx: target_slot_idx,
                old_count,
                new_count: new_box_count,
                x: target.x,
                z: target.z,
                height: h_m,
                dur: if new_box_count > 0 { 0.65 } else { 0.45 },
            });
            shadow_live[target_slot_idx] = new_box_count;
            return;
        }

        // FORKLIFT ENGINE (Collision-Free + Exact Delta Carry!)
        self.queue.push_back(ChoreoStep::EnsureAccessOpen { dur: 0.5 });

        let blockers =
            get_blocking_slots(
                self.container_key,
                self.orientation,
                self.box_l_cm,
                self.box_w_cm,
                shadow_live,
                target_slot_idx,
            );
        let park_x = get_forklift_park_x(self.container_key);
        let w_m = cont.width_cm / 100.0;

        // ---- CASE B: FRONT BLOCKED + SIDE ACCESS (TENTELİ / AÇIK KASA) ----
        if !blockers.is_empty() && self.access_mode.has_side_access() {
            let mode_icon = if self.access_mode == AccessMode::Open {
                "🚚"
            } else {
                "🎪"
            };
            self.queue.push_back(ChoreoStep::SetStatus {
                text: format!(
                    "{} Ön Sıra Dolu — Yandan Erişim (#{} {} {}{} ürün)",
                    mode_icon,
                    target_slot_idx + 1,
                    target.label,
                    if is_adding { "+" } else { "-" },
                    delta
                ),
                busy: true,
            });
            let from_right = target.col == 0;
            let z_outside = if from_right {
                -w_m / 2.0 - 2.65
            } else {
                w_m / 2.0 + 2.65
            };
            let rot_face_in = if from_right { FRAC_PI_2 } else { -FRAC_PI_2 };
            let z_approach = if from_right {
                target.z - 1.25
            } else {
                target.z + 1.25
            };

            let seat_y = if is_adding {
                if old_count == 0 {
                    0.04
                } else {
                    (PALLET_H_CM + (old_count as f64) * self.box_h_cm) / 100.0
                }
            } else if new_box_count == 0 {
                0.04
            } else {
                (PALLET_H_CM + (new_box_count as f64) * self.box_h_cm) / 100.0
            };

            // Carry EXACT delta boxes if adding; drive in empty if removing!
            let carry_in_payload = if is_adding {
                Some(PayloadVisual {
                    kind: if old_count == 0 {
                        PayloadKind::Pallet
                    } else {
                        PayloadKind::SideBox
                    },
                    slot_idx: target_slot_idx,
                    box_count: delta,
                })
            } else {
                None
            };
            self.queue.push_back(ChoreoStep::SetPayload {
                payload: carry_in_payload,
            });

            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: z_outside,
                to_rot_y: 0.0,
                dur: 0.45,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: target.x,
                to_z: z_outside,
                to_rot_y: 0.0,
                dur: 0.64,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: target.x,
                to_z: z_outside,
                to_rot_y: rot_face_in,
                dur: 0.42,
            });

            if is_adding {
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: seat_y + 0.14,
                    dur: 0.36,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: target.x,
                    to_z: z_approach,
                    to_rot_y: rot_face_in,
                    dur: 0.62,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: seat_y,
                    dur: 0.44,
                });
                self.queue.push_back(ChoreoStep::SetPayload { payload: None });
                self.queue.push_back(ChoreoStep::CommitSlot {
                    slot_idx: target_slot_idx,
                    box_count: new_box_count,
                    x: target.x,
                    z: target.z,
                    ring_y: seat_y,
                    ring_color: 0x10b981,
                    ring_scale: 1.5,
                    sparks: true,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: target.x,
                    to_z: z_outside,
                    to_rot_y: rot_face_in,
                    dur: 0.54,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: 0.04,
                    dur: 0.28,
                });
            } else {
                // Removing exact `delta` items from side
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: seat_y,
                    dur: 0.36,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: target.x,
                    to_z: z_approach,
                    to_rot_y: rot_face_in,
                    dur: 0.62,
                });
                self.queue.push_back(ChoreoStep::CommitSlot {
                    slot_idx: target_slot_idx,
                    box_count: new_box_count,
                    x: target.x,
                    z: target.z,
                    ring_y: seat_y,
                    ring_color: 0xf97316,
                    ring_scale: 1.4,
                    sparks: false,
                });
                self.queue.push_back(ChoreoStep::SetPayload {
                    payload: Some(PayloadVisual {
                        kind: if new_box_count == 0 {
                            PayloadKind::Pallet
                        } else {
                            PayloadKind::SideBox
                        },
                        slot_idx: target_slot_idx,
                        box_count: delta,
                    }),
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: seat_y + 0.14,
                    dur: 0.32,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: target.x,
                    to_z: z_outside,
                    to_rot_y: rot_face_in,
                    dur: 0.56,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: 0.04,
                    dur: 0.30,
                });
                self.queue.push_back(ChoreoStep::SetPayload { payload: None });
            }

            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: target.x,
                to_z: z_outside,
                to_rot_y: 0.0,
                dur: 0.40,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: 0.0,
                to_rot_y: 0.0,
                dur: 0.62,
            });

            shadow_live[target_slot_idx] = new_box_count;
            return;
        }

        // ---- CASE C: FRONT BLOCKED + CLOSED CONTAINER (3-PHASE UNLOAD -> OPERATE -> RELOAD) ----
        let mut staged_records = Vec::new();
        if !blockers.is_empty() && !self.access_mode.has_side_access() {
            for (i, blk) in blockers.iter().enumerate() {
                let box_cnt = shadow_live[blk.slot_idx];
                let stage_pos = get_staging_slot_pos(
                    self.container_key,
                    self.orientation,
                    self.box_l_cm,
                    self.box_w_cm,
                    i,
                );
                let stage_id = self.next_stage_id;
                self.next_stage_id += 1;

                self.queue.push_back(ChoreoStep::SetStatus {
                    text: format!(
                        "🚧 Ön Palet (#{} {}) Geçici Alana Alınıyor...",
                        blk.slot_idx + 1,
                        blk.label
                    ),
                    busy: true,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: park_x,
                    to_z: blk.z,
                    to_rot_y: 0.0,
                    dur: 0.36,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: 0.04,
                    dur: 0.25,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: blk.x + 1.25,
                    to_z: blk.z,
                    to_rot_y: 0.0,
                    dur: 0.68,
                });
                self.queue.push_back(ChoreoStep::PickupLiveSlot {
                    slot_idx: blk.slot_idx,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: 0.16,
                    dur: 0.35,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: stage_pos.x + 1.25,
                    to_z: blk.z,
                    to_rot_y: 0.0,
                    dur: 0.72,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: stage_pos.x + 1.25,
                    to_z: stage_pos.z,
                    to_rot_y: 0.0,
                    dur: 0.35,
                });
                self.queue.push_back(ChoreoStep::LiftForks {
                    to_y: 0.04,
                    dur: 0.42,
                });
                self.queue.push_back(ChoreoStep::PlaceStaged {
                    stage_id,
                    slot_idx: blk.slot_idx,
                    box_count: box_cnt,
                    x: stage_pos.x,
                    z: stage_pos.z,
                });
                self.queue.push_back(ChoreoStep::MoveForklift {
                    to_x: park_x,
                    to_z: stage_pos.z,
                    to_rot_y: 0.0,
                    dur: 0.45,
                });

                staged_records.push((stage_id, blk.clone(), box_cnt, stage_pos));
            }
        }

        // ---- PHASE 2 (OR CASE A: PATH CLEAR): EXACT DELTA CARRY ADD OR REMOVE ----
        if is_adding {
            let seat_y = if old_count == 0 {
                0.04
            } else {
                (PALLET_H_CM + (old_count as f64) * self.box_h_cm) / 100.0
            };
            let payload_kind = if old_count == 0 {
                PayloadKind::Pallet
            } else {
                PayloadKind::DeltaBoxes
            };

            self.queue.push_back(ChoreoStep::SetStatus {
                text: format!(
                    "📦 #{} {} (+{} ürün yükleniyor)...",
                    target_slot_idx + 1,
                    target.label,
                    delta
                ),
                busy: true,
            });
            self.queue.push_back(ChoreoStep::SetPayload {
                payload: Some(PayloadVisual {
                    kind: payload_kind,
                    slot_idx: target_slot_idx,
                    box_count: delta,
                }),
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.35,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: seat_y + 0.12,
                dur: 0.32,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: target.x + 1.25,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.72,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: seat_y,
                dur: 0.45,
            });
            self.queue.push_back(ChoreoStep::SetPayload { payload: None });
            self.queue.push_back(ChoreoStep::CommitSlot {
                slot_idx: target_slot_idx,
                box_count: new_box_count,
                x: target.x,
                z: target.z,
                ring_y: seat_y,
                ring_color: 0x10b981,
                ring_scale: 1.5,
                sparks: true,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.56,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: 0.04,
                dur: 0.28,
            });
        } else {
            // Removing exact `delta` items: drive in empty, pick up `delta` boxes, carry out!
            let pick_y = if new_box_count == 0 {
                0.04
            } else {
                (PALLET_H_CM + (new_box_count as f64) * self.box_h_cm) / 100.0
            };
            let payload_kind = if new_box_count == 0 {
                PayloadKind::Pallet
            } else {
                PayloadKind::DeltaBoxes
            };

            self.queue.push_back(ChoreoStep::SetStatus {
                text: format!(
                    "📤 #{} {} (-{} ürün çıkarılıyor)...",
                    target_slot_idx + 1,
                    target.label,
                    delta
                ),
                busy: true,
            });
            self.queue.push_back(ChoreoStep::SetPayload { payload: None });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.35,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: pick_y,
                dur: 0.32,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: target.x + 1.25,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.70,
            });
            self.queue.push_back(ChoreoStep::CommitSlot {
                slot_idx: target_slot_idx,
                box_count: new_box_count,
                x: target.x,
                z: target.z,
                ring_y: pick_y,
                ring_color: 0xf97316,
                ring_scale: 1.4,
                sparks: false,
            });
            self.queue.push_back(ChoreoStep::SetPayload {
                payload: Some(PayloadVisual {
                    kind: payload_kind,
                    slot_idx: target_slot_idx,
                    box_count: delta,
                }),
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: pick_y + 0.12,
                dur: 0.30,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: target.z,
                to_rot_y: 0.0,
                dur: 0.62,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: 0.04,
                dur: 0.32,
            });
            self.queue.push_back(ChoreoStep::SetPayload { payload: None });
        }

        shadow_live[target_slot_idx] = new_box_count;

        // ---- PHASE 3: RELOAD STAGED BLOCKERS (DEEPEST FIRST) ----
        for (stage_id, blk, box_cnt, stage_pos) in staged_records.into_iter().rev() {
            self.queue.push_back(ChoreoStep::SetStatus {
                text: format!(
                    "🔄 Ön Palet (#{} {}) Yerine Geri Yerleştiriliyor...",
                    blk.slot_idx + 1,
                    blk.label
                ),
                busy: true,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: stage_pos.z,
                to_rot_y: 0.0,
                dur: 0.34,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: stage_pos.x + 1.25,
                to_z: stage_pos.z,
                to_rot_y: 0.0,
                dur: 0.48,
            });
            self.queue.push_back(ChoreoStep::PickupStaged { stage_id });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: 0.16,
                dur: 0.35,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: stage_pos.x + 1.25,
                to_z: blk.z,
                to_rot_y: 0.0,
                dur: 0.32,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: blk.x + 1.25,
                to_z: blk.z,
                to_rot_y: 0.0,
                dur: 0.72,
            });
            self.queue.push_back(ChoreoStep::LiftForks {
                to_y: 0.04,
                dur: 0.45,
            });
            self.queue.push_back(ChoreoStep::SetPayload { payload: None });
            self.queue.push_back(ChoreoStep::CommitSlot {
                slot_idx: blk.slot_idx,
                box_count: box_cnt,
                x: blk.x,
                z: blk.z,
                ring_y: 0.02,
                ring_color: 0x38bdf8,
                ring_scale: 1.4,
                sparks: false,
            });
            self.queue.push_back(ChoreoStep::MoveForklift {
                to_x: park_x,
                to_z: blk.z,
                to_rot_y: 0.0,
                dur: 0.55,
            });
        }

        self.queue.push_back(ChoreoStep::MoveForklift {
            to_x: park_x,
            to_z: 0.0,
            to_rot_y: 0.0,
            dur: 0.35,
        });
    }

    pub fn run_blocker_demo(&mut self) {
        self.cancel_active_jobs();
        let (nx, ny, max_pallets) = grid_dims(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        self.max_stack = self.max_stack.max(4);
        self.allow_200cm = true;
        self.forklift_enabled = true;

        self.slot_contents = vec![0; max_pallets];
        if nx >= 2 && ny >= 2 {
            self.slot_contents[0] = 3; // Sağ Arka (target)
            self.slot_contents[1] = 3; // Sol Arka
            self.slot_contents[ny] = 2; // Sağ Ön (blocker!)
            self.slot_contents[ny + 1] = 2; // Sol Ön
            self.qty = 10;
        } else if max_pallets >= 2 {
            self.slot_contents[0] = 3;
            self.slot_contents[1] = 2; // Front blocker in 1-col mode
            self.qty = 5;
        } else {
            self.slot_contents[0] = 3;
            self.qty = 3;
        }

        self.overflow_stacks.clear();
        self.is_manual_layout = false;
        self.selected_slot_idx = -1;

        self.sync_scene_immediate();

        let toast_msg = if self.access_mode.has_side_access() {
            "Blokaj Testi: Yandan 90° Erişim ile +1 Ürün Ekleniyor!"
        } else {
            "Blokaj Testi: Ön Paleti Çıkar → +1 Ürün Ekle → Geri Yerleştir!"
        };
        self.pending_toasts.push(ToastEvent {
            icon: "⚡".to_string(),
            message: toast_msg.to_string(),
        });

        let mut shadow_live = self.slot_contents.clone();
        self.slot_contents[0] = 4;
        self.qty += 1;
        self.ui_dirty = true;

        self.enqueue_slot_operation(&mut shadow_live, 0, 4);
        self.queue.push_back(ChoreoStep::FinishJob {
            status_text: "Blokaj Senaryosu Başarıyla Tamamlandı ✓".to_string(),
            play_complete: true,
            toast: None,
        });
    }

    pub fn execute_manual_swap(&mut self, from_idx: usize, to_idx: usize) {
        if self.is_busy || from_idx == to_idx {
            return;
        }
        let max_pallets = self.slot_contents.len();
        if from_idx >= max_pallets || to_idx >= max_pallets {
            return;
        }
        let from_cnt = self.slot_contents[from_idx];
        let to_cnt = self.slot_contents[to_idx];
        if from_cnt == 0 {
            return;
        }

        self.slot_contents[from_idx] = to_cnt;
        self.slot_contents[to_idx] = from_cnt;
        self.is_manual_layout = true;
        self.ui_dirty = true;

        let slots = get_slots_for_container(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        let s_from = &slots[from_idx];
        let s_to = &slots[to_idx];

        let from_start = self.live_pallets[from_idx]
            .as_ref()
            .map(|p| (p.x, p.z))
            .unwrap_or((s_from.x, s_from.z));
        let to_start = self.live_pallets[to_idx]
            .as_ref()
            .map(|p| (p.x, p.z))
            .unwrap_or((s_to.x, s_to.z));

        self.live_pallets.swap(from_idx, to_idx);
        if let Some(p) = self.live_pallets[to_idx].as_mut() {
            p.slot_idx = to_idx;
        }
        if let Some(p) = self.live_pallets[from_idx].as_mut() {
            p.slot_idx = from_idx;
        }

        self.queue.push_back(ChoreoStep::ArcSwap {
            from_idx,
            to_idx,
            from_start,
            to_start,
            has_from: from_cnt > 0,
            has_to: to_cnt > 0,
            dur: 0.45,
        });

        let msg = if to_cnt > 0 {
            format!("#{} ↔ #{} Yer Değiştirildi", from_idx + 1, to_idx + 1)
        } else {
            format!("Palet #{} ({}) konumuna taşındı", to_idx + 1, s_to.label)
        };
        self.pending_toasts.push(ToastEvent {
            icon: "✋".to_string(),
            message: msg,
        });
    }

    pub fn select_container(&mut self, key_str: &str) {
        let Some(key) = ContainerKey::from_str_key(key_str) else {
            return;
        };
        self.container_key = key;
        self.access_mode = key.spec().default_access;
        self.door_open_frac = if self.doors_open { 1.0 } else { 0.0 };
        self.curtain_open_frac = if self.access_mode == AccessMode::Tenteli && self.doors_open {
            1.0
        } else {
            0.0
        };
        self.container_rebuilt = true;
        self.apply_quantity_change(self.qty as i32, false);
        self.pending_toasts.push(ToastEvent {
            icon: "🚛".to_string(),
            message: format!("{} seçildi", key.spec().name),
        });
    }

    pub fn set_access_mode(&mut self, mode_str: &str) {
        let Some(mode) = AccessMode::from_str_mode(mode_str) else {
            return;
        };
        self.access_mode = mode;
        self.curtain_open_frac = if mode == AccessMode::Tenteli && self.doors_open {
            1.0
        } else {
            0.0
        };
        self.container_rebuilt = true;
        self.ui_dirty = true;
        let (icon, msg) = match mode {
            AccessMode::Tenteli => ("🎪", "Tenteli Araç: Yan perde açılır, öndeki palet sökülmeden yandan yüklenir."),
            AccessMode::Open => ("🚚", "Açık Kasa: Yan duvar yok, tüm paletlere yandan/üstten direkt erişim."),
            AccessMode::Closed => ("🔒", "Kapalı Kasa: Arka kapıdan yükleme; blokajda öndeki palet çıkarılıp geri takılır."),
        };
        self.pending_toasts.push(ToastEvent {
            icon: icon.to_string(),
            message: msg.to_string(),
        });
    }

    pub fn set_orientation(&mut self, orient_str: &str) {
        let Some(orient) = PalletOrientation::from_str_orient(orient_str) else {
            return;
        };
        self.orientation = orient;
        self.container_rebuilt = true;
        self.apply_quantity_change(self.qty as i32, false);
        self.pending_toasts.push(ToastEvent {
            icon: "🔄".to_string(),
            message: match orient {
                PalletOrientation::Lengthwise => {
                    format!("Palet Yönü: Boyuna ({:.0}×{:.0} cm)", self.box_l_cm, self.box_w_cm)
                }
                PalletOrientation::Crosswise90 => {
                    format!("Palet Yönü: Enine 90° ({:.0}×{:.0} cm)", self.box_w_cm, self.box_l_cm)
                }
            },
        });
    }

    pub fn set_200cm_mode(&mut self, enabled: bool) {
        self.set_max_stack(if enabled { 4 } else { 3 });
    }

    pub fn set_max_stack(&mut self, max_stack: usize) {
        let clamped = max_stack.clamp(1, 5);
        self.max_stack = clamped;
        self.allow_200cm = clamped >= 4;
        self.apply_quantity_change(self.qty as i32, false);
        let stack_h = PALLET_H_CM + (clamped as f64) * self.box_h_cm;
        self.pending_toasts.push(ToastEvent {
            icon: "📦".to_string(),
            message: format!("{}'li İstif Modu aktif (Palet yüksekliği: {:.0} cm)", clamped, stack_h),
        });
    }

    pub fn set_box_dims(
        &mut self,
        l_cm: f64,
        w_cm: f64,
        h_cm: f64,
        unit_kg: Option<f64>,
        name: Option<String>,
    ) {
        if l_cm.is_finite() {
            self.box_l_cm = l_cm.clamp(40.0, 400.0);
        }
        if w_cm.is_finite() {
            self.box_w_cm = w_cm.clamp(30.0, 260.0);
        }
        if h_cm.is_finite() {
            self.box_h_cm = h_cm.clamp(15.0, 150.0);
        }
        if let Some(kg) = unit_kg {
            if kg.is_finite() {
                self.unit_kg = kg.clamp(MIN_UNIT_KG, MAX_UNIT_KG);
            }
        }
        if let Some(n) = name {
            if !n.trim().is_empty() {
                self.product_preset_name = n.trim().to_string();
            }
        }
        self.container_rebuilt = true;
        self.apply_quantity_change(self.qty as i32, false);
        self.pending_toasts.push(ToastEvent {
            icon: "📐".to_string(),
            message: format!(
                "Koli ölçüsü güncellendi: {:.0}×{:.0}×{:.0} cm ({})",
                self.box_l_cm, self.box_w_cm, self.box_h_cm, self.product_preset_name
            ),
        });
    }

    pub fn set_forklift_mode(&mut self, enabled: bool) {
        self.forklift_enabled = enabled;
        self.park_forklift_immediate();
        self.ui_dirty = true;
        self.pending_toasts.push(ToastEvent {
            icon: if enabled { "🚜".to_string() } else { "✨".to_string() },
            message: if enabled {
                "3D Forklift Motoru Aktif".to_string()
            } else {
                "Holo-Lift Manyetik Lazer Aktif".to_string()
            },
        });
    }

    pub fn set_doors_open(&mut self, open: bool) {
        self.doors_open = open;
        self.door_tween = Some((
            0.0,
            0.65,
            self.door_open_frac,
            self.curtain_open_frac,
            if open { 1.0 } else { 0.0 },
        ));
        self.ui_dirty = true;
    }

    pub fn set_show_dunnage(&mut self, show: bool) {
        self.show_dunnage = show;
        self.ui_dirty = true;
    }

    pub fn set_unit_kg(&mut self, kg: f64) {
        if kg.is_finite() {
            self.unit_kg = kg.clamp(MIN_UNIT_KG, MAX_UNIT_KG);
            self.ui_dirty = true;
        }
    }

    pub fn set_pallet_tare_kg(&mut self, kg: f64) {
        if kg.is_finite() {
            self.pallet_tare_kg = kg.clamp(MIN_PALLET_TARE_KG, MAX_PALLET_TARE_KG);
            self.ui_dirty = true;
        }
    }

    pub fn set_speed_mult(&mut self, mult: f64) {
        if mult.is_finite() {
            self.speed_mult = mult.clamp(0.2, 4.0);
        }
    }

    pub fn select_slot(&mut self, slot_idx: i32) -> Option<[f64; 3]> {
        if slot_idx < 0 || self.selected_slot_idx == slot_idx {
            self.selected_slot_idx = -1;
            self.ui_dirty = true;
            return None;
        }
        let slots = get_slots_for_container(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
        if let Some(s) = slots.get(slot_idx as usize) {
            self.selected_slot_idx = slot_idx;
            self.ui_dirty = true;
            Some([s.x, 0.9, s.z])
        } else {
            self.selected_slot_idx = -1;
            self.ui_dirty = true;
            None
        }
    }

    pub fn tick(&mut self, raw_dt_sec: f64, elapsed_sec: f64) -> FrameUpdate {
        let raw_dt = if raw_dt_sec.is_finite() {
            raw_dt_sec.clamp(0.0, 0.05)
        } else {
            0.0
        };
        let dt = raw_dt * self.speed_mult;

        if let Some((mut age, dur, d0, c0, target)) = self.door_tween {
            age += dt;
            let t = (age / dur).min(1.0);
            let e = ease_in_out_cubic(t);
            self.door_open_frac = d0 + (target - d0) * e;
            if self.access_mode == AccessMode::Tenteli {
                self.curtain_open_frac = c0 + (target - c0) * e;
            }
            if t >= 1.0 {
                self.door_tween = None;
            } else {
                self.door_tween = Some((age, dur, d0, c0, target));
            }
        }

        let prev_fx = self.forklift.x;
        let prev_fz = self.forklift.z;

        let mut remaining_dt = dt;
        let mut guard = 0;
        while guard < 64 {
            guard += 1;
            if self.active_step.is_none() {
                if let Some(next_step) = self.queue.pop_front() {
                    self.active_step = Some(ActiveStepState::new(next_step));
                } else {
                    break;
                }
            }

            let mut active = self.active_step.take().unwrap();
            let finished = self.advance_step(&mut active, &mut remaining_dt);
            if !finished {
                self.active_step = Some(active);
                break;
            }
        }

        let dist_moved = (self.forklift.x - prev_fx).hypot(self.forklift.z - prev_fz);
        if dist_moved > 0.0001 {
            self.forklift.wheel_angle -= dist_moved / 0.26;
        }
        self.forklift.active = self.is_busy && self.forklift_enabled;
        self.forklift.beacon_intensity = if self.forklift.active {
            0.6 + 0.9 * (elapsed_sec * 8.0).sin().abs()
        } else {
            0.25
        };

        let metrics = if self.ui_dirty {
            self.ui_dirty = false;
            Some(self.metrics())
        } else {
            None
        };
        let container_rebuilt = self.container_rebuilt;
        self.container_rebuilt = false;

        FrameUpdate {
            frame: self.snapshot(),
            metrics,
            sounds: std::mem::take(&mut self.pending_sounds),
            fx: std::mem::take(&mut self.pending_fx),
            toasts: std::mem::take(&mut self.pending_toasts),
            container_rebuilt,
        }
    }

    fn advance_step(&mut self, active: &mut ActiveStepState, remaining_dt: &mut f64) -> bool {
        match active.step.clone() {
            ChoreoStep::SetStatus { text, busy } => {
                self.status_text = text;
                self.is_busy = busy;
                true
            }
            ChoreoStep::SetPayload { payload } => {
                self.forklift.payload = payload;
                true
            }
            ChoreoStep::PickupLiveSlot { slot_idx } => {
                if let Some(rec) = self.live_pallets.get_mut(slot_idx).and_then(|o| o.take()) {
                    self.forklift.payload = Some(PayloadVisual {
                        kind: PayloadKind::Pallet,
                        slot_idx,
                        box_count: rec.box_count,
                    });
                }
                true
            }
            ChoreoStep::PlaceStaged {
                stage_id,
                slot_idx,
                box_count,
                x,
                z,
            } => {
                self.forklift.payload = None;
                self.staged_pallets.push(StagedPalletVisual {
                    id: stage_id,
                    slot_idx,
                    box_count,
                    x,
                    z,
                });
                self.pending_sounds.push(SoundEvent::SoftSeat);
                self.pending_fx.push(FxEvent::SoftRing {
                    x,
                    y: 0.02,
                    z,
                    color_hex: 0xf59e0b,
                    max_scale: 1.35,
                });
                true
            }
            ChoreoStep::PickupStaged { stage_id } => {
                if let Some(pos) = self.staged_pallets.iter().position(|s| s.id == stage_id) {
                    let s = self.staged_pallets.remove(pos);
                    self.forklift.payload = Some(PayloadVisual {
                        kind: PayloadKind::Pallet,
                        slot_idx: s.slot_idx,
                        box_count: s.box_count,
                    });
                }
                true
            }
            ChoreoStep::CommitSlot {
                slot_idx,
                box_count,
                x,
                z,
                ring_y,
                ring_color,
                ring_scale,
                sparks,
            } => {
                if slot_idx < self.live_pallets.len() {
                    self.live_pallets[slot_idx] = if box_count > 0 {
                        Some(LivePalletVisual {
                            slot_idx,
                            box_count,
                            x,
                            y: 0.0,
                            z,
                        })
                    } else {
                        None
                    };
                }
                self.pending_sounds.push(SoundEvent::SoftSeat);
                self.pending_fx.push(FxEvent::SoftRing {
                    x,
                    y: ring_y,
                    z,
                    color_hex: ring_color,
                    max_scale: ring_scale,
                });
                if sparks {
                    self.pending_fx.push(FxEvent::MicroSparks {
                        x,
                        y: ring_y,
                        z,
                        color_hex: 0xfde68a,
                        count: 12,
                    });
                }
                true
            }
            ChoreoStep::FinishJob {
                status_text,
                play_complete,
                toast,
            } => {
                self.status_text = status_text;
                self.is_busy = false;
                self.forklift.active = false;
                if play_complete {
                    self.pending_sounds.push(SoundEvent::Complete);
                }
                if let Some(t) = toast {
                    self.pending_toasts.push(t);
                }
                true
            }
            ChoreoStep::EnsureAccessOpen { dur } => {
                if !active.started {
                    if self.doors_open
                        && self.door_open_frac >= 0.98
                        && (self.access_mode != AccessMode::Tenteli
                            || self.curtain_open_frac >= 0.98)
                    {
                        return true;
                    }
                    self.doors_open = true;
                    self.ui_dirty = true;
                    active.start_door = self.door_open_frac;
                    active.start_curtain = self.curtain_open_frac;
                    active.started = true;
                }
                let step_dt = (*remaining_dt).min((dur - active.age).max(0.0));
                active.age += step_dt;
                *remaining_dt -= step_dt;
                let t = (active.age / dur.max(0.05)).min(1.0);
                let e = ease_in_out_cubic(t);
                self.door_open_frac = active.start_door + (1.0 - active.start_door) * e;
                if self.access_mode == AccessMode::Tenteli {
                    self.curtain_open_frac =
                        active.start_curtain + (1.0 - active.start_curtain) * e;
                }
                t >= 1.0
            }
            ChoreoStep::MoveForklift {
                to_x,
                to_z,
                to_rot_y,
                dur,
            } => {
                if !active.started {
                    active.start_x = self.forklift.x;
                    active.start_z = self.forklift.z;
                    active.start_rot_y = self.forklift.rot_y;
                    active.started = true;
                }
                let step_dt = (*remaining_dt).min((dur - active.age).max(0.0));
                active.age += step_dt;
                *remaining_dt -= step_dt;
                let t = (active.age / dur.max(0.05)).min(1.0);
                let e = ease_in_out_cubic(t);
                self.forklift.x = active.start_x + (to_x - active.start_x) * e;
                self.forklift.z = active.start_z + (to_z - active.start_z) * e;
                self.forklift.rot_y = active.start_rot_y + (to_rot_y - active.start_rot_y) * e;
                t >= 1.0
            }
            ChoreoStep::LiftForks { to_y, dur } => {
                if !active.started {
                    active.start_y = self.forklift.fork_y;
                    if (to_y - active.start_y).abs() > 0.04 {
                        self.pending_sounds.push(SoundEvent::Hydraulic {
                            dur: dur / self.speed_mult,
                            f0: if to_y > active.start_y { 90.0 } else { 125.0 },
                            f1: if to_y > active.start_y { 135.0 } else { 85.0 },
                        });
                    }
                    active.started = true;
                }
                let step_dt = (*remaining_dt).min((dur - active.age).max(0.0));
                active.age += step_dt;
                *remaining_dt -= step_dt;
                let t = (active.age / dur.max(0.05)).min(1.0);
                let e = ease_in_out_sine(t);
                self.set_forklift_height(active.start_y + (to_y - active.start_y) * e);
                t >= 1.0
            }
            ChoreoStep::HoloLift {
                slot_idx,
                old_count,
                new_count,
                x,
                z,
                height,
                dur,
            } => {
                let color_hex = if new_count > old_count {
                    0x22d3ee
                } else {
                    0xf97316
                };
                if !active.started {
                    self.pending_sounds.push(SoundEvent::HoloBeam {
                        dur: 0.6 / self.speed_mult,
                        f0: 280.0,
                        f1: 540.0,
                    });
                    if slot_idx < self.live_pallets.len() {
                        self.live_pallets[slot_idx] = if new_count > 0 {
                            Some(LivePalletVisual {
                                slot_idx,
                                box_count: new_count,
                                x,
                                y: 0.85,
                                z,
                            })
                        } else {
                            None
                        };
                    }
                    active.started = true;
                }
                let step_dt = (*remaining_dt).min((dur - active.age).max(0.0));
                active.age += step_dt;
                *remaining_dt -= step_dt;
                let t = (active.age / dur.max(0.05)).min(1.0);

                if new_count > 0 {
                    let e = ease_in_out_cubic(t);
                    if let Some(p) = self.live_pallets.get_mut(slot_idx).and_then(|o| o.as_mut()) {
                        p.y = 0.85 * (1.0 - e);
                    }
                    let scan_y =
                        0.08 + ((PALLET_H_CM + (new_count as f64) * self.box_h_cm) / 100.0) * e;
                    self.holo_beam = Some(HoloBeamVisual {
                        x,
                        z,
                        height,
                        scan_y,
                        color_hex,
                    });
                } else {
                    let e = ease_in_out_sine(t);
                    self.holo_beam = Some(HoloBeamVisual {
                        x,
                        z,
                        height,
                        scan_y: 1.6 * (1.0 - e),
                        color_hex,
                    });
                }

                if t >= 1.0 {
                    self.holo_beam = None;
                    if new_count > 0 {
                        self.pending_sounds.push(SoundEvent::SoftSeat);
                        self.pending_fx.push(FxEvent::SoftRing {
                            x,
                            y: 0.02,
                            z,
                            color_hex: 0x22d3ee,
                            max_scale: 1.5,
                        });
                    } else {
                        self.pending_fx.push(FxEvent::SoftRing {
                            x,
                            y: 0.02,
                            z,
                            color_hex: 0xf97316,
                            max_scale: 1.4,
                        });
                    }
                    true
                } else {
                    false
                }
            }
            ChoreoStep::ArcSwap {
                from_idx,
                to_idx,
                from_start,
                to_start,
                has_from,
                has_to,
                dur,
            } => {
                let slots = get_slots_for_container(self.container_key, self.orientation, self.box_l_cm, self.box_w_cm);
                let s_from = &slots[from_idx];
                let s_to = &slots[to_idx];
                let step_dt = (*remaining_dt).min((dur - active.age).max(0.0));
                active.age += step_dt;
                *remaining_dt -= step_dt;
                let t = (active.age / dur.max(0.05)).min(1.0);
                let e = ease_in_out_cubic(t);

                if has_from {
                    if let Some(p) = self.live_pallets.get_mut(to_idx).and_then(|o| o.as_mut()) {
                        p.x = from_start.0 + (s_to.x - from_start.0) * e;
                        p.y = (t * std::f64::consts::PI).sin() * 0.25;
                        p.z = from_start.1 + (s_to.z - from_start.1) * e;
                    }
                }
                if has_to {
                    if let Some(p) = self.live_pallets.get_mut(from_idx).and_then(|o| o.as_mut()) {
                        p.x = to_start.0 + (s_from.x - to_start.0) * e;
                        p.y = (t * std::f64::consts::PI).sin() * 0.45;
                        p.z = to_start.1 + (s_from.z - to_start.1) * e;
                    }
                }

                if t >= 1.0 {
                    if has_from {
                        if let Some(p) = self.live_pallets.get_mut(to_idx).and_then(|o| o.as_mut()) {
                            p.x = s_to.x;
                            p.y = 0.0;
                            p.z = s_to.z;
                        }
                        self.pending_fx.push(FxEvent::SoftRing {
                            x: s_to.x,
                            y: 0.02,
                            z: s_to.z,
                            color_hex: 0x10b981,
                            max_scale: 1.45,
                        });
                        self.pending_sounds.push(SoundEvent::SoftSeat);
                    }
                    if has_to {
                        if let Some(p) =
                            self.live_pallets.get_mut(from_idx).and_then(|o| o.as_mut())
                        {
                            p.x = s_from.x;
                            p.y = 0.0;
                            p.z = s_from.z;
                        }
                        self.pending_fx.push(FxEvent::SoftRing {
                            x: s_from.x,
                            y: 0.02,
                            z: s_from.z,
                            color_hex: 0xa855f7,
                            max_scale: 1.45,
                        });
                    }
                    true
                } else {
                    false
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tick_until_idle(engine: &mut SimEngine) -> Vec<Option<PayloadVisual>> {
        let mut payloads = Vec::new();
        let mut t = 0.0;
        for _ in 0..2500 {
            let u = engine.tick(0.05, t);
            t += 0.05;
            if u.frame.forklift.payload.is_some() {
                payloads.push(u.frame.forklift.payload.clone());
            }
            if !u.frame.is_busy && engine.queue.is_empty() && engine.active_step.is_none() {
                break;
            }
        }
        payloads
    }

    #[test]
    fn test_delta_carry_exact_add_and_remove() {
        let mut engine = SimEngine::new();
        assert!(!engine.forklift_enabled); // Default forklift animation is OFF
        engine.set_forklift_mode(true);
        // Start with 1 item in slot 0
        engine.apply_quantity_change(1, false);
        tick_until_idle(&mut engine);
        assert_eq!(engine.slot_contents, vec![1, 0, 0, 0]);

        // Add +1 item (1 -> 2): forklift MUST carry DeltaBoxes { box_count: 1 }!
        engine.apply_quantity_change(2, true);
        let add1_payloads = tick_until_idle(&mut engine);
        assert!(add1_payloads.iter().flatten().any(|p| p.kind == PayloadKind::DeltaBoxes && p.box_count == 1));
        assert!(!add1_payloads.iter().flatten().any(|p| p.box_count == 2));

        // Remove -1 item (2 -> 1): forklift MUST carry DeltaBoxes { box_count: 1 } out!
        engine.apply_quantity_change(1, true);
        let rem1_payloads = tick_until_idle(&mut engine);
        assert!(rem1_payloads.iter().flatten().any(|p| p.kind == PayloadKind::DeltaBoxes && p.box_count == 1));
        assert_eq!(engine.live_pallets[0].as_ref().unwrap().box_count, 1);
    }

    #[test]
    fn test_all_15_vehicles_and_90_deg_rotation() {
        assert_eq!(SimEngine::vehicle_catalog().len(), 15);
        let mut engine = SimEngine::new();
        engine.select_container("tenteli");
        engine.set_orientation("crosswise_90");
        assert_eq!(engine.orientation, PalletOrientation::Crosswise90);
        assert_eq!(engine.metrics().max_pallets, 15);

        // 90° rotation stays selectable on 20'DC and surfaces a width warning for 240cm
        engine.select_container("20dc");
        assert_eq!(engine.orientation, PalletOrientation::Crosswise90);
        assert!(engine.metrics().warnings.iter().any(|w| w.code == "width_overflow"));

        // Switching to 230x72x40cm alternative standard fits 20'DC cleanly in 90° mode + 5-stack!
        engine.set_box_dims(230.0, 72.0, 40.0, Some(75.0), Some("Alternatif 230×72×40".to_string()));
        engine.set_max_stack(5);
        let m = engine.metrics();
        assert_eq!(m.max_stack, 5);
        assert_eq!(m.max_pallets, 8);
        assert!(!m.warnings.iter().any(|w| w.code == "width_overflow"));
        assert!(!m.warnings.iter().any(|w| w.code == "height_overflow"));
    }

    #[test]
    fn test_closed_blocker_demo_adds_exact_1_box() {
        let mut engine = SimEngine::new();
        tick_until_idle(&mut engine);
        engine.run_blocker_demo();
        let payloads = tick_until_idle(&mut engine);
        // Blocker slot 2 carried as Pallet(2), target slot 0 gets DeltaBoxes(1)!
        assert!(payloads.iter().flatten().any(|p| p.kind == PayloadKind::DeltaBoxes && p.box_count == 1));
        let live_counts: Vec<usize> = engine
            .live_pallets
            .iter()
            .map(|p| p.as_ref().map(|x| x.box_count).unwrap_or(0))
            .collect();
        assert_eq!(live_counts, vec![4, 3, 2, 2]);
    }
}
