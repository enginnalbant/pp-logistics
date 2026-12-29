use serde::{Deserialize, Serialize};

use crate::constants::{
    AccessMode, ContainerKey, ContainerSpec, Lane, PALLET_H_CM, PalletOrientation,
};
use crate::packing::{SlotDef, can_rotate_90_cleanly, get_slots_for_container, grid_dims};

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
    pub pallet_l_cm: f64,
    pub pallet_w_cm: f64,
    pub roof_clearance_cm: f64,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClearanceMetrics {
    pub front_back_cm: f64,
    pub side_cm: f64,
    pub roof_cm: f64,
    pub can_double_stack: bool,
    pub double_stack_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadingStepInstruction {
    pub step_no: usize,
    pub slot_idx: usize,
    pub label: String,
    pub box_count: usize,
    pub dims_text: String,
    pub gross_kg: f64,
    pub instruction: String,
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
pub struct DimensionWarning {
    pub code: String,
    pub severity: String, // "critical" | "warning"
    pub title: String,
    pub message: String,
    pub metric_text: String,
    pub action_label: Option<String>,
    pub action_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetricsSnapshot {
    pub container: ContainerSpec,
    pub access_mode: AccessMode,
    pub orientation: PalletOrientation,
    pub can_rotate_90: bool,
    pub nx: usize,
    pub ny: usize,
    pub max_pallets: usize,
    pub box_l_cm: f64,
    pub box_w_cm: f64,
    pub box_h_cm: f64,
    pub product_preset_name: String,
    pub max_stack: usize,
    pub pallet_l_cm: f64,
    pub pallet_w_cm: f64,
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
    pub floor_used_m2: f64,
    pub floor_total_m2: f64,
    pub max_h_cm: f64,
    pub max_equip: usize,
    pub rem_cap: usize,
    pub vol_util: f64,
    pub floor_util: f64,
    pub payload_pct: f64,
    pub grade: String,
    pub stability: String,
    pub cog: CogData,
    pub clearance: ClearanceMetrics,
    pub loading_steps: Vec<LoadingStepInstruction>,
    pub advisories: Vec<AdvisoryItem>,
    pub warnings: Vec<DimensionWarning>,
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
    orientation: PalletOrientation,
    box_l_cm: f64,
    box_w_cm: f64,
    box_h_cm: f64,
    product_preset_name: &str,
    max_stack: usize,
    slot_contents: &[usize],
    overflow_stacks: &[usize],
    qty: usize,
    unit_kg: f64,
    pallet_tare_kg: f64,
    forklift_enabled: bool,
    is_manual_layout: bool,
    selected_slot_idx: i32,
    show_dunnage: bool,
    doors_open: bool,
) -> MetricsSnapshot {
    let cont = key.spec();
    let max_stack = max_stack.clamp(1, 5);
    let allow_200cm = max_stack >= 4;
    let rotatable_cleanly = can_rotate_90_cleanly(key, box_l_cm);
    let (pallet_l_cm, pallet_w_cm) = orientation.footprint_cm_for(box_l_cm, box_w_cm);
    let (nx, ny, max_pallets) = grid_dims(key, orientation, box_l_cm, box_w_cm);
    let slots = get_slots_for_container(key, orientation, box_l_cm, box_w_cm);
    let mut occupied = Vec::new();

    let mut inside_boxes = 0usize;
    let mut total_net_kg = 0.0;
    let mut total_tare_kg = 0.0;
    let mut total_prod_vol = 0.0;
    let mut total_gross_vol = 0.0;
    let mut max_h = 0.0;
    let mut max_used_row = 0usize;
    let mut max_used_col = 0usize;

    for (idx, slot) in slots.iter().enumerate() {
        let box_count = slot_contents.get(idx).copied().unwrap_or(0);
        if box_count > 0 {
            let prod_h = (box_count as f64) * box_h_cm;
            let total_h = PALLET_H_CM + prod_h;
            let net_kg = (box_count as f64) * unit_kg;
            let gross_kg = net_kg + pallet_tare_kg;
            let prod_vol = (box_l_cm * box_w_cm * prod_h) / 1e6;
            let gross_vol = (box_l_cm * box_w_cm * total_h) / 1e6;

            inside_boxes += box_count;
            total_net_kg += net_kg;
            total_tare_kg += pallet_tare_kg;
            total_prod_vol += prod_vol;
            total_gross_vol += gross_vol;
            if total_h > max_h {
                max_h = total_h;
            }
            max_used_row = max_used_row.max(slot.row + 1);
            max_used_col = max_used_col.max(slot.col + 1);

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
                pallet_l_cm,
                pallet_w_cm,
                roof_clearance_cm: cont.height_cm - total_h,
                net_kg,
                gross_kg,
                prod_vol_m3: prod_vol,
                gross_vol_m3: gross_vol,
            });
        }
    }

    let total_gross_kg = total_net_kg + total_tare_kg;
    let max_equip = max_pallets * max_stack;
    let rem_cap = max_equip.saturating_sub(inside_boxes);
    let vol_util = (total_gross_vol / cont.vol_m3) * 100.0;
    let floor_used_m2 = ((occupied.len() as f64) * box_l_cm * box_w_cm) / 10_000.0;
    let floor_total_m2 = (cont.length_cm * cont.width_cm) / 10_000.0;
    let floor_util = (floor_used_m2 / floor_total_m2) * 100.0;
    let payload_pct = (total_gross_kg / cont.max_kg) * 100.0;

    // Clearance Analysis (signed so negative values cleanly report exact overflow!)
    let front_back_cm = cont.length_cm - (max_used_row as f64) * pallet_l_cm;
    let side_cm = cont.width_cm - (max_used_col as f64) * pallet_w_cm;
    let roof_cm = if max_h > 0.0 {
        cont.height_cm - max_h
    } else {
        cont.height_cm
    };
    let can_double_stack = max_h > 0.0 && max_h * 2.0 <= cont.height_cm;
    let double_stack_note = if occupied.is_empty() {
        "Yükleme bekliyor — palet eklendiğinde boşluk analizi hesaplanır.".to_string()
    } else if roof_cm < 0.0 {
        format!(
            "KRİTİK: Yığın yüksekliği ({:.0} cm) tavanı {:.0} cm aşıyor (İç yükseklik {:.0} cm)!",
            max_h,
            roof_cm.abs(),
            cont.height_cm
        )
    } else if !can_double_stack {
        format!(
            "Palet yüksekliği ({:.0} cm) nedeniyle 2. kat istifleme yapılamaz ({:.0} × 2 = {:.0} cm > {:.0} cm).",
            max_h,
            max_h,
            max_h * 2.0,
            cont.height_cm
        )
    } else {
        format!(
            "Tavan yüksekliği ({:.0} cm) uygun; mevcut {:.0} cm yığın üstüne ek istif yapılabilir.",
            cont.height_cm, max_h
        )
    };

    let clearance = ClearanceMetrics {
        front_back_cm,
        side_cm,
        roof_cm,
        can_double_stack,
        double_stack_note,
    };

    // Dimension & Safety Warnings (triggers animated warning pop-ups in UI)
    let mut warnings = Vec::new();
    let theoretical_stack_h = PALLET_H_CM + (max_stack as f64) * box_h_cm;
    let active_h = if max_h > 0.0 { max_h } else { theoretical_stack_h };

    if active_h > cont.height_cm {
        let over_cm = active_h - cont.height_cm;
        let safe_stack = ((cont.height_cm - PALLET_H_CM) / box_h_cm).floor().max(1.0) as usize;
        warnings.push(DimensionWarning {
            code: "height_overflow".to_string(),
            severity: "critical".to_string(),
            title: "Tavan Yüksekliği Aşıldı!".to_string(),
            message: format!(
                "{}'li istif yüksekliği ({:.0} cm), {} iç yüksekliğini ({:.0} cm) {:.0} cm aşıyor.",
                max_stack, active_h, cont.short, cont.height_cm, over_cm
            ),
            metric_text: format!("{:.0} cm / {:.0} cm (+{:.0} cm taşma)", active_h, cont.height_cm, over_cm),
            action_label: if safe_stack < max_stack && safe_stack >= 3 {
                Some(format!("{}'lü İstife Düşür", safe_stack))
            } else {
                Some("230×72×40 cm'e Geç".to_string())
            },
            action_id: if safe_stack < max_stack && safe_stack >= 3 {
                Some(format!("set_stack_{}", safe_stack))
            } else {
                Some("preset_230".to_string())
            },
        });
    } else if max_h > cont.door_h_cm && cont.body_style != crate::constants::BodyStyle::OpenFlatbed {
        let over_door = max_h - cont.door_h_cm;
        warnings.push(DimensionWarning {
            code: "door_height_overflow".to_string(),
            severity: "warning".to_string(),
            title: "Kapı Geçiş Yüksekliği Uyarısı".to_string(),
            message: format!(
                "Palet yüksekliği ({:.0} cm) tavanın altında ancak kapı yüksekliğini ({:.0} cm) {:.0} cm aşıyor.",
                max_h, cont.door_h_cm, over_door
            ),
            metric_text: format!("{:.0} cm > Kapı {:.0} cm", max_h, cont.door_h_cm),
            action_label: Some("40 cm Alternatif Koliye Geç".to_string()),
            action_id: Some("preset_230".to_string()),
        });
    }

    if pallet_w_cm > cont.width_cm {
        let over_w = pallet_w_cm - cont.width_cm;
        warnings.push(DimensionWarning {
            code: "width_overflow".to_string(),
            severity: "critical".to_string(),
            title: "Araç Genişliği Aşıldı (90° Çevirme)".to_string(),
            message: format!(
                "Enine 90° yerleşimde palet genişliği ({:.0} cm), {} iç genişliğini ({:.0} cm) {:.1} cm aşıyor.",
                pallet_w_cm, cont.short, cont.width_cm, over_w
            ),
            metric_text: format!("{:.0} cm > {:.1} cm (+{:.1} cm)", pallet_w_cm, cont.width_cm, over_w),
            action_label: if cont.width_cm >= 230.0 && box_l_cm > 230.0 {
                Some("230×72×40 cm Standartına Geç".to_string())
            } else {
                Some("Boyuna Yerleşime Dön".to_string())
            },
            action_id: if cont.width_cm >= 230.0 && box_l_cm > 230.0 {
                Some("preset_230".to_string())
            } else {
                Some("set_lengthwise".to_string())
            },
        });
    }

    if pallet_l_cm > cont.length_cm {
        let over_l = pallet_l_cm - cont.length_cm;
        warnings.push(DimensionWarning {
            code: "length_overflow".to_string(),
            severity: "critical".to_string(),
            title: "Araç Uzunluğu Aşıldı!".to_string(),
            message: format!(
                "Palet uzunluğu ({:.0} cm), {} iç uzunluğunu ({:.0} cm) {:.0} cm aşıyor.",
                pallet_l_cm, cont.short, cont.length_cm, over_l
            ),
            metric_text: format!("{:.0} cm > {:.0} cm", pallet_l_cm, cont.length_cm),
            action_label: None,
            action_id: None,
        });
    }

    if total_gross_kg > cont.max_kg {
        let over_kg = total_gross_kg - cont.max_kg;
        warnings.push(DimensionWarning {
            code: "weight_overflow".to_string(),
            severity: "critical".to_string(),
            title: "Azami Yük Ağırlığı Aşıldı!".to_string(),
            message: format!(
                "Toplam brüt ağırlık ({:.0} kg), {} azami yük limitini ({:.0} kg) {:.0} kg aşıyor.",
                total_gross_kg, cont.short, cont.max_kg, over_kg
            ),
            metric_text: format!("{:.0} kg / {:.0} kg", total_gross_kg, cont.max_kg),
            action_label: None,
            action_id: None,
        });
    }

    // Step-by-step loading instructions
    let orient_label = match orientation {
        PalletOrientation::Lengthwise => format!("Boyuna ({:.0}×{:.0} cm)", box_l_cm, box_w_cm),
        PalletOrientation::Crosswise90 => format!("Enine 90° ({:.0}×{:.0} cm)", box_w_cm, box_l_cm),
    };
    let access_hint = match access_mode {
        AccessMode::Closed => "Arka kapıdan forkliftle girip sağ duvara yaslayarak yerleştirin.",
        AccessMode::Tenteli => "Tente perdesini açıp yandan veya arkadan sağ duvara sıfır boşlukla yanaştırın.",
        AccessMode::Open => "Açık kasaya yandan/arkadan erişimle sağ bordaya sıfır boşlukla yaslayın.",
    };
    let loading_steps: Vec<LoadingStepInstruction> = occupied
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let align_note = if p.col == 0 {
                "Sağ duvara tam yaslı (0 cm boşluk)"
            } else {
                "Sağdaki palete bitişik (0 cm ara boşluk)"
            };
            LoadingStepInstruction {
                step_no: i + 1,
                slot_idx: p.slot_idx,
                label: p.label.clone(),
                box_count: p.box_count,
                dims_text: format!(
                    "{:.0} × {:.0} × {:.0} cm",
                    p.pallet_l_cm, p.pallet_w_cm, p.total_h_cm
                ),
                gross_kg: p.gross_kg,
                instruction: format!(
                    "Adım {}: #{} {} konumuna {} ekipmanlı paleti {} yönünde yerleştirin — {}. {}",
                    i + 1,
                    p.slot_idx + 1,
                    p.label,
                    p.box_count,
                    orient_label,
                    align_note,
                    if i == 0 { access_hint } else { "Önceki sıraya sıfır boşlukla yaslayın." }
                ),
            }
        })
        .collect();

    // 3D Center of Gravity (CoG)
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
            action_label: if max_stack < 4 {
                Some("4'lü İstifi Aç".to_string())
            } else if max_stack < 5 {
                Some("5'li İstifi Aç".to_string())
            } else if orientation == PalletOrientation::Lengthwise {
                Some("90° Yan Çevir".to_string())
            } else {
                None
            },
            action_id: if max_stack < 4 {
                Some("set_stack_4".to_string())
            } else if max_stack < 5 {
                Some("set_stack_5".to_string())
            } else if orientation == PalletOrientation::Lengthwise {
                Some("enable_crosswise".to_string())
            } else {
                None
            },
        });
    }

    if !show_dunnage && !occupied.is_empty() && side_cm >= 20.0 {
        advisories.push(AdvisoryItem {
            kind: AdvisoryKind::Dunnage,
            message: format!(
                "Sol yan boşluk ({:.0} cm) sabitlemesi için Hava Yastığı önerilir.",
                side_cm
            ),
            action_label: Some("Ekle".to_string()),
            action_id: Some("enable_dunnage".to_string()),
        });
    }

    if advisories.is_empty() {
        advisories.push(AdvisoryItem {
            kind: AdvisoryKind::Ok,
            message: format!(
                "✓ {} için sağa yaslı, sıfır ara boşluklu arkadan öne plan hazır.",
                cont.short
            ),
            action_label: None,
            action_id: None,
        });
    }

    MetricsSnapshot {
        container: cont,
        access_mode,
        orientation,
        can_rotate_90: rotatable_cleanly,
        nx,
        ny,
        max_pallets,
        box_l_cm,
        box_w_cm,
        box_h_cm,
        product_preset_name: product_preset_name.to_string(),
        max_stack,
        pallet_l_cm,
        pallet_w_cm,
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
        floor_used_m2,
        floor_total_m2,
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
        clearance,
        loading_steps,
        advisories,
        warnings,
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
        AccessMode::Open => "Açık Kasa (Yandan/Üstten)",
        AccessMode::Closed => "Kapalı (Arkadan)",
    };
    let orient = match m.orientation {
        PalletOrientation::Lengthwise => format!("Boyuna ({:.0}×{:.0} cm)", m.box_l_cm, m.box_w_cm),
        PalletOrientation::Crosswise90 => format!("Enine 90° ({:.0}×{:.0} cm)", m.box_w_cm, m.box_l_cm),
    };
    let stack = format!(
        "{}'li İstif ({:.0} cm ürün + 15 cm palet)",
        m.max_stack,
        (m.max_stack as f64) * m.box_h_cm
    );
    let layout = m
        .occupied
        .iter()
        .map(|p| {
            format!(
                "#{} {}: {}x ({:.0}×{:.0}×{:.0}cm, {:.0}kg)",
                p.slot_idx + 1,
                p.label,
                p.box_count,
                p.pallet_l_cm,
                p.pallet_w_cm,
                p.total_h_cm,
                p.gross_kg
            )
        })
        .collect::<Vec<_>>()
        .join("\n  ");

    [
        "PORT PILATES — AKILLI YÜKLEME PLANI & TALİMAT".to_string(),
        format!(
            "Araç: {} | Koli: {} ({:.0}×{:.0}×{:.0} cm)",
            m.container.name, m.product_preset_name, m.box_l_cm, m.box_w_cm, m.box_h_cm
        ),
        format!("Erişim: {} | Yön: {} | İstif: {}", access, orient, stack),
        format!(
            "Toplam: {} Ekipman / {} Palet ({}×{})",
            m.inside_boxes,
            m.occupied.len(),
            m.nx,
            m.ny
        ),
        format!(
            "Ağırlık: Brüt {:.0} kg (Net {:.0} + Dara {:.0}) | Hacim: %{:.1} | Taban: %{:.1}",
            m.total_gross_kg, m.total_net_kg, m.total_tare_kg, m.vol_util, m.floor_util
        ),
        format!(
            "Kalan Boşluk: Ön-Arka {:.0} cm | Yan {:.0} cm | Tavan {:.0} cm",
            m.clearance.front_back_cm, m.clearance.side_cm, m.clearance.roof_cm
        ),
        format!("Paletler:\n  {}", layout),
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
            PalletOrientation::Lengthwise,
            240.0,
            90.0,
            50.0,
            "Standart",
            3,
            &[3, 3, 0, 0],
            &[],
            6,
            95.0,
            25.0,
            false,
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
        assert_eq!(m.loading_steps.len(), 2);
        assert!((m.clearance.side_cm - (235.2 - 180.0)).abs() < 0.2);
        assert!(m.warnings.is_empty());
    }

    #[test]
    fn test_height_and_width_warnings() {
        // 5-stack of 50cm boxes on 20'DC -> 265 cm > 239.3 cm => height_overflow warning
        let m = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            PalletOrientation::Crosswise90,
            240.0,
            90.0,
            50.0,
            "Standart",
            5,
            &[5, 0],
            &[],
            5,
            95.0,
            25.0,
            false,
            false,
            -1,
            false,
            true,
        );
        assert!(m.warnings.iter().any(|w| w.code == "height_overflow"));
        assert!(m.warnings.iter().any(|w| w.code == "width_overflow"));
    }

    #[test]
    fn test_compute_metrics_empty_and_overflow() {
        let empty = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            PalletOrientation::Lengthwise,
            240.0,
            90.0,
            50.0,
            "Standart",
            3,
            &[0, 0, 0, 0],
            &[],
            0,
            95.0,
            25.0,
            false,
            false,
            -1,
            false,
            true,
        );
        assert_eq!(empty.stability, "Boş");
        assert_eq!(empty.total_gross_kg, 0.0);

        let over = compute_metrics(
            ContainerKey::Dc20,
            AccessMode::Closed,
            PalletOrientation::Lengthwise,
            240.0,
            90.0,
            50.0,
            "Standart",
            3,
            &[3, 3, 3, 3],
            &[3, 2],
            17,
            95.0,
            25.0,
            false,
            false,
            -1,
            true,
            true,
        );
        assert_eq!(over.advisories[0].kind, AdvisoryKind::Overflow);
    }
}
