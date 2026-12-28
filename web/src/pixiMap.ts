import * as PIXI from 'pixi.js';
import 'pixi.js/unsafe-eval';
import type { MetricsSnapshot } from './types';

interface SlotRect {
  slotIdx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  boxCount: number;
  label: string;
}

export class PixiMap2D {
  private app: PIXI.Application | null = null;
  private hostEl: HTMLElement | null = null;
  private rootContainer = new PIXI.Container();
  private tilesLayer = new PIXI.Container();
  private overlayLayer = new PIXI.Container();
  private cogGroup = new PIXI.Container();
  private cogPulseRing = new PIXI.Graphics();
  private cogCore = new PIXI.Graphics();
  private ghostContainer = new PIXI.Container();

  private backend: 'WebGPU' | 'WebGL' = 'WebGL';
  private slotRects: SlotRect[] = [];
  private currentMetrics: MetricsSnapshot | null = null;
  private isBusy = false;

  private dragFromIdx: number | null = null;
  private dragHoverIdx: number | null = null;
  private dragMoved = false;
  private dragStartPos = { x: 0, y: 0 };
  private pulseTime = 0;

  public onSelectSlot: ((slotIdx: number) => void) | null = null;
  public onSwapSlots: ((fromIdx: number, toIdx: number) => void) | null = null;

  public async init(hostEl: HTMLElement): Promise<'WebGPU' | 'WebGL'> {
    this.hostEl = hostEl;
    const width = Math.max(260, hostEl.clientWidth || 320);
    const height = 164;

    const app = new PIXI.Application();
    try {
      await app.init({
        width,
        height,
        backgroundAlpha: 0,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        preference: 'webgpu',
      });
      this.backend = app.renderer.name?.toLowerCase().includes('webgpu') ? 'WebGPU' : 'WebGL';
    } catch {
      await app.init({
        width,
        height,
        backgroundAlpha: 0,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
        preference: 'webgl',
      });
      this.backend = 'WebGL';
    }

    this.app = app;
    hostEl.innerHTML = '';
    hostEl.appendChild(app.canvas);

    this.rootContainer.addChild(this.tilesLayer, this.overlayLayer, this.cogGroup, this.ghostContainer);
    this.cogGroup.addChild(this.cogPulseRing, this.cogCore);
    app.stage.addChild(this.rootContainer);
    app.stage.eventMode = 'static';
    app.stage.hitArea = new PIXI.Rectangle(0, 0, width, height);

    app.stage.on('pointermove', (e) => this.handlePointerMove(e.global.x, e.global.y));
    app.stage.on('pointerup', () => this.handlePointerUp());
    app.stage.on('pointerupoutside', () => this.handlePointerUp());

    app.ticker.add((ticker) => {
      this.pulseTime += ticker.deltaMS * 0.004;
      if (this.cogGroup.visible) {
        const s = 1 + 0.35 * Math.sin(this.pulseTime);
        this.cogPulseRing.scale.set(s);
        this.cogPulseRing.alpha = 0.55 - 0.25 * Math.sin(this.pulseTime);
      }
    });

    return this.backend;
  }

  public getBackend(): 'WebGPU' | 'WebGL' {
    return this.backend;
  }

