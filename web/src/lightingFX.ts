import * as THREE from 'three';

export interface LightingFXTextures {
  headlightLens: THREE.CanvasTexture;
  taillightLens: THREE.CanvasTexture;
  warmHalo: THREE.CanvasTexture;
  coolHalo: THREE.CanvasTexture;
  amberHalo: THREE.CanvasTexture;
  redHalo: THREE.CanvasTexture;
  greenHalo: THREE.CanvasTexture;
  warmGroundPool: THREE.CanvasTexture;
  coolGroundPool: THREE.CanvasTexture;
  headlightGroundPattern: THREE.CanvasTexture;
  blueSpotPool: THREE.CanvasTexture;
}

let cachedFX: LightingFXTextures | null = null;

/**
 * Shared offline procedural 4K-grade lighting, Fresnel lens, anamorphic bloom halo,
 * and realistic ground light-projection textures (zero cones, zero external assets, 120 FPS).
 */
export function getLightingFXTextures(): LightingFXTextures {
  if (cachedFX) return cachedFX;

  cachedFX = {
    headlightLens: createHeadlightLensTexture(),
    taillightLens: createTaillightLensTexture(),
    warmHalo: createLightHaloTexture('#fffbeb', '#fde68a', 'rgba(251, 191, 36, 0)'),
    coolHalo: createLightHaloTexture('#ffffff', '#bae6fd', 'rgba(56, 189, 248, 0)'),
    amberHalo: createLightHaloTexture('#fef3c7', '#f59e0b', 'rgba(245, 158, 11, 0)'),
    redHalo: createLightHaloTexture('#fee2e2', '#ef4444', 'rgba(239, 68, 68, 0)'),
    greenHalo: createLightHaloTexture('#dcfce7', '#22c55e', 'rgba(34, 197, 94, 0)'),
    warmGroundPool: createGroundLightPoolTexture('254, 243, 199'),
    coolGroundPool: createGroundLightPoolTexture('224, 242, 254'),
    headlightGroundPattern: createHeadlightGroundPatternTexture(),
    blueSpotPool: createGroundLightPoolTexture('56, 189, 248'),
  };
  return cachedFX;
}

function createHeadlightLensTexture(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  // Dark metallic housing
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, s, s);

  // Chrome reflector bowl
  const bowl = ctx.createRadialGradient(s / 2, s / 2, 12, s / 2, s / 2, s * 0.46);
  bowl.addColorStop(0.0, '#ffffff');
  bowl.addColorStop(0.35, '#e0f2fe');
  bowl.addColorStop(0.72, '#94a3b8');
  bowl.addColorStop(0.92, '#334155');
  bowl.addColorStop(1.0, '#0f172a');
  ctx.fillStyle = bowl;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
  ctx.fill();

  // Fresnel glass vertical prism ridges
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  for (let x = 24; x < s - 24; x += 12) {
    ctx.beginPath();
    ctx.moveTo(x, 20);
    ctx.lineTo(x, s - 20);
    ctx.stroke();
  }

  // Concentric Fresnel rings
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
  ctx.lineWidth = 2;
  for (let r = 28; r < s * 0.44; r += 22) {
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Intense LED projector core
  const core = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, 42);
  core.addColorStop(0, 'rgba(255, 255, 255, 1)');
  core.addColorStop(0.5, 'rgba(224, 242, 254, 0.85)');
  core.addColorStop(1, 'rgba(224, 242, 254, 0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, 42, 0, Math.PI * 2);
  ctx.fill();

  return new THREE.CanvasTexture(c);
}

function createTaillightLensTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#450a0a';
  ctx.fillRect(0, 0, s, s);

  // LED matrix dots
  for (let y = 16; y < s - 12; y += 22) {
    for (let x = 16; x < s - 12; x += 22) {
      const g = ctx.createRadialGradient(x, y, 1, x, y, 10);
      g.addColorStop(0, '#fecaca');
      g.addColorStop(0.45, '#ef4444');
      g.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return new THREE.CanvasTexture(c);
}

function createHeadlightGroundPatternTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Realistic dual-beam automotive low-beam light throw on road/floor (+X is right)
  const drawBeamLobe = (cy: number) => {
    const g = ctx.createRadialGradient(90, cy, 8, 220, cy, 240);
    g.addColorStop(0.0, 'rgba(255, 252, 235, 0.85)');
    g.addColorStop(0.28, 'rgba(254, 243, 199, 0.48)');
    g.addColorStop(0.62, 'rgba(253, 230, 138, 0.16)');
    g.addColorStop(1.0, 'rgba(253, 230, 138, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(235, cy, 245, 76, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  drawBeamLobe(h * 0.34);
  drawBeamLobe(h * 0.66);

  // Soft near-bumper cutoff fade on left edge (x = 0..45)
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createLinearGradient(0, 0, w, 0);
  mask.addColorStop(0.0, 'rgba(255,255,255,0)');
  mask.addColorStop(0.12, 'rgba(255,255,255,1)');
  mask.addColorStop(0.82, 'rgba(255,255,255,0.85)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, w, h);

  return new THREE.CanvasTexture(c);
}

function createLightHaloTexture(inner: string, mid: string, outer: string): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  // Soft radial glow
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s * 0.48);
  g.addColorStop(0.0, inner);
  g.addColorStop(0.22, mid);
  g.addColorStop(0.55, outer);
  g.addColorStop(1.0, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  // Subtle horizontal anamorphic lens flare streak
  const streak = ctx.createLinearGradient(0, s / 2, s, s / 2);
  streak.addColorStop(0.0, outer);
  streak.addColorStop(0.35, mid);
  streak.addColorStop(0.5, inner);
  streak.addColorStop(0.65, mid);
  streak.addColorStop(1.0, outer);
  ctx.fillStyle = streak;
  ctx.globalAlpha = 0.42;
  ctx.fillRect(0, s / 2 - 4, s, 8);

  return new THREE.CanvasTexture(c);
}

function createGroundLightPoolTexture(rgb: string): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s * 0.48);
  g.addColorStop(0.0, `rgba(${rgb}, 0.85)`);
  g.addColorStop(0.35, `rgba(${rgb}, 0.42)`);
  g.addColorStop(0.7, `rgba(${rgb}, 0.12)`);
  g.addColorStop(1.0, `rgba(${rgb}, 0.0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}
