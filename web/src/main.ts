import './styles.css';
import { createWasmEngine } from './wasmBridge';
import { ThreeSceneManager } from './threeScene';
import { PixiMap2D } from './pixiMap';
import { AudioFX } from './audio';
import { SimUI } from './ui';
import type { FrameUpdate, MetricsSnapshot } from './types';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('threeCanvas') as HTMLCanvasElement;
  const containerEl = document.getElementById('canvasContainer') as HTMLElement;
  const hudLayer = document.getElementById('hudLayer') as HTMLElement;
  const pixiHost = document.getElementById('pixiMapHost') as HTMLElement;

  const [engine, threeScene, pixiMap] = await Promise.all([
    createWasmEngine(),
    (async () => {
      const s = new ThreeSceneManager();
      await s.init(canvas, containerEl, hudLayer);
      return s;
    })(),
    (async () => {
      const m = new PixiMap2D();
      await m.init(pixiHost);
      return m;
    })(),
  ]);

  const audio = new AudioFX();
  const ui = new SimUI(engine, threeScene, pixiMap, audio);
  ui.bindEvents();
  ui.setGpuBadge(engine.runtimeMode, threeScene.getBackend(), pixiMap.getBackend());
  ui.motion.animateInitialCards();

  // Initial container build & metrics sync
  const initialMetrics = engine.get_metrics() as MetricsSnapshot;
  threeScene.rebuildContainer(
    initialMetrics.container,
    initialMetrics.access_mode,
    initialMetrics.orientation,
    ui.isXray(),
    initialMetrics.slots,
    initialMetrics.doors_open ? 1 : 0,
    initialMetrics.access_mode === 'tenteli' && initialMetrics.doors_open ? 1 : 0,
  );
  ui.updateMetrics(initialMetrics);

  let lastTime = performance.now();
  const startTime = lastTime;
  let fpsFrames = 0;
  let fpsLastCheck = lastTime;
  const gpuBadgePrefix = `${engine.runtimeMode} • 3D:${threeScene.getBackend()} • 2D:${pixiMap.getBackend()}`;
  const gpuBadgeEl = document.getElementById('gpuBackendBadge');

  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    const elapsedSec = (now - startTime) / 1000;

    fpsFrames++;
    if (now - fpsLastCheck >= 500) {
      const fps = Math.round((fpsFrames * 1000) / (now - fpsLastCheck));
      if (gpuBadgeEl) {
        gpuBadgeEl.textContent = `${gpuBadgePrefix} • ${fps} FPS`;
      }
      fpsFrames = 0;
      fpsLastCheck = now;
    }

    const update = engine.tick(rawDt, elapsedSec) as FrameUpdate;

    if (update.container_rebuilt) {
      const m = update.metrics ?? (engine.get_metrics() as MetricsSnapshot);
      threeScene.rebuildContainer(
        m.container,
        m.access_mode,
        m.orientation,
        ui.isXray(),
        m.slots,
        update.frame.door_open_frac,
        update.frame.curtain_open_frac,
      );
    }

    ui.updateFrameStatus(update.frame);
    if (update.metrics) {
      ui.updateMetrics(update.metrics);
    }

    threeScene.applyFrame(update.frame, update.fx, rawDt);

    if (update.sounds.length > 0) {
      audio.playEvents(update.sounds);
    }
    for (const toast of update.toasts) {
      ui.motion.showToast(toast.icon, toast.message);
    }
  };

  requestAnimationFrame(loop);
}

bootstrap().catch((err) => {
  console.error('PORT PILATES WASM initialization failed:', err);
  const statusText = document.getElementById('statusText');
  if (statusText) {
    statusText.textContent = `Başlatma Hatası: ${err instanceof Error ? err.message : String(err)}`;
  }
});