  public sync(metrics: MetricsSnapshot, isBusy: boolean): void {
    this.currentMetrics = metrics;
    this.isBusy = isBusy;
    if (!this.app || !this.hostEl) return;

    const nx = metrics.nx;
    const ny = metrics.ny;
    const width = Math.max(260, this.hostEl.clientWidth || 320);
    const pad = 8;
    const innerW = width - pad * 2;
    const tileH = nx <= 2 ? 62 : nx <= 5 ? 38 : 24;
    const gapY = nx <= 5 ? 3 : 2;
    const height = pad * 2 + nx * tileH + (nx - 1) * gapY;

    if (this.app.renderer.width !== width || this.app.renderer.height !== height) {
      this.app.renderer.resize(width, height);
      this.app.stage.hitArea = new PIXI.Rectangle(0, 0, width, height);
    }

    this.tilesLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.overlayLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.slotRects = [];

    // True proportional right-aligned zero-gap layout!
    // Visual LEFT = +Z (left wall, where leftover side clearance sits)
    // Visual RIGHT = -Z (right wall, where pallets are flushed with 0 gap!)
    const totalWcm = metrics.container.width_cm;
    const palletWpx = Math.max(36, (metrics.pallet_w_cm / totalWcm) * innerW);
    const usedWpx = palletWpx * ny;
    const leftGapPx = Math.max(0, innerW - usedWpx);

    // Draw left clearance / dunnage zone if visible
    if (leftGapPx > 6) {
      const gapGfx = new PIXI.Graphics();
      gapGfx.roundRect(pad, pad, leftGapPx - 2, height - pad * 2, 6);
      if (metrics.show_dunnage && metrics.occupied.length > 0) {
        gapGfx.fill({ color: 0xf59e0b, alpha: 0.28 });
        gapGfx.stroke({ width: 1, color: 0xfbbf24, alpha: 0.75 });
      } else {
        gapGfx.fill({ color: 0x0f172a, alpha: 0.4 });
        gapGfx.stroke({ width: 1, color: 0x1e293b, alpha: 0.7 });
      }
      this.overlayLayer.addChild(gapGfx);
    }

    for (let r = 0; r < nx; r++) {
      const y = pad + r * (tileH + gapY);
      // Right-to-left: col 0 is rightmost (flushed to right edge), col 1 is directly left of col 0 (zero gap!)
      for (let c = 0; c < ny; c++) {
        const slotIdx = r * ny + c;
        const slot = metrics.slots[slotIdx];
        if (!slot) continue;
        const cnt = metrics.slot_contents[slotIdx] || 0;
        const isSel = metrics.selected_slot_idx === slotIdx;
        const isDropTarget = this.dragFromIdx !== null && this.dragHoverIdx === slotIdx && this.dragFromIdx !== slotIdx;

        // col 0 is at the right wall; col 1 sits immediately to its left with 0 gap
        const x = pad + leftGapPx + (ny - 1 - c) * palletWpx;
        const w = palletWpx - 1;

        this.slotRects.push({
          slotIdx,
          x,
          y,
          w,
          h: tileH,
          boxCount: cnt,
          label: slot.label,
        });

        const tile = new PIXI.Container();
        tile.position.set(x, y);
        tile.eventMode = 'static';
        tile.cursor = cnt > 0 ? 'grab' : 'pointer';

        const bg = new PIXI.Graphics();
        bg.roundRect(0, 0, w, tileH, nx > 6 ? 5 : 8);

        if (isDropTarget) {
          bg.fill({ color: 0x38bdf8, alpha: 0.36 });
          bg.stroke({ width: 2, color: 0x38bdf8, alpha: 1 });
        } else if (cnt > 0) {
          if (isSel) {
            bg.fill({ color: 0x0ea5e9, alpha: 0.35 });
            bg.stroke({ width: 2, color: 0xfcd34d, alpha: 1 });
          } else if (c === 0) {
            bg.fill({ color: 0x10b981, alpha: 0.24 });
            bg.stroke({ width: 1.2, color: 0x34d399, alpha: 0.7 });
          } else {
            bg.fill({ color: 0x0ea5e9, alpha: 0.24 });
            bg.stroke({ width: 1.2, color: 0x38bdf8, alpha: 0.7 });
          }
        } else {
          bg.fill({ color: 0x0f172a, alpha: 0.65 });
          bg.stroke({ width: 1, color: 0x334155, alpha: 0.5 });
        }
        tile.addChild(bg);

        if (nx <= 6) {
          const topLabel = new PIXI.Text({
            text: `#${slotIdx + 1} ${slot.label}`,
            style: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: nx <= 2 ? 9 : 8,
              fontWeight: '700',
              fill: cnt > 0 ? 0xcbd5e1 : 0x64748b,
            },
          });
          topLabel.anchor.set(0.5, 0.5);
          topLabel.position.set(w / 2, tileH * 0.33);
          tile.addChild(topLabel);

          const mainLabel = new PIXI.Text({
            text: cnt > 0 ? `${cnt} Ekipman` : 'Boş',
            style: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: nx <= 2 ? 11.5 : 10,
              fontWeight: '800',
              fill: cnt > 0 ? 0xffffff : 0x475569,
            },
          });
          mainLabel.anchor.set(0.5, 0.5);
          mainLabel.position.set(w / 2, tileH * 0.68);
          tile.addChild(mainLabel);
        } else {
          const compactLabel = new PIXI.Text({
            text: cnt > 0 ? `#${slotIdx + 1} ${slot.label} • ${cnt}x` : `#${slotIdx + 1} Boş`,
            style: {
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 8.5,
              fontWeight: '700',
              fill: cnt > 0 ? 0xffffff : 0x64748b,
            },
          });
          compactLabel.anchor.set(0.5, 0.5);
          compactLabel.position.set(w / 2, tileH / 2);
          tile.addChild(compactLabel);
        }

        tile.on('pointerdown', (e) => {
          this.dragStartPos = { x: e.global.x, y: e.global.y };
          this.dragMoved = false;
          if (cnt > 0 && !this.isBusy) {
            this.dragFromIdx = slotIdx;
            this.dragHoverIdx = slotIdx;
          } else {
            this.dragFromIdx = null;
            this.onSelectSlot?.(slotIdx);
          }
        });

        this.tilesLayer.addChild(tile);
      }
    }

    // Update CoG Radar Dot
    if (metrics.occupied.length > 0) {
      const pctY = Math.max(0.06, Math.min(0.94, (metrics.cog.x * 100 + metrics.container.length_cm / 2) / metrics.container.length_cm));
      const pctX = Math.max(0.06, Math.min(0.94, 1 - (metrics.cog.z * 100 + metrics.container.width_cm / 2) / metrics.container.width_cm));
      const cx = pad + pctX * innerW;
      const cy = pad + pctY * (height - pad * 2);

      this.cogPulseRing.clear();
      this.cogPulseRing.circle(0, 0, 9);
      this.cogPulseRing.stroke({ width: 1.5, color: 0xf43f5e, alpha: 0.75 });

      this.cogCore.clear();
      this.cogCore.circle(0, 0, 5);
      this.cogCore.fill({ color: 0xf43f5e });
      this.cogCore.stroke({ width: 2, color: 0xffffff });

      this.cogGroup.position.set(cx, cy);
      this.cogGroup.visible = true;
    } else {
      this.cogGroup.visible = false;
    }
  }

  private handlePointerMove(gx: number, gy: number): void {
    if (this.dragFromIdx === null) return;
    const dist = Math.hypot(gx - this.dragStartPos.x, gy - this.dragStartPos.y);
    if (dist > 6) this.dragMoved = true;
    if (!this.dragMoved) return;

    this.ghostContainer.removeChildren().forEach((c) => c.destroy({ children: true }));
    const src = this.slotRects.find((s) => s.slotIdx === this.dragFromIdx);
    if (src) {
      const g = new PIXI.Graphics();
      g.roundRect(-48, -14, 96, 28, 8);
      g.fill({ color: 0x0ea5e9, alpha: 0.88 });
      g.stroke({ width: 1.5, color: 0xffffff, alpha: 0.9 });
      const txt = new PIXI.Text({
        text: `#${src.slotIdx + 1} (${src.boxCount}x)`,
        style: { fontFamily: 'Inter, sans-serif', fontSize: 10, fontWeight: '800', fill: 0xffffff },
      });
      txt.anchor.set(0.5, 0.5);
      const wrap = new PIXI.Container();
      wrap.addChild(g, txt);
      wrap.position.set(gx, gy);
      this.ghostContainer.addChild(wrap);
    }

    let hitIdx: number | null = null;
    for (const r of this.slotRects) {
      if (gx >= r.x && gx <= r.x + r.w && gy >= r.y && gy <= r.y + r.h) {
        hitIdx = r.slotIdx;
        break;
      }
    }
    if (hitIdx !== this.dragHoverIdx) {
      this.dragHoverIdx = hitIdx;
      if (this.currentMetrics) this.sync(this.currentMetrics, this.isBusy);
    }
  }

  private handlePointerUp(): void {
    if (this.dragFromIdx === null) return;
    const fromIdx = this.dragFromIdx;
    const toIdx = this.dragHoverIdx;
    const moved = this.dragMoved;

    this.dragFromIdx = null;
    this.dragHoverIdx = null;
    this.dragMoved = false;
    this.ghostContainer.removeChildren().forEach((c) => c.destroy({ children: true }));

    if (moved && toIdx !== null && toIdx !== fromIdx) {
      this.onSwapSlots?.(fromIdx, toIdx);
    } else if (!moved) {
      this.onSelectSlot?.(fromIdx);
    } else if (this.currentMetrics) {
      this.sync(this.currentMetrics, this.isBusy);
    }
  }

  public destroy(): void {
    this.app?.destroy(true);
    this.app = null;
  }
}
