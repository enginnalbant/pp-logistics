import { animate as animeAnimate } from 'animejs';
import { animate as motionAnimate, spring, stagger } from 'motion';
import type { MetricsSnapshot } from './types';

const RING_CIRCUMFERENCE = 113.1;

export class TelemetryAnimator {
  private prevVol = 0;
  private prevFloor = 0;
  private prevPayload = 0;
  private prevGrossKg = 0;

  public animateMetrics(m: MetricsSnapshot): void {
    const ringVol = document.getElementById('ringVol');
    const ringFloor = document.getElementById('ringFloor');
    const ringPayload = document.getElementById('ringPayload');
    const ringVolText = document.getElementById('ringVolText');
    const ringFloorText = document.getElementById('ringFloorText');
    const ringPayloadText = document.getElementById('ringPayloadText');
    const grossKgEl = document.getElementById('rtGrossKg');

    const volOffset = RING_CIRCUMFERENCE * (1 - Math.min(1, m.vol_util / 100));
    const floorOffset = RING_CIRCUMFERENCE * (1 - Math.min(1, m.floor_util / 100));
    const payloadOffset = RING_CIRCUMFERENCE * (1 - Math.min(1, m.payload_pct / 100));

    if (ringVol) {
      animeAnimate(ringVol, {
        strokeDashoffset: volOffset,
        duration: 480,
        ease: 'outCubic',
      });
    }
    if (ringFloor) {
      animeAnimate(ringFloor, {
        strokeDashoffset: floorOffset,
        duration: 480,
        ease: 'outCubic',
      });
    }
    if (ringPayload) {
      animeAnimate(ringPayload, {
        strokeDashoffset: payloadOffset,
        duration: 480,
        ease: 'outCubic',
      });
    }

    // Smooth numeric counters via anime.js
    const stateObj = {
      vol: this.prevVol,
      floor: this.prevFloor,
      payload: this.prevPayload,
      gross: this.prevGrossKg,
    };

    animeAnimate(stateObj, {
      vol: m.vol_util,
      floor: m.floor_util,
      payload: m.payload_pct,
      gross: m.total_gross_kg,
      duration: 420,
      ease: 'outQuad',
      onUpdate: () => {
        if (ringVolText) ringVolText.textContent = `${stateObj.vol.toFixed(1)}%`;
        if (ringFloorText) ringFloorText.textContent = `${stateObj.floor.toFixed(1)}%`;
        if (ringPayloadText) ringPayloadText.textContent = `${stateObj.payload.toFixed(1)}%`;
        if (grossKgEl) grossKgEl.textContent = `${Math.round(stateObj.gross).toLocaleString('tr-TR')} kg`;
      },
    });

    this.prevVol = m.vol_util;
    this.prevFloor = m.floor_util;
    this.prevPayload = m.payload_pct;
    this.prevGrossKg = m.total_gross_kg;

    // CoG axis dots
    const xPct = Math.max(6, Math.min(94, 50 + (m.cog.x_cm / (m.container.length_cm / 2)) * 45));
    const zPct = Math.max(6, Math.min(94, 50 - (m.cog.z_cm / (m.container.width_cm / 2)) * 45));
    const cogXDot = document.getElementById('cogXDot');
    const cogZDot = document.getElementById('cogZDot');
    if (cogXDot) {
      animeAnimate(cogXDot, { left: `${xPct}%`, duration: 380, ease: 'outCubic' });
    }
    if (cogZDot) {
      animeAnimate(cogZDot, { left: `${zPct}%`, duration: 380, ease: 'outCubic' });
    }
  }
}

export class UiMotion {
  private toastTimer: number | null = null;

  public animateInitialCards(): void {
    const cards = document.querySelectorAll<HTMLElement>('.liquid-card');
    if (cards.length > 0) {
      motionAnimate(
        cards,
        { opacity: [0, 1], y: [10, 0] },
        { delay: stagger(0.045), duration: 0.38, ease: 'easeOut' },
      );
    }
  }

  public showToast(icon: string, message: string): void {
    const el = document.getElementById('toastBanner');
    const iconEl = document.getElementById('toastIcon');
    const msgEl = document.getElementById('toastMsg');
    if (!el || !iconEl || !msgEl) return;

    iconEl.textContent = icon;
    msgEl.textContent = message;

    motionAnimate(
      el,
      { opacity: [0, 1], x: ['-50%', '-50%'], y: [-24, 0], scale: [0.95, 1] },
      { type: spring, stiffness: 360, damping: 28 },
    );

    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      motionAnimate(
        el,
        { opacity: 0, x: '-50%', y: -20, scale: 0.96 },
        { duration: 0.25, ease: 'easeIn' },
      );
    }, 3600);
  }

  public toggleRightPanel(panel: HTMLElement, open: boolean, onDone: () => void): void {
    motionAnimate(
      panel,
      { width: open ? '375px' : '0px', opacity: open ? 1 : 0 },
      { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
    ).finished.then(onDone).catch(onDone);
  }

  public pulseElement(el: HTMLElement | null): void {
    if (!el) return;
    motionAnimate(el, { scale: [1, 0.95, 1] }, { duration: 0.2, ease: 'easeOut' });
  }
}
