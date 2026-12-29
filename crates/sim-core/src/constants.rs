use serde::{Deserialize, Serialize};

pub const BOX_H_CM: f64 = 50.0;
pub const BOX_L_CM: f64 = 240.0;
pub const BOX_W_CM: f64 = 90.0;
pub const PALLET_H_CM: f64 = 15.0;
pub const PALLET_L_CM: f64 = 240.0;
pub const PALLET_W_CM: f64 = 90.0;

pub const MAX_QTY: usize = 64;
pub const MIN_UNIT_KG: f64 = 20.0;
pub const MAX_UNIT_KG: f64 = 500.0;
pub const MIN_PALLET_TARE_KG: f64 = 5.0;
pub const MAX_PALLET_TARE_KG: f64 = 100.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VehicleCategory {
    Container,
    Truck,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BodyStyle {
    ClosedContainer,
    OpenTopContainer,
    ClosedTruck,
    TenteliTruck,
    OpenFlatbed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccessMode {
    Closed,
    Tenteli,
    Open,
}

impl AccessMode {
    pub fn from_str_mode(s: &str) -> Option<Self> {
        match s {
            "closed" => Some(Self::Closed),
            "tenteli" => Some(Self::Tenteli),
            "open" => Some(Self::Open),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Closed => "closed",
            Self::Tenteli => "tenteli",
            Self::Open => "open",
        }
    }

    pub fn has_side_access(&self) -> bool {
        matches!(self, Self::Tenteli | Self::Open)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PalletOrientation {
    /// 240 cm along vehicle length (X), 90 cm along vehicle width (Z)
    Lengthwise,
    /// 90 cm along vehicle length (X), 240 cm along vehicle width (Z) — requires width >= 240 cm
    #[serde(rename = "crosswise_90")]
    Crosswise90,
}

impl PalletOrientation {
    pub fn from_str_orient(s: &str) -> Option<Self> {
        match s {
            "lengthwise" => Some(Self::Lengthwise),
            "crosswise_90" => Some(Self::Crosswise90),
            _ => None,
        }
    }

    pub fn footprint_cm(&self) -> (f64, f64) {
        self.footprint_cm_for(PALLET_L_CM, PALLET_W_CM)
    }

    pub fn footprint_cm_for(&self, pallet_l_cm: f64, pallet_w_cm: f64) -> (f64, f64) {
        match self {
            Self::Lengthwise => (pallet_l_cm, pallet_w_cm),
            Self::Crosswise90 => (pallet_w_cm, pallet_l_cm),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lane {
    Right,
    Left,
    Center,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ContainerKey {
    #[serde(rename = "20dc")]
    Dc20,
    #[serde(rename = "20hc")]
    Hc20,
    #[serde(rename = "20ot")]
    Ot20,
    #[serde(rename = "40dc")]
    Dc40,
    #[serde(rename = "40hc")]
    Hc40,
    #[serde(rename = "40pw")]
    Pw40,
    #[serde(rename = "45hc")]
    Hc45,
    #[serde(rename = "panelvan")]
    Panelvan,
    #[serde(rename = "kamyon_kapali")]
    KamyonKapali,
    #[serde(rename = "kamyon_acik")]
    KamyonAcik,
    #[serde(rename = "kirkayak_tenteli")]
    KirkayakTenteli,
    #[serde(rename = "tenteli")]
    Tenteli,
    #[serde(rename = "mega_tir")]
    MegaTir,
    #[serde(rename = "frigo_tir")]
    FrigoTir,
    #[serde(rename = "lowbed_acik")]
    LowbedAcik,
}

impl ContainerKey {
    pub fn all() -> &'static [ContainerKey] {
        &[
            Self::Dc20,
            Self::Hc20,
            Self::Ot20,
            Self::Dc40,
            Self::Hc40,
            Self::Pw40,
            Self::Hc45,
            Self::Panelvan,
            Self::KamyonKapali,
            Self::KamyonAcik,
            Self::KirkayakTenteli,
            Self::Tenteli,
            Self::MegaTir,
            Self::FrigoTir,
            Self::LowbedAcik,
        ]
    }

    pub fn from_str_key(s: &str) -> Option<Self> {
        match s {
            "20dc" => Some(Self::Dc20),
            "20hc" => Some(Self::Hc20),
            "20ot" => Some(Self::Ot20),
            "40dc" => Some(Self::Dc40),
            "40hc" => Some(Self::Hc40),
            "40pw" => Some(Self::Pw40),
            "45hc" => Some(Self::Hc45),
            "panelvan" => Some(Self::Panelvan),
            "kamyon_kapali" => Some(Self::KamyonKapali),
            "kamyon_acik" => Some(Self::KamyonAcik),
            "kirkayak_tenteli" => Some(Self::KirkayakTenteli),
            "tenteli" => Some(Self::Tenteli),
            "mega_tir" => Some(Self::MegaTir),
            "frigo_tir" => Some(Self::FrigoTir),
            "lowbed_acik" => Some(Self::LowbedAcik),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Dc20 => "20dc",
            Self::Hc20 => "20hc",
            Self::Ot20 => "20ot",
            Self::Dc40 => "40dc",
            Self::Hc40 => "40hc",
            Self::Pw40 => "40pw",
            Self::Hc45 => "45hc",
            Self::Panelvan => "panelvan",
            Self::KamyonKapali => "kamyon_kapali",
            Self::KamyonAcik => "kamyon_acik",
            Self::KirkayakTenteli => "kirkayak_tenteli",
            Self::Tenteli => "tenteli",
            Self::MegaTir => "mega_tir",
            Self::FrigoTir => "frigo_tir",
            Self::LowbedAcik => "lowbed_acik",
        }
    }

    pub fn is_long(&self) -> bool {
        self.spec().length_cm >= 800.0
    }

    pub fn spec(&self) -> ContainerSpec {
        match self {
            Self::Dc20 => ContainerSpec {
                key: "20dc".to_string(),
                name: "20' Standart Konteyner (DC)".to_string(),
                short: "20' DC".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 589.8,
                width_cm: 235.2,
                height_cm: 239.3,
                door_w_cm: 234.0,
                door_h_cm: 228.0,
                vol_m3: 33.2,
                max_kg: 28200.0,
            },
            Self::Hc20 => ContainerSpec {
                key: "20hc".to_string(),
                name: "20' High Cube Konteyner (HC)".to_string(),
                short: "20' HC".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 589.8,
                width_cm: 235.2,
                height_cm: 269.8,
                door_w_cm: 234.0,
                door_h_cm: 258.0,
                vol_m3: 37.4,
                max_kg: 28000.0,
            },
            Self::Ot20 => ContainerSpec {
                key: "20ot".to_string(),
                name: "20' Open Top (Üstü Açık) Konteyner".to_string(),
                short: "20' Open Top".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::OpenTopContainer,
                default_access: AccessMode::Closed,
                length_cm: 589.8,
                width_cm: 235.2,
                height_cm: 235.0,
                door_w_cm: 234.0,
                door_h_cm: 226.0,
                vol_m3: 32.5,
                max_kg: 28100.0,
            },
            Self::Dc40 => ContainerSpec {
                key: "40dc".to_string(),
                name: "40' Standart Konteyner (DC)".to_string(),
                short: "40' DC".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 1203.2,
                width_cm: 235.2,
                height_cm: 239.3,
                door_w_cm: 234.0,
                door_h_cm: 228.0,
                vol_m3: 67.7,
                max_kg: 26500.0,
            },
            Self::Hc40 => ContainerSpec {
                key: "40hc".to_string(),
                name: "40' High Cube Konteyner (HC)".to_string(),
                short: "40' HC".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 1203.2,
                width_cm: 235.2,
                height_cm: 269.8,
                door_w_cm: 234.0,
                door_h_cm: 258.0,
                vol_m3: 76.4,
                max_kg: 26460.0,
            },
            Self::Pw40 => ContainerSpec {
                key: "40pw".to_string(),
                name: "40' Pallet Wide (HC) Konteyner".to_string(),
                short: "40' PW HC".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 1203.2,
                width_cm: 243.8,
                height_cm: 269.8,
                door_w_cm: 242.0,
                door_h_cm: 258.0,
                vol_m3: 79.1,
                max_kg: 26500.0,
            },
            Self::Hc45 => ContainerSpec {
                key: "45hc".to_string(),
                name: "45' High Cube Pallet Wide".to_string(),
                short: "45' HC PW".to_string(),
                category: VehicleCategory::Container,
                body_style: BodyStyle::ClosedContainer,
                default_access: AccessMode::Closed,
                length_cm: 1355.6,
                width_cm: 243.8,
                height_cm: 269.8,
                door_w_cm: 242.0,
                door_h_cm: 258.0,
                vol_m3: 89.2,
                max_kg: 27600.0,
            },
            Self::Panelvan => ContainerSpec {
                key: "panelvan".to_string(),
                name: "Kamyonet / Panelvan (3.5t Kapalı)".to_string(),
                short: "Panelvan 3.5t".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::ClosedTruck,
                default_access: AccessMode::Closed,
                length_cm: 420.0,
                width_cm: 185.0,
                height_cm: 195.0,
                door_w_cm: 178.0,
                door_h_cm: 188.0,
                vol_m3: 15.1,
                max_kg: 1500.0,
            },
            Self::KamyonKapali => ContainerSpec {
                key: "kamyon_kapali".to_string(),
                name: "6 Teker Kapalı Kasa Kamyon".to_string(),
                short: "Kapalı Kamyon".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::ClosedTruck,
                default_access: AccessMode::Closed,
                length_cm: 620.0,
                width_cm: 242.0,
                height_cm: 240.0,
                door_w_cm: 240.0,
                door_h_cm: 235.0,
                vol_m3: 36.0,
                max_kg: 8000.0,
            },
            Self::KamyonAcik => ContainerSpec {
                key: "kamyon_acik".to_string(),
                name: "10 Teker Açık Kasa Kamyon".to_string(),
                short: "Açık Kamyon".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::OpenFlatbed,
                default_access: AccessMode::Open,
                length_cm: 720.0,
                width_cm: 245.0,
                height_cm: 260.0,
                door_w_cm: 245.0,
                door_h_cm: 260.0,
                vol_m3: 45.8,
                max_kg: 15000.0,
            },
            Self::KirkayakTenteli => ContainerSpec {
                key: "kirkayak_tenteli".to_string(),
                name: "Kırkayak Tenteli Kamyon (8.2m)".to_string(),
                short: "Kırkayak Tenteli".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::TenteliTruck,
                default_access: AccessMode::Tenteli,
                length_cm: 820.0,
                width_cm: 246.0,
                height_cm: 270.0,
                door_w_cm: 244.0,
                door_h_cm: 265.0,
                vol_m3: 54.4,
                max_kg: 20000.0,
            },
            Self::Tenteli => ContainerSpec {
                key: "tenteli".to_string(),
                name: "13.6m Standart Tenteli Tır".to_string(),
                short: "13.6m Tenteli".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::TenteliTruck,
                default_access: AccessMode::Tenteli,
                length_cm: 1360.0,
                width_cm: 248.0,
                height_cm: 270.0,
                door_w_cm: 245.0,
                door_h_cm: 265.0,
                vol_m3: 91.0,
                max_kg: 24000.0,
            },
            Self::MegaTir => ContainerSpec {
                key: "mega_tir".to_string(),
                name: "13.6m Mega Tenteli Tır (3m Yük.)".to_string(),
                short: "13.6m Mega Tır".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::TenteliTruck,
                default_access: AccessMode::Tenteli,
                length_cm: 1360.0,
                width_cm: 248.0,
                height_cm: 300.0,
                door_w_cm: 245.0,
                door_h_cm: 295.0,
                vol_m3: 101.2,
                max_kg: 24000.0,
            },
            Self::FrigoTir => ContainerSpec {
                key: "frigo_tir".to_string(),
                name: "13.6m Frigorifik (Kapalı) Tır".to_string(),
                short: "13.6m Frigo Tır".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::ClosedTruck,
                default_access: AccessMode::Closed,
                length_cm: 1335.0,
                width_cm: 246.0,
                height_cm: 265.0,
                door_w_cm: 244.0,
                door_h_cm: 260.0,
                vol_m3: 87.0,
                max_kg: 22000.0,
            },
            Self::LowbedAcik => ContainerSpec {
                key: "lowbed_acik".to_string(),
                name: "13.6m Açık Kasa / Sal Dorse Tır".to_string(),
                short: "13.6m Sal Dorse".to_string(),
                category: VehicleCategory::Truck,
                body_style: BodyStyle::OpenFlatbed,
                default_access: AccessMode::Open,
                length_cm: 1360.0,
                width_cm: 250.0,
                height_cm: 280.0,
                door_w_cm: 250.0,
                door_h_cm: 280.0,
                vol_m3: 95.2,
                max_kg: 26000.0,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContainerSpec {
    pub key: String,
    pub name: String,
    pub short: String,
    pub category: VehicleCategory,
    pub body_style: BodyStyle,
    pub default_access: AccessMode,
    pub length_cm: f64,
    pub width_cm: f64,
    pub height_cm: f64,
    pub door_w_cm: f64,
    pub door_h_cm: f64,
    pub vol_m3: f64,
    pub max_kg: f64,
}
