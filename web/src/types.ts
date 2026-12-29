export type VehicleCategory = 'container' | 'truck';
export type BodyStyle =
  | 'closed_container'
  | 'open_top_container'
  | 'closed_truck'
  | 'tenteli_truck'
  | 'open_flatbed';

export type ContainerKey =
  | '20dc'
  | '20hc'
  | '20ot'
  | '40dc'
  | '40hc'
  | '40pw'
  | '45hc'
  | 'panelvan'
  | 'kamyon_kapali'
  | 'kamyon_acik'
  | 'kirkayak_tenteli'
  | 'tenteli'
  | 'mega_tir'
  | 'frigo_tir'
  | 'lowbed_acik';

export type AccessMode = 'closed' | 'tenteli' | 'open';
export type PalletOrientation = 'lengthwise' | 'crosswise_90';
export type Lane = 'right' | 'left' | 'center';

export interface ContainerSpec {
  key: ContainerKey;
  name: string;
  short: string;
  category: VehicleCategory;
  body_style: BodyStyle;
  default_access: AccessMode;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  door_w_cm: number;
  door_h_cm: number;
  vol_m3: number;
  max_kg: number;
}

export interface SlotDef {
  slot_idx: number;
  row: number;
  col: number;
  lane: Lane;
  x: number;
  z: number;
  label: string;
}

export interface OccupiedPallet {
  slot_idx: number;
  row: number;
  col: number;
  lane: Lane;
  x: number;
  z: number;
  label: string;
  box_count: number;
  prod_h_cm: number;
  total_h_cm: number;
  pallet_l_cm: number;
  pallet_w_cm: number;
  roof_clearance_cm: number;
  net_kg: number;
  gross_kg: number;
  prod_vol_m3: number;
  gross_vol_m3: number;
}

export interface CogData {
  x: number;
  y: number;
  z: number;
  x_cm: number;
  z_cm: number;
}

export interface ClearanceMetrics {
  front_back_cm: number;
  side_cm: number;
  roof_cm: number;
  can_double_stack: boolean;
  double_stack_note: string;
}

export interface LoadingStepInstruction {
  step_no: number;
  slot_idx: number;
  label: string;
  box_count: number;
  dims_text: string;
  gross_kg: number;
  instruction: string;
}

export interface AdvisoryItem {
  kind: 'overflow' | 'dunnage' | 'ok';
  message: string;
  action_label: string | null;
  action_id: string | null;
}

export interface DimensionWarning {
  code: string;
  severity: 'critical' | 'warning';
  title: string;
  message: string;
  metric_text: string;
  action_label: string | null;
  action_id: string | null;
}

export interface MetricsSnapshot {
  container: ContainerSpec;
  access_mode: AccessMode;
  orientation: PalletOrientation;
  can_rotate_90: boolean;
  nx: number;
  ny: number;
  max_pallets: number;
  box_l_cm: number;
  box_w_cm: number;
  box_h_cm: number;
  product_preset_name: string;
  max_stack: number;
  pallet_l_cm: number;
  pallet_w_cm: number;
  slots: SlotDef[];
  slot_contents: number[];
  overflow_stacks: number[];
  occupied: OccupiedPallet[];
  qty: number;
  inside_boxes: number;
  total_net_kg: number;
  total_tare_kg: number;
  total_gross_kg: number;
  total_prod_vol_m3: number;
  total_gross_vol_m3: number;
  floor_used_m2: number;
  floor_total_m2: number;
  max_h_cm: number;
  max_equip: number;
  rem_cap: number;
  vol_util: number;
  floor_util: number;
  payload_pct: number;
  grade: string;
  stability: string;
  cog: CogData;
  clearance: ClearanceMetrics;
  loading_steps: LoadingStepInstruction[];
  advisories: AdvisoryItem[];
  warnings: DimensionWarning[];
  allow_200cm: boolean;
  forklift_enabled: boolean;
  is_manual_layout: boolean;
  selected_slot_idx: number;
  unit_kg: number;
  pallet_tare_kg: number;
  show_dunnage: boolean;
  doors_open: boolean;
}

export interface PayloadVisual {
  kind: 'pallet' | 'delta_boxes' | 'side_box';
  slot_idx: number;
  box_count: number;
}

export interface ForkliftPose {
  x: number;
  z: number;
  rot_y: number;
  fork_y: number;
  inner_mast_y: number;
  wheel_angle: number;
  beacon_intensity: number;
  visible: boolean;
  active: boolean;
  payload: PayloadVisual | null;
}

export interface LivePalletVisual {
  slot_idx: number;
  box_count: number;
  x: number;
  y: number;
  z: number;
}

export interface StagedPalletVisual {
  id: number;
  slot_idx: number;
  box_count: number;
  x: number;
  z: number;
}

export interface HoloBeamVisual {
  x: number;
  z: number;
  height: number;
  scan_y: number;
  color_hex: number;
}

export type SoundEvent =
  | { type: 'hydraulic'; dur: number; f0: number; f1: number }
  | { type: 'holo_beam'; dur: number; f0: number; f1: number }
  | { type: 'soft_seat' }
  | { type: 'complete' };

export type FxEvent =
  | { type: 'soft_ring'; x: number; y: number; z: number; color_hex: number; max_scale: number }
  | { type: 'micro_sparks'; x: number; y: number; z: number; color_hex: number; count: number };

export interface ToastEvent {
  icon: string;
  message: string;
}

export interface FrameSnapshot {
  forklift: ForkliftPose;
  door_open_frac: number;
  curtain_open_frac: number;
  live_pallets: LivePalletVisual[];
  staged_pallets: StagedPalletVisual[];
  holo_beam: HoloBeamVisual | null;
  status_text: string;
  is_busy: boolean;
  container_key: ContainerKey;
  access_mode: AccessMode;
  orientation: PalletOrientation;
  selected_slot_idx: number;
}

export interface FrameUpdate {
  frame: FrameSnapshot;
  metrics: MetricsSnapshot | null;
  sounds: SoundEvent[];
  fx: FxEvent[];
  toasts: ToastEvent[];
  container_rebuilt: boolean;
}
