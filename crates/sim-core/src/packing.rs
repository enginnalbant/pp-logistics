use serde::{Deserialize, Serialize};

use crate::constants::{ContainerKey, Lane, PALLET_L_CM};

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

/// Returns slots ordered Back-to-Front, Right-to-Left (col 0 = Right -Z, col 1 = Left +Z).
pub fn get_slots_for_container(key: ContainerKey) -> Vec<SlotDef> {
    let spec = key.spec();
    let l = spec.length_cm / 100.0;
    let w = spec.width_cm / 100.0;
    let pl = PALLET_L_CM / 100.0;
    let z_right = -w / 2.0 + 0.45 + 0.02;
    let z_left = w / 2.0 - 0.45 - 0.02;

    let mut slots = Vec::with_capacity(spec.max_pallets);
    for r in 0..spec.nx {
        let x = -l / 2.0 + (r as f64) * pl + pl / 2.0;
        let row_name = if r == 0 {
            "Arka".to_string()
        } else if r == spec.nx - 1 {
            "Ön".to_string()
        } else {
            format!("Sıra {}", r + 1)
        };
        slots.push(SlotDef {
            slot_idx: r * 2,
            row: r,
            col: 0,
            lane: Lane::Right,
            x,
            z: z_right,
            label: format!("Sağ {}", row_name),
        });
        slots.push(SlotDef {
            slot_idx: r * 2 + 1,
            row: r,
            col: 1,
            lane: Lane::Left,
            x,
            z: z_left,
            label: format!("Sol {}", row_name),
        });
    }
    slots
}

/// Temporary staging bay position outside rear doors (+X).
pub fn get_staging_slot_pos(key: ContainerKey, stage_idx: usize) -> Vec2Pos {
    let spec = key.spec();
    let l = spec.length_cm / 100.0;
    let w = spec.width_cm / 100.0;
    let base_x = l / 2.0 + 2.8;
    let z_right = -w / 2.0 + 0.47;
    let z_left = w / 2.0 - 0.47;
    let row = stage_idx / 2;
    let col = stage_idx % 2;
    Vec2Pos {
        x: base_x + (row as f64) * 2.6,
        z: if col == 0 { z_right } else { z_left },
    }
}

/// Returns occupied slots in the SAME lane closer to the rear door (`row > target.row`),
/// ordered front-most to deepest so blockers are unloaded without collision.
pub fn get_blocking_slots(
    key: ContainerKey,
    live_counts: &[usize],
    target_slot_idx: usize,
) -> Vec<SlotDef> {
    let spec = key.spec();
    let slots = get_slots_for_container(key);
    let Some(target) = slots.get(target_slot_idx) else {
        return Vec::new();
    };
    let mut blockers = Vec::new();
    for r in ((target.row + 1)..spec.nx).rev() {
        let b_idx = r * 2 + target.col;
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
        assert_eq!(distribute_items(5, true), vec![3, 2]);
        assert_eq!(distribute_items(6, false), vec![3, 3]);
        assert_eq!(distribute_items(7, false), vec![3, 2, 2]);
        assert_eq!(distribute_items(12, false), vec![3, 3, 3, 3]);
        assert_eq!(distribute_items(16, true), vec![4, 4, 4, 4]);
    }

    #[test]
    fn test_slots_20dc_back_to_front_right_to_left() {
        let slots = get_slots_for_container(ContainerKey::Dc20);
        assert_eq!(slots.len(), 4);
        assert_eq!(slots[0].label, "Sağ Arka");
        assert_eq!(slots[0].lane, Lane::Right);
        assert!(slots[0].z < 0.0);
        assert_eq!(slots[1].label, "Sol Arka");
        assert_eq!(slots[1].lane, Lane::Left);
        assert!(slots[1].z > 0.0);
        assert_eq!(slots[2].label, "Sağ Ön");
        assert_eq!(slots[3].label, "Sol Ön");
        assert!(slots[0].x < slots[2].x);
    }

    #[test]
    fn test_blocking_slots_order() {
        let blockers = get_blocking_slots(ContainerKey::Dc20, &[3, 3, 2, 2], 0);
        assert_eq!(blockers.len(), 1);
        assert_eq!(blockers[0].slot_idx, 2);

        let all_full = vec![3; 10];
        let blockers_40 = get_blocking_slots(ContainerKey::Dc40, &all_full, 0);
        let idxs: Vec<usize> = blockers_40.iter().map(|s| s.slot_idx).collect();
        assert_eq!(idxs, vec![8, 6, 4, 2]);
    }
}
