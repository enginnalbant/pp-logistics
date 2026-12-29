use serde::{Deserialize, Serialize};

use crate::constants::{ContainerKey, Lane, PalletOrientation};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SlotDef {
    pub slot_idx: usize,
    pub row: usize,
    pub col: usize,
    pub lane: Lane,
    pub x: f64,
    pub z: f64,
    pub label: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Vec2Pos {
    pub x: f64,
    pub z: f64,
}

/// Returns true if the vehicle internal width can fit a 90°-rotated pallet without width overflow.
pub fn can_rotate_90_cleanly(key: ContainerKey, box_l_cm: f64) -> bool {
    key.spec().width_cm >= box_l_cm
}

/// Computes `(nx_rows, ny_cols, max_pallets)` for the given vehicle, orientation, and custom pallet footprint.
/// 90° rotation is selectable on ALL vehicles (any width overflow is surfaced as a warning).
pub fn grid_dims(
    key: ContainerKey,
    orientation: PalletOrientation,
    box_l_cm: f64,
    box_w_cm: f64,
) -> (usize, usize, usize) {
    let spec = key.spec();
    let (pl_cm, pw_cm) = orientation.footprint_cm_for(box_l_cm, box_w_cm);
    let nx = ((spec.length_cm - 2.0) / pl_cm).floor().max(1.0) as usize;
    let ny = ((spec.width_cm - 2.0) / pw_cm).floor().max(1.0) as usize;
    (nx, ny, nx * ny)
}

/// Distributes `total_items` across pallets as evenly as possible, up to `max_stack` (3, 4, or 5) per pallet.
pub fn distribute_items(total_items: usize, max_stack: usize) -> Vec<usize> {
    if total_items == 0 {
        return Vec::new();
    }
    let max_per = max_stack.clamp(1, 5);
    if total_items <= max_per {
        return vec![total_items];
    }
    let p = total_items.div_ceil(max_per);
    let base = total_items / p;
    let rem = total_items % p;
    let mut res = Vec::with_capacity(p);
    for i in 0..p {
        res.push(if i < rem { base + 1 } else { base });
    }
    res
}

/// Returns slots ordered Back-to-Front, Right-to-Left, FLUSHED TO THE RIGHT WALL (-Z)
/// with ZERO gap between adjacent pallets!
pub fn get_slots_for_container(
    key: ContainerKey,
    orientation: PalletOrientation,
    box_l_cm: f64,
    box_w_cm: f64,
) -> Vec<SlotDef> {
    let spec = key.spec();
    let (pl_cm, pw_cm) = orientation.footprint_cm_for(box_l_cm, box_w_cm);
    let (nx, ny, max_pallets) = grid_dims(key, orientation, box_l_cm, box_w_cm);

    let l = spec.length_cm / 100.0;
    let w = spec.width_cm / 100.0;
    let pl = pl_cm / 100.0;
    let pw = pw_cm / 100.0;

    let mut slots = Vec::with_capacity(max_pallets);
    for r in 0..nx {
        // Flushed to back wall (-L/2 + 0.02), zero gap between rows
        let x = -l / 2.0 + 0.02 + pl / 2.0 + (r as f64) * pl;
        let row_name = if r == 0 {
            "Arka".to_string()
        } else if r == nx - 1 {
            "Ön".to_string()
        } else {
            format!("Sıra {}", r + 1)
        };

        for c in 0..ny {
            // Flushed to right wall (-W/2 + 0.02), zero gap between pallets!
            let z = if ny == 1 && pw_cm > spec.width_cm {
                0.0 // Center single wide pallet so overflow is symmetrical in 3D view
            } else {
                -w / 2.0 + 0.02 + pw / 2.0 + (c as f64) * pw
            };
            let (lane, label) = if ny == 1 {
                (Lane::Center, format!("Enine {}", row_name))
            } else if c == 0 {
                (Lane::Right, format!("Sağ {}", row_name))
            } else if c == ny - 1 {
                (Lane::Left, format!("Sol {}", row_name))
            } else {
                (Lane::Center, format!("Orta {}", row_name))
            };
            slots.push(SlotDef {
                slot_idx: r * ny + c,
                row: r,
                col: c,
                lane,
                x,
                z,
                label,
            });
        }
    }
    slots
}

/// Temporary staging bay position outside rear doors (+X).
pub fn get_staging_slot_pos(
    key: ContainerKey,
    orientation: PalletOrientation,
    box_l_cm: f64,
    box_w_cm: f64,
    stage_idx: usize,
) -> Vec2Pos {
    let spec = key.spec();
    let l = spec.length_cm / 100.0;
    let w = spec.width_cm / 100.0;
    let (pl_cm, pw_cm) = orientation.footprint_cm_for(box_l_cm, box_w_cm);
    let pl = pl_cm / 100.0;
    let pw = pw_cm / 100.0;
    let base_x = l / 2.0 + 2.8;

    if orientation == PalletOrientation::Crosswise90 {
        Vec2Pos {
            x: base_x + (stage_idx as f64) * (pl + 0.35),
            z: 0.0,
        }
    } else {
        let z_right = -w / 2.0 + 0.02 + pw / 2.0;
        let z_left = z_right + pw + 0.25;
        let row = stage_idx / 2;
        let col = stage_idx % 2;
        Vec2Pos {
            x: base_x + (row as f64) * (pl + 0.25),
            z: if col == 0 { z_right } else { z_left },
        }
    }
}

/// Returns occupied slots in the SAME lane closer to the rear door (`row > target.row`),
/// ordered front-most to deepest so blockers are unloaded without collision.
pub fn get_blocking_slots(
    key: ContainerKey,
    orientation: PalletOrientation,
    box_l_cm: f64,
    box_w_cm: f64,
    live_counts: &[usize],
    target_slot_idx: usize,
) -> Vec<SlotDef> {
    let (nx, ny, _) = grid_dims(key, orientation, box_l_cm, box_w_cm);
    let slots = get_slots_for_container(key, orientation, box_l_cm, box_w_cm);
    let Some(target) = slots.get(target_slot_idx) else {
        return Vec::new();
    };
    let mut blockers = Vec::new();
    for r in ((target.row + 1)..nx).rev() {
        let b_idx = r * ny + target.col;
        if live_counts.get(b_idx).copied().unwrap_or(0) > 0 {
            blockers.push(slots[b_idx].clone());
        }
    }
    blockers
}

pub fn get_forklift_park_x(key: ContainerKey) -> f64 {
    key.spec().length_cm / 200.0 + 5.8
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_distribute_items_rules() {
        assert_eq!(distribute_items(0, 3), Vec::<usize>::new());
        assert_eq!(distribute_items(1, 3), vec![1]);
        assert_eq!(distribute_items(3, 3), vec![3]);
        assert_eq!(distribute_items(4, 3), vec![2, 2]);
        assert_eq!(distribute_items(4, 4), vec![4]);
        assert_eq!(distribute_items(5, 5), vec![5]);
        assert_eq!(distribute_items(6, 3), vec![3, 3]);
        assert_eq!(distribute_items(7, 3), vec![3, 2, 2]);
        assert_eq!(distribute_items(15, 5), vec![5, 5, 5]);
        assert_eq!(distribute_items(16, 4), vec![4, 4, 4, 4]);
    }

    #[test]
    fn test_right_aligned_zero_gap_slots_20dc() {
        let slots = get_slots_for_container(ContainerKey::Dc20, PalletOrientation::Lengthwise, 240.0, 90.0);
        assert_eq!(slots.len(), 4);
        assert_eq!(slots[0].label, "Sağ Arka");
        assert_eq!(slots[1].label, "Sol Arka");
        assert_eq!(slots[2].label, "Sağ Ön");
        assert_eq!(slots[3].label, "Sol Ön");
        assert!((slots[1].z - slots[0].z - 0.90).abs() < 1e-6);
        assert!((slots[2].x - slots[0].x - 2.40).abs() < 1e-6);
        assert!((slots[0].z - (-2.352 / 2.0 + 0.02 + 0.45)).abs() < 1e-6);
    }

    #[test]
    fn test_crosswise_90_rotation_support_all_vehicles() {
        // 240cm on 20'DC is selectable even though it overflows width slightly
        assert!(!can_rotate_90_cleanly(ContainerKey::Dc20, 240.0));
        // 230x72x40cm alternative standard fits cleanly on 20'DC when rotated 90°!
        assert!(can_rotate_90_cleanly(ContainerKey::Dc20, 230.0));
        let (nx20, ny20, max20) = grid_dims(ContainerKey::Dc20, PalletOrientation::Crosswise90, 230.0, 72.0);
        assert_eq!((nx20, ny20, max20), (8, 1, 8));

        // 13.6m Tenteli rotated 90° with 240x90: floor(1358 / 90) = 15 rows x 1 col = 15 pallets
        let (nx, ny, max_p) = grid_dims(ContainerKey::Tenteli, PalletOrientation::Crosswise90, 240.0, 90.0);
        assert_eq!((nx, ny, max_p), (15, 1, 15));
    }

    #[test]
    fn test_blocking_slots_order() {
        let blockers = get_blocking_slots(
            ContainerKey::Dc20,
            PalletOrientation::Lengthwise,
            240.0,
            90.0,
            &[3, 3, 2, 2],
            0,
        );
        assert_eq!(blockers.len(), 1);
        assert_eq!(blockers[0].slot_idx, 2);

        let all_full = vec![3; 10];
        let blockers_40 = get_blocking_slots(
            ContainerKey::Dc40,
            PalletOrientation::Lengthwise,
            240.0,
            90.0,
            &all_full,
            0,
        );
        let idxs: Vec<usize> = blockers_40.iter().map(|s| s.slot_idx).collect();
        assert_eq!(idxs, vec![8, 6, 4, 2]);
    }
}
