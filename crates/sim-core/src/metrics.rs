use serde::{Deserialize, Serialize};

use crate::constants::{
    AccessMode, BOX_H_CM, BOX_L_CM, BOX_W_CM, ContainerKey, ContainerSpec, Lane, PALLET_H_CM,
    PALLET_L_CM, PALLET_W_CM,
};
use crate::packing::{SlotDef, get_slots_for_container};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OccupiedPallet {
    pub slot_idx: usize,
    pub row: usize,
    pub col: usize,
    pub lane: Lane,
    pub x: f64,
    pub z: f64,
    pub label: String,
    pub box_count: usize,
    pub prod_h_cm: f64,
    pub total_h_cm: f64,
    pub net_kg: f64,
    pub gross_kg: f64,
    pub prod_vol_m3: f64,
    pub gross_vol_m3: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CogData {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub x_cm: i64,
    pub z_cm: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdvisoryKind {
    Overflow,
    Dunnage,
    Ok,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdvisoryItem {
    pub kind: AdvisoryKind,
    pub message: String,
    pub action_label: Option<String>,
    pub action_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetricsSnapshot {
    pub container: ContainerSpec,
    pub access_mode: AccessMode,
    pub slots: Vec<SlotDef>,
    pub slot_contents: Vec<usize>,
    pub overflow_stacks: Vec<usize>,
    pub occupied: Vec<OccupiedPallet>,
    pub qty: usize,
    pub inside_boxes: usize,
    pub total_net_kg: f64,
    pub total_tare_kg: f64,
    pub total_gross_kg: f64,
    pub total_prod_vol_m3: f64,
    pub total_gross_vol_m3: f64,
    pub max_h_cm: f64,
    pub max_equip: usize,
    pub rem_cap: usize,
    pub vol_util: f64,
    pub floor_util: f64,
    pub payload_pct: f64,
    pub grade: String,
    pub stability: String,
    pub cog: CogData,
    pub advisories: Vec<AdvisoryItem>,
    pub allow_200cm: bool,
    pub forklift_enabled: bool,
    pub is_manual_layout: bool,
    pub selected_slot_idx: i32,
    pub unit_kg: f64,
    pub pallet_tare_kg: f64,
    pub show_dunnage: bool,
    pub doors_open: bool,
}

#[allow(clippy::too_many_arguments)]
pub fn compute_metrics(
    key: ContainerKey,
    access_mode: AccessMode,
    slot_contents: &[usize],
    overflow_stacks: &[usize],
    qty: usize,
    unit_kg: f64,
    pallet_tare_kg: f64,
    allow_200cm: bool,
    forklift_enabled: bool,
    is_manual_layout: bool,
    selected_slot_idx: i32,
    show_dunnage: bool,
    doors_open: bool,
) -> MetricsSnapshot {
    let cont = key.spec();
    let slots = get_slots_for_container(key);
    let mut occupied = Vec::new();

    let mut inside_boxes = 0usize;
    let mut total_net_kg = 0.0;
    let mut total_tare_kg = 0.0;
    let mut total_prod_vol = 0.0;
    let mut total_gross_vol = 0.0;
    let mut max_h = 0.0;

    for (idx, slot) in slots.iter().enumerate() {
        let box_count = slot_contents.get(idx).copied().unwrap_or(0);
        if box_count > 0 {
            let prod_h = (box_count as f64) * BOX_H_CM;
            let total_h = PALLET_H_CM + prod_h;
            let net_kg = (box_count as f64) * unit_kg;
            let gross_kg = net_kg + pallet_tare_kg;
            let prod_vol = (BOX_L_CM * BOX_W_CM * prod_h) / 1e6;
            let gross_vol = (PALLET_L_CM * PALLET_W_CM * total_h) / 1e6;

            inside_boxes += box_count;
            total_net_kg += net_kg;
            total_tare_kg += pallet_tare_kg;
            total_prod_vol += prod_vol;
            total_gross_vol += gross_vol;
            if total_h > max_h {
                max_h = total_h;
            }

            occupied.push(OccupiedPallet {
                slot_idx: slot.slot_idx,
                row: slot.row,
                col: slot.col,
                lane: slot.lane,
                x: slot.x,
                z: slot.z,
                label: slot.label.clone(),
                box_count,
                prod_h_cm: prod_h,
                total_h_cm: total_h,
                net_kg,
                gross_kg,
                prod_vol_m3: prod_vol,
                gross_vol_m3: gross_vol,
            });
        }
    }

    let total_gross_kg = total_net_kg + total_tare_kg;
    let max_equip = cont.max_pallets * if allow_200cm { 4 } else { 3 };
    let rem_cap = max_equip.saturating_sub(inside_boxes);
    let vol_util = (total_gross_vol / cont.vol_m3) * 100.0;
    let floor_util =
        ((occupied.len() as f64) * PALLET_L_CM * PALLET_W_CM) / (cont.length_cm * cont.width_cm)
            * 100.0;
    let payload_pct = (total_gross_kg / cont.max_kg) * 100.0;

    let (cog_x, cog_y, cog_z) = if total_gross_kg > 0.0 {
        let mut sx = 0.0;
        let mut sy = 0.0;
        let mut sz = 0.0;
        for p in &occupied {
            sx += p.x * p.gross_kg;
            sy += (p.total_h_cm / 200.0) * p.gross_kg;
            sz += p.z * p.gross_kg;
        }
        (
            sx / total_gross_kg,
            sy / total_gross_kg,
            sz / total_gross_kg,
        )
    } else {
        (0.0, 0.6, 0.0)
    };

    let cog_x_cm = (cog_x * 100.0).round() as i64;
    let cog_z_cm = (cog_z * 100.0).round() as i64;

    let stability = if occupied.is_empty() {
        "Boş".to_string()
    } else if cog_z_cm.abs() > 35 {
        if cog_z_cm < 0 {
            "Sağa Ağırlıklı".to_string()
        } else {
            "Sola Ağırlıklı".to_string()
        }
    } else if (cog_x_cm.abs() as f64) > (cont.length_cm * 0.22) {
        if cog_x_cm < 0 {
            "Arkaya Ağırlıklı".to_string()
        } else {
            "Öne Ağırlıklı".to_string()
        }
    } else {
        "İdeal Denge ✓".to_string()
    };

    let grade = if vol_util >= 55.0 {
        "A+"
    } else if vol_util >= 38.0 {
        "A"
    } else if vol_util >= 20.0 {
        "B"
    } else {
        "C"
    }
    .to_string();

    let mut advisories = Vec::new();
    if !overflow_stacks.is_empty() {
        let over_boxes: usize = overflow_stacks.iter().sum();
        advisories.push(AdvisoryItem {
            kind: AdvisoryKind::Overflow,
            message: format!(
                "⚠ {} palet ({} ekipman) {} kapasitesini aşıyor.",
                overflow_stacks.len(),
                over_boxes,
                cont.short
            ),
            action_label: if !allow_200cm {
                Some("200 cm Modunu Aç (+4 Kapasite)".to_string())
            } else {
                None
            },
            action_id: if !allow_200cm {
                Some("enable_200cm".to_string())
            } else {
                None
            },
        });
    }

    if !show_dunnage && !occupied.is_empty() {
        advisories.push(AdvisoryItem {
            kind: AdvisoryKind::Dunnage,
            message: "Orta kanal sabitleme için Hava Yastığı önerilir.".to_string(),
            action_label: Some("Ekle".to_string()),
            action_id: Some("enable_dunnage".to_string()),
        });
    }

    if advisories.is_empty() {
        advisories.push(AdvisoryItem {
            kind: AdvisoryKind::Ok,
            message: format!(
                "✓ Yükleme planı {} için arkadan öne, sağdan sola dengeli durumda.",
                cont.short
            ),
            action_label: None,
            action_id: None,
        });
    }

    MetricsSnapshot {
        container: cont,
        access_mode,
        slots,
        slot_contents: slot_contents.to_vec(),
        overflow_stacks: overflow_stacks.to_vec(),
        occupied,
        qty,
        inside_boxes,
        total_net_kg,
        total_tare_kg,
        total_gross_kg,
        total_prod_vol_m3: total_prod_vol,
        total_gross_vol_m3: total_gross_vol,
        max_h_cm: max_h,
        max_equip,
        rem_cap,
        vol_util,
        floor_util,
        payload_pct,
        grade,
        stability,
        cog: CogData {
            x: cog_x,
            y: cog_y,
            z: cog_z,
            x_cm: cog_x_cm,
            z_cm: cog_z_cm,
        },
        advisories,
        allow_200cm,
        forklift_enabled,
        is_manual_layout,
        selected_slot_idx,
        unit_kg,
        pallet_tare_kg,
        show_dunnage,
        doors_open,
    }
}

pub fn format_loading_plan(m: &MetricsSnapshot) -> String {
    let access = match m.access_mode {
        AccessMode::Tenteli => "Tenteli (Yandan)",
        AccessMode::Closed => "Kapalı Konteyner",
    };
    let stack = if m.allow_200cm {
        "200 cm (4'lü)"
    } else {
        "150 cm (3'lü)"
    };
    let layout = m
        .occupied
        .iter()
        .map(|p| format!("#{} {}: {}x ({:.0}cm)", p.slot_idx + 1, p.label, p.box_count, p.total_h_cm))
        .collect::<Vec<_>>()
        .join(" | ");

    [
        "PORT PILATES — AKILLI YÜKLEME PLANI".to_string(),
        format!("Araç: {} | Erişim: {}", m.container.name, access),
        format!(
            "İstif: {} | Toplam: {} Ekipman / {} Palet",
            stack,
            m.inside_boxes,
            m.occupied.len()
        ),
        format!("Dizilim: {}", layout),
        format!(
            "Ağırlık: Brüt {:.0} kg (Net {:.0} + Dara {:.0}) | Hacim: %{:.1}",
            m.total_gross_kg, m.total_net_kg, m.total_tare_kg, m.vol_util
        ),
    ]
    .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_metrics_default_6_items_20dc() {
        let m = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            &[3, 3, 0, 0],
            &[],
            6,
            95.0,
            25.0,
            false,
            true,
            false,
            -1,
            false,
            true,
        );
        assert_eq!(m.inside_boxes, 6);
        assert_eq!(m.occupied.len(), 2);
        assert_eq!(m.total_net_kg, 570.0);
        assert_eq!(m.total_tare_kg, 50.0);
        assert_eq!(m.total_gross_kg, 620.0);
        assert_eq!(m.rem_cap, 6);
        assert_eq!(m.grade, "B");
        assert_eq!(m.cog.z_cm, 0);
        assert!(m.cog.x_cm < 0);
        assert_eq!(m.stability, "Arkaya Ağırlıklı");
    }

    #[test]
    fn test_compute_metrics_empty_and_overflow() {
        let empty = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            &[0, 0, 0, 0],
            &[],
            0,
            95.0,
            25.0,
            false,
            true,
            false,
            -1,
            false,
            true,
        );
        assert_eq!(empty.stability, "Boş");
        assert_eq!(empty.total_gross_kg, 0.0);
        assert_eq!(empty.cog.x_cm, 0);
        assert_eq!(empty.cog.z_cm, 0);

        let over = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            &[3, 3, 3, 3],
            &[3, 2],
            17,
            95.0,
            25.0,
            false,
            true,
            false,
            -1,
            true,
            true,
        );
        assert_eq!(over.advisories[0].kind, AdvisoryKind::Overflow);
        assert!(over.advisories[0].action_id.as_deref() == Some("enable_200cm"));
    }

    #[test]
    fn test_compute_metrics_side_heavy() {
        let m = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            &[3, 0, 3, 0],
            &[],
            6,
            95.0,
            25.0,
            false,
            true,
            false,
            -1,
            true,
            true,
        );
        assert_eq!(m.stability, "Sağa Ağırlıklı");
    }
}
