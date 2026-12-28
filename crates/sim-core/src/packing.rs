use serde::{Deserialize, Serialize};

use crate::constants::{ContainerKey, Lane, PALLET_L_CM, PalletOrientation};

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

/// Returns true if the vehicle internal width can fit a 90°-rotated (240 cm wide) pallet.
pub fn can_rotate_90(key: ContainerKey) -> bool {
    key.spec().width_cm >= PALLET_L_CM
}

/// Computes `(nx_rows, ny_cols, max_pallets)` for the given vehicle and pallet orientation.
pub fn grid_dims(key: ContainerKey, orientation: PalletOrientation) -> (usize, usize, usize) {
    let spec = key.spec();
    let eff_orient = if orientation == PalletOrientation::Crosswise90 && !can_rotate_90(key) {
        PalletOrientation::Lengthwise
    } else {
        orientation
    };
    let (pl_cm, pw_cm) = eff_orient.footprint_cm();
    let nx = ((spec.length_cm - 2.0) / pl_cm).floor().max(1.0) as usize;
    let ny = ((spec.width_cm - 2.0) / pw_cm).floor().max(1.0) as usize;
    (nx, ny, nx * ny)
}

/// Distributes `total_items` across pallets as evenly as possible.
/// Under 150cm mode (`allow_200cm = false`), max 3 per pallet (4 -> 2+2).
/// Under 200cm mode (`allow_200cm = true`), max 4 per pallet (4 -> 4).
pub fn distribute_items(total_items: usize, allow_200cm: bool) -> Vec<usize> {
    if total_items == 0 {
        return Vec::new();
    }
    if total_items <= 3 {
        return vec![total_items];
    }
    let max_per = if allow_200cm { 4 } else { 3 };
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
) -> Vec<SlotDef> {
    let spec = key.spec();
    let eff_orient = if orientation == PalletOrientation::Crosswise90 && !can_rotate_90(key) {
        PalletOrientation::Lengthwise
    } else {
        orientation
    };
    let (pl_cm, pw_cm) = eff_orient.footprint_cm();
    let (nx, ny, max_pallets) = grid_dims(key, eff_orient);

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
            let z = -w / 2.0 + 0.02 + pw / 2.0 + (c as f64) * pw;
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
    stage_idx: usize,
) -> Vec2Pos {
    let spec = key.spec();
    let l = spec.length_cm / 100.0;
    let w = spec.width_cm / 100.0;
    let (pl_cm, pw_cm) = orientation.footprint_cm();
    let pl = pl_cm / 100.0;
    let pw = pw_cm / 100.0;
    let base_x = l / 2.0 + 2.8;

    if orientation == PalletOrientation::Crosswise90 && can_rotate_90(key) {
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
    live_counts: &[usize],
    target_slot_idx: usize,
) -> Vec<SlotDef> {
    let (nx, ny, _) = grid_dims(key, orientation);
    let slots = get_slots_for_container(key, orientation);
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
        assert_eq!(distribute_items(0, false), Vec::<usize>::new());
        assert_eq!(distribute_items(1, false), vec![1]);
        assert_eq!(distribute_items(3, false), vec![3]);
        assert_eq!(distribute_items(4, false), vec![2, 2]);
        assert_eq!(distribute_items(4, true), vec![4]);
        assert_eq!(distribute_items(6, false), vec![3, 3]);
        assert_eq!(distribute_items(7, false), vec![3, 2, 2]);
        assert_eq!(distribute_items(16, true), vec![4, 4, 4, 4]);
    }

    #[test]
    fn test_right_aligned_zero_gap_slots_20dc() {
        let slots = get_slots_for_container(ContainerKey::Dc20, PalletOrientation::Lengthwise);
        assert_eq!(slots.len(), 4);
        assert_eq!(slots[0].label, "Sağ Arka");
        assert_eq!(slots[1].label, "Sol Arka");
        assert_eq!(slots[2].label, "Sağ Ön");
        assert_eq!(slots[3].label, "Sol Ön");
        // Zero gap between col 0 and col 1: z[1] - z[0] == 0.90m exactly!
        assert!((slots[1].z - slots[0].z - 0.90).abs() < 1e-6);
        // Zero gap between row 0 and row 1: x[2] - x[0] == 2.40m exactly!
        assert!((slots[2].x - slots[0].x - 2.40).abs() < 1e-6);
        // Flushed to right wall (-2.352/2 + 0.02 + 0.45)
        assert!((slots[0].z - (-2.352 / 2.0 + 0.02 + 0.45)).abs() < 1e-6);
    }

    #[test]
    fn test_crosswise_90_rotation_support() {
        assert!(!can_rotate_90(ContainerKey::Dc20));
        assert!(can_rotate_90(ContainerKey::Tenteli));
        assert!(can_rotate_90(ContainerKey::Pw40));

        // 13.6m Tenteli rotated 90°: floor(1358 / 90) = 15 rows x 1 col = 15 pallets
        let (nx, ny, max_p) = grid_dims(ContainerKey::Tenteli, PalletOrientation::Crosswise90);
        assert_eq!((nx, ny, max_p), (15, 1, 15));
    }

    #[test]
    fn test_blocking_slots_order() {
        let blockers = get_blocking_slots(
            ContainerKey::Dc20,
            PalletOrientation::Lengthwise,
            &[3, 3, 2, 2],
            0,
        );
        assert_eq!(blockers.len(), 1);
        assert_eq!(blockers[0].slot_idx, 2);

        let all_full = vec![3; 10];
        let blockers_40 = get_blocking_slots(
            ContainerKey::Dc40,
            PalletOrientation::Lengthwise,
            &all_full,
            0,
        );
        let idxs: Vec<usize> = blockers_40.iter().map(|s| s.slot_idx).collect();
        assert_eq!(idxs, vec![8, 6, 4, 2]);
    }
}
