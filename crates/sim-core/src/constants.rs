use serde::{Deserialize, Serialize};

pub const BOX_H_CM: f64 = 50.0;
pub const BOX_L_CM: f64 = 240.0;
pub const BOX_W_CM: f64 = 90.0;
pub const PALLET_H_CM: f64 = 15.0;
pub const PALLET_L_CM: f64 = 240.0;
pub const PALLET_W_CM: f64 = 90.0;

pub const MAX_QTY: usize = 40;
pub const MIN_UNIT_KG: f64 = 20.0;
pub const MAX_UNIT_KG: f64 = 500.0;
pub const MIN_PALLET_TARE_KG: f64 = 5.0;
pub const MAX_PALLET_TARE_KG: f64 = 100.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ContainerKey {
    #[serde(rename = "20dc")]
    Dc20,
    #[serde(rename = "20hc")]
    Hc20,
    #[serde(rename = "40dc")]
    Dc40,
    #[serde(rename = "40hc")]
    Hc40,
    #[serde(rename = "tenteli")]
    Tenteli,
}

impl ContainerKey {
    pub fn from_str_key(s: &str) -> Option<Self> {
        match s {
            "20dc" => Some(Self::Dc20),
            "20hc" => Some(Self::Hc20),
            "40dc" => Some(Self::Dc40),
            "40hc" => Some(Self::Hc40),
            "tenteli" => Some(Self::Tenteli),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Dc20 => "20dc",
            Self::Hc20 => "20hc",
            Self::Dc40 => "40dc",
            Self::Hc40 => "40hc",
            Self::Tenteli => "tenteli",
        }
    }

    pub fn is_long(&self) -> bool {
        !matches!(self, Self::Dc20 | Self::Hc20)
    }

    pub fn spec(&self) -> ContainerSpec {
        match self {
            Self::Dc20 => ContainerSpec {
                key: "20dc".to_string(),
                name: "20' Standart (DC)".to_string(),
                short: "20' DC".to_string(),
                length_cm: 589.8,
                width_cm: 235.2,
                height_cm: 239.3,
                door_w_cm: 234.0,
                door_h_cm: 228.0,
                vol_m3: 33.2,
                max_kg: 28200.0,
                nx: 2,
                max_pallets: 4,
            },
            Self::Hc20 => ContainerSpec {
                key: "20hc".to_string(),
                name: "20' High Cube (HC)".to_string(),
                short: "20' HC".to_string(),
                length_cm: 589.8,
                width_cm: 235.2,
                height_cm: 269.8,
                door_w_cm: 234.0,
                door_h_cm: 258.0,
                vol_m3: 37.4,
                max_kg: 28000.0,
                nx: 2,
                max_pallets: 4,
            },
            Self::Dc40 => ContainerSpec {
                key: "40dc".to_string(),
                name: "40' Standart (DC)".to_string(),
                short: "40' DC".to_string(),
                length_cm: 1203.2,
                width_cm: 235.2,
                height_cm: 239.3,
                door_w_cm: 234.0,
                door_h_cm: 228.0,
                vol_m3: 67.7,
                max_kg: 26500.0,
                nx: 5,
                max_pallets: 10,
            },
            Self::Hc40 => ContainerSpec {
                key: "40hc".to_string(),
                name: "40' High Cube (HC)".to_string(),
                short: "40' HC".to_string(),
                length_cm: 1203.2,
                width_cm: 235.2,
                height_cm: 269.8,
                door_w_cm: 234.0,
                door_h_cm: 258.0,
                vol_m3: 76.4,
                max_kg: 26460.0,
                nx: 5,
                max_pallets: 10,
            },
            Self::Tenteli => ContainerSpec {
                key: "tenteli".to_string(),
                name: "Tenteli Tır (13.6m Dorse)".to_string(),
                short: "13.6m Tenteli".to_string(),
                length_cm: 1360.0,
                width_cm: 248.0,
                height_cm: 270.0,
                door_w_cm: 245.0,
                door_h_cm: 265.0,
                vol_m3: 91.0,
                max_kg: 24000.0,
                nx: 5,
                max_pallets: 10,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContainerSpec {
    pub key: String,
    pub name: String,
    pub short: String,
    pub length_cm: f64,
    pub width_cm: f64,
    pub height_cm: f64,
    pub door_w_cm: f64,
    pub door_h_cm: f64,
    pub vol_m3: f64,
    pub max_kg: f64,
    pub nx: usize,
    pub max_pallets: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccessMode {
    Closed,
    Tenteli,
}

impl AccessMode {
    pub fn from_str_mode(s: &str) -> Option<Self> {
        match s {
            "closed" => Some(Self::Closed),
            "tenteli" => Some(Self::Tenteli),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Closed => "closed",
            Self::Tenteli => "tenteli",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lane {
    Right,
    Left,
}
