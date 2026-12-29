import type { WasmSimEngine } from './wasmBridge';
import type { ContainerSpec, FrameSnapshot, MetricsSnapshot } from './types';
import type { ThreeSceneManager } from './threeScene';
import type { PixiMap2D } from './pixiMap';
import type { AudioFX } from './audio';
import { TelemetryAnimator, UiMotion } from './animations';
import {
  downloadDataUrl,
  downloadFile,
  generateInteractiveReportHtml,
  generateReportPosterPngDataUrl,
} from './reportGenerator';

export class SimUI {
  private telemetryAnim = new TelemetryAnimator();
  public motion = new UiMotion();

  private xray = true;
  private showCoG = true;
  private showDims = true;
  private dragModeEnabled = true;
  private rightPanelOpen = true;
  private vehicleFilter: 'all' | 'container' | 'truck' = 'all';
  private catalog: ContainerSpec[] = [];
  private lastMetrics: MetricsSnapshot | null = null;
  private lastFrame: FrameSnapshot | null = null;
  private lastReportHtml = '';

  constructor(
    private engine: WasmSimEngine,
    private threeScene: ThreeSceneManager,
    private pixiMap: PixiMap2D,
    private audio: AudioFX,
  ) {}

  public isXray(): boolean {
    return this.xray;
  }

  public setGpuBadge(runtimeMode: string, threeBackend: string, pixiBackend: string): void {
    const el = document.getElementById('gpuBackendBadge');
    if (el) {
      el.textContent = `${runtimeMode} • 3D:${threeBackend} • 2D:${pixiBackend}`;
    }
  }

  private renderVehicleCatalog(): void {
    const container = document.getElementById('containerBtns');
    if (!container) return;
    container.innerHTML = '';

    const activeKey = this.lastMetrics?.container.key ?? '20dc';
    const filtered = this.catalog.filter(
      (v) => this.vehicleFilter === 'all' || v.category === this.vehicleFilter,
    );

    for (const v of filtered) {
      const btn = document.createElement('button');
      btn.dataset.cont = v.key;
      btn.className = `cont-btn${v.key === activeKey ? ' active' : ''}`;
      const icon = v.category === 'container' ? '📦' : v.body_style === 'open_flatbed' ? '🚚' : '🚛';
      btn.innerHTML = `
        <div class="btn-strong">${icon} ${v.short}</div>
        <div class="btn-sub">${Math.round(v.length_cm)}×${Math.round(v.width_cm)}×${Math.round(v.height_cm)} • ${v.vol_m3}m³</div>
      `;
      btn.title = `${v.name} (Maks ${(v.max_kg / 1000).toFixed(1)}t)`;
      btn.addEventListener('click', () => {
        this.motion.pulseElement(btn);
        this.engine.select_container(v.key);
        const isLong = v.length_cm >= 800;
        this.threeScene.setCameraPreset('iso', isLong);
        this.updateCameraButtonStyles('iso');
      });
      container.appendChild(btn);
    }
  }

  private buildCurrentReport(): { html: string; filename: string; snapshotUrl: string } {
    const m = this.lastMetrics ?? this.engine.get_metrics();
    const snapshotUrl = this.threeScene.captureSnapshotDataUrl();
    const html = generateInteractiveReportHtml(m, snapshotUrl);
    const slug = m.container.key.replace(/[^a-z0-9_-]/gi, '_');
    return {
      html,
      filename: `port-pilates-rapor-${slug}-${m.inside_boxes}adet.html`,
      snapshotUrl,
    };
  }

  public bindEvents(): void {
    this.catalog = this.engine.get_catalog();
    this.renderVehicleCatalog();

    const leftSb = document.getElementById('leftSidebar')!;
    const rightPn = document.getElementById('rightPanel')!;

    document.getElementById('mobileLeftBtn')?.addEventListener('click', () => leftSb.classList.add('drawer-open'));
    document.getElementById('closeLeftBtn')?.addEventListener('click', () => leftSb.classList.remove('drawer-open'));
    document.getElementById('mobileRightBtn')?.addEventListener('click', () => rightPn.classList.add('drawer-open'));
    document.getElementById('closeRightBtn')?.addEventListener('click', () => rightPn.classList.remove('drawer-open'));

    document.getElementById('desktopRightToggle')?.addEventListener('click', () => {
      this.rightPanelOpen = !this.rightPanelOpen;
      const icon = document.getElementById('rightToggleIcon');
      if (icon) icon.textContent = this.rightPanelOpen ? '⇥' : '⇤';
      this.motion.toggleRightPanel(rightPn, this.rightPanelOpen, () => this.threeScene.resize());
    });

    // Vehicle category filter tabs
    document.querySelectorAll<HTMLButtonElement>('.cat-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.vehicleFilter = (tab.dataset.cat as 'all' | 'container' | 'truck') || 'all';
        document.querySelectorAll<HTMLButtonElement>('.cat-tab').forEach((t) => {
          t.classList.toggle('active', t === tab);
        });
        this.renderVehicleCatalog();
      });
    });

    // Access modes
    document.getElementById('accessClosedBtn')?.addEventListener('click', () => this.engine.set_access_mode('closed'));
    document.getElementById('accessTenteliBtn')?.addEventListener('click', () => this.engine.set_access_mode('tenteli'));
    document.getElementById('accessOpenBtn')?.addEventListener('click', () => this.engine.set_access_mode('open'));

    // 90° Pallet orientation
    document.getElementById('orientLengthBtn')?.addEventListener('click', () => this.engine.set_orientation('lengthwise'));
    document.getElementById('orientCrossBtn')?.addEventListener('click', () => this.engine.set_orientation('crosswise_90'));

    // Quantity controls (incremental uses exact delta forklift!)
    document.getElementById('btnPlus')?.addEventListener('click', () => {
      const qty = this.lastMetrics?.qty ?? 6;
      if (qty < 64) this.engine.apply_quantity_change(qty + 1, true);
    });
    document.getElementById('btnMinus')?.addEventListener('click', () => {
      const qty = this.lastMetrics?.qty ?? 6;
      if (qty > 0) this.engine.apply_quantity_change(qty - 1, true);
    });

    const qtyInput = document.getElementById('qtyInput') as HTMLInputElement;
    qtyInput.addEventListener('change', () => this.engine.apply_quantity_change(Number(qtyInput.value) || 0, false));
    qtyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.engine.apply_quantity_change(Number(qtyInput.value) || 0, false);
    });

    document.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.motion.pulseElement(btn);
        this.engine.apply_quantity_change(Number(btn.dataset.qty) || 0, false);
      });
    });

    document.getElementById('btnAutoOptimize')?.addEventListener('click', (e) => {
      this.motion.pulseElement(e.currentTarget as HTMLElement);
      this.engine.apply_quantity_change(Number(qtyInput.value) || 0, false);
    });

    document.getElementById('btnFillMax')?.addEventListener('click', (e) => {
      this.motion.pulseElement(e.currentTarget as HTMLElement);
      const maxEquip = this.lastMetrics?.max_equip ?? 12;
      this.engine.apply_quantity_change(maxEquip, false);
    });

    document.getElementById('btnClear')?.addEventListener('click', () => {
      this.engine.apply_quantity_change(0, false);
    });

    document.getElementById('btnDemoBlocker')?.addEventListener('click', (e) => {
      this.motion.pulseElement(e.currentTarget as HTMLElement);
      this.engine.run_blocker_demo();
    });

    const resetManual = () => {
      const qty = this.lastMetrics?.qty ?? 6;
      this.engine.apply_quantity_change(qty, false);
    };
    document.getElementById('btnResetManualTop')?.addEventListener('click', resetManual);
    document.getElementById('btnResetManualSide')?.addEventListener('click', resetManual);

    document.getElementById('toggle200cmBtn')?.addEventListener('click', () => {
      this.engine.set_200cm_mode(!(this.lastMetrics?.allow_200cm ?? false));
    });

    const toggleForklift = () => {
      this.engine.set_forklift_mode(!(this.lastMetrics?.forklift_enabled ?? true));
    };
    document.getElementById('toggleForkliftBtn')?.addEventListener('click', toggleForklift);
    document.getElementById('quickEnginePill')?.addEventListener('click', toggleForklift);

    document.getElementById('quickDragPill')?.addEventListener('click', () => {
      this.dragModeEnabled = !this.dragModeEnabled;
      this.threeScene.setDragMode(this.dragModeEnabled);
      const pill = document.getElementById('quickDragPill')!;
      pill.innerHTML = this.dragModeEnabled
        ? '<span>✋ Manuel Taşıma: AÇIK</span>'
        : '<span>✋ Manuel Taşıma: KAPALI</span>';
      pill.className = this.dragModeEnabled
        ? 'liquid-glass quick-pill pill-emerald'
        : 'liquid-glass quick-pill pill-muted';
    });

    document.getElementById('quickAudioPill')?.addEventListener('click', () => {
      const next = !this.audio.isEnabled();
      this.audio.setEnabled(next);
      const el = document.getElementById('quickAudioPill');
      if (el) el.textContent = next ? '🔊' : '🔇';
    });

    document.getElementById('unitWeightInput')?.addEventListener('input', (e) => {
      this.engine.set_unit_kg(Number((e.target as HTMLInputElement).value) || 95);
    });

    document.getElementById('palletWeightInput')?.addEventListener('input', (e) => {
      this.engine.set_pallet_tare_kg(Number((e.target as HTMLInputElement).value) || 25);
    });

    document.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.set_speed_mult(Number(btn.dataset.speed) || 1.0);
        document.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    document.getElementById('toggleDoors')?.addEventListener('change', (e) => {
      this.engine.set_doors_open((e.target as HTMLInputElement).checked);
    });
    document.getElementById('toggleXray')?.addEventListener('change', (e) => {
      this.xray = (e.target as HTMLInputElement).checked;
      if (this.lastMetrics && this.lastFrame) {
        this.threeScene.rebuildContainer(
          this.lastMetrics.container,
          this.lastMetrics.access_mode,
          this.lastMetrics.orientation,
          this.xray,
          this.lastMetrics.slots,
          this.lastFrame.door_open_frac,
          this.lastFrame.curtain_open_frac,
        );
      }
    });
    document.getElementById('toggleDunnage')?.addEventListener('change', (e) => {
      this.engine.set_show_dunnage((e.target as HTMLInputElement).checked);
    });
    document.getElementById('toggleCoG')?.addEventListener('change', (e) => {
      this.showCoG = (e.target as HTMLInputElement).checked;
      if (this.lastMetrics) {
        this.threeScene.syncStaticOverlays(this.lastMetrics, this.lastMetrics.show_dunnage, this.showCoG, this.showDims);
      }
    });
    document.getElementById('toggleDims')?.addEventListener('change', (e) => {
      this.showDims = (e.target as HTMLInputElement).checked;
      if (this.lastMetrics) {
        this.threeScene.syncStaticOverlays(this.lastMetrics, this.lastMetrics.show_dunnage, this.showCoG, this.showDims);
      }
    });
    document.getElementById('toggleLightTheme')?.addEventListener('change', (e) => {
      this.threeScene.setLightTheme((e.target as HTMLInputElement).checked);
    });

    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.cam || 'iso';
        const isLong = (this.lastMetrics?.container.length_cm ?? 590) >= 800;
        this.threeScene.setCameraPreset(preset, isLong);
        this.updateCameraButtonStyles(preset);
      });
    });

    // Interactive Report Preview & Downloads
    const reportModal = document.getElementById('reportModal')!;
    const reportFrame = document.getElementById('reportPreviewFrame') as HTMLIFrameElement;

    const openReportModal = () => {
      const built = this.buildCurrentReport();
      this.lastReportHtml = built.html;
      reportFrame.srcdoc = built.html;
      reportModal.classList.remove('hidden');
    };

    document.getElementById('btnPreviewReport')?.addEventListener('click', openReportModal);
    document.getElementById('quickReportBtn')?.addEventListener('click', openReportModal);
    document.getElementById('modalCloseBtn')?.addEventListener('click', () => reportModal.classList.add('hidden'));

    document.getElementById('btnDownloadReportHtml')?.addEventListener('click', () => {
      const built = this.buildCurrentReport();
      downloadFile(built.filename, built.html, 'text/html;charset=utf-8');
      this.motion.showToast('⬇️', `İnteraktif rapor indirildi: ${built.filename}`);
    });

    document.getElementById('modalDownloadHtmlBtn')?.addEventListener('click', () => {
      const m = this.lastMetrics ?? this.engine.get_metrics();
      const html = this.lastReportHtml || this.buildCurrentReport().html;
      const fname = `port-pilates-rapor-${m.container.key}-${m.inside_boxes}adet.html`;
      downloadFile(fname, html, 'text/html;charset=utf-8');
      this.motion.showToast('⬇️', `İnteraktif rapor indirildi: ${fname}`);
    });

    const downloadPosterPng = async () => {
      const m = this.lastMetrics ?? this.engine.get_metrics();
      const snap = this.threeScene.captureSnapshotDataUrl();
      const posterUrl = await generateReportPosterPngDataUrl(m, snap);
      const fname = `port-pilates-rapor-${m.container.key}-${m.inside_boxes}adet.png`;
      downloadDataUrl(fname, posterUrl);
      this.motion.showToast('🖼️', `Yüksek çözünürlüklü PNG rapor indirildi: ${fname}`);
    };

    document.getElementById('modalDownloadPngBtn')?.addEventListener('click', () => {
      void downloadPosterPng();
    });

    document.getElementById('modalPrintBtn')?.addEventListener('click', () => {
      reportFrame.contentWindow?.print();
    });

    document.getElementById('btnDownloadSnapshotPng')?.addEventListener('click', () => {
      void downloadPosterPng();
    });

    document.getElementById('btnCopyPlan')?.addEventListener('click', async () => {
      const text = this.engine.get_plan_text();
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        this.motion.showToast('📋', 'Yükleme planı kopyalandı!');
      } catch {
        this.motion.showToast('📋', 'Plan panoya kopyalanamadı.');
      }
    });

    const handleSelect = (slotIdx: number) => {
      const focus = this.engine.select_slot(slotIdx);
      this.threeScene.focusSlot(focus);
    };
    const handleSwap = (fromIdx: number, toIdx: number) => {
      this.engine.execute_manual_swap(fromIdx, toIdx);
    };
    this.threeScene.onSelectSlot = handleSelect;
    this.threeScene.onSwapSlots = handleSwap;
    this.pixiMap.onSelectSlot = handleSelect;
    this.pixiMap.onSwapSlots = handleSwap;
  }

  private updateCameraButtonStyles(activePreset: string): void {
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cam === activePreset);
    });
  }

  public updateFrameStatus(frame: FrameSnapshot): void {
    this.lastFrame = frame;
    const statusText = document.getElementById('statusText');
    const statusDot = document.getElementById('statusDot');
    if (statusText && statusText.textContent !== frame.status_text) {
      statusText.textContent = frame.status_text;
    }
    if (statusDot) {
      statusDot.className = frame.is_busy ? 'status-dot busy' : 'status-dot idle';
    }
  }

  public updateMetrics(m: MetricsSnapshot): void {
    this.lastMetrics = m;

    // Highlight active vehicle
    document.querySelectorAll<HTMLButtonElement>('.cont-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cont === m.container.key);
    });

    // Access mode buttons
    const closedBtn = document.getElementById('accessClosedBtn');
    const tenteliBtn = document.getElementById('accessTenteliBtn');
    const openBtn = document.getElementById('accessOpenBtn');
    if (closedBtn) closedBtn.className = m.access_mode === 'closed' ? 'access-btn active-sky' : 'access-btn';
    if (tenteliBtn) tenteliBtn.className = m.access_mode === 'tenteli' ? 'access-btn active-emerald' : 'access-btn';
    if (openBtn) openBtn.className = m.access_mode === 'open' ? 'access-btn active-amber' : 'access-btn';

    // 90° Orientation buttons
    const lenBtn = document.getElementById('orientLengthBtn');
    const crossBtn = document.getElementById('orientCrossBtn');
    const orientHint = document.getElementById('orientHint');
    if (lenBtn) lenBtn.className = m.orientation === 'lengthwise' ? 'access-btn active-sky' : 'access-btn';
    if (crossBtn) {
      if (!m.can_rotate_90) {
        crossBtn.className = 'access-btn disabled';
      } else {
        crossBtn.className = m.orientation === 'crosswise_90' ? 'access-btn active-emerald' : 'access-btn';
      }
    }
    if (orientHint) {
      orientHint.textContent = m.can_rotate_90
        ? `Uygun (${Math.round(m.container.width_cm)} cm)`
        : `Dar (<240 cm)`;
    }

    document.getElementById('manualBadgePill')?.classList.toggle('hidden', !m.is_manual_layout);
    document.getElementById('btnResetManualSide')?.classList.toggle('hidden', !m.is_manual_layout);

    // Switches
    const toggle200Btn = document.getElementById('toggle200cmBtn');
    const toggle200Thumb = document.getElementById('toggle200cmThumb');
    if (toggle200Btn && toggle200Thumb) {
      toggle200Btn.setAttribute('aria-checked', String(m.allow_200cm));
      toggle200Btn.className = m.allow_200cm ? 'switch-track switch-emerald' : 'switch-track';
      toggle200Thumb.className = m.allow_200cm ? 'switch-thumb thumb-on' : 'switch-thumb';
    }
    const ruleEl = document.getElementById('stackRulePreview');
    if (ruleEl) {
      ruleEl.innerHTML = m.allow_200cm
        ? 'Kural: <strong class="text-emerald">4 → 1×4</strong> (215 cm)'
        : 'Kural: <strong class="text-sky">4 → 2+2</strong> (165 cm)';
    }

    const fkBtn = document.getElementById('toggleForkliftBtn');
    const fkThumb = document.getElementById('toggleForkliftThumb');
    if (fkBtn && fkThumb) {
      fkBtn.setAttribute('aria-checked', String(m.forklift_enabled));
      fkBtn.className = m.forklift_enabled ? 'switch-track switch-amber' : 'switch-track switch-cyan';
      fkThumb.className = m.forklift_enabled ? 'switch-thumb thumb-on' : 'switch-thumb';
    }
    const engineSub = document.getElementById('engineModeSub');
    if (engineSub) {
      engineSub.textContent = m.forklift_enabled
        ? 'Açık: Birebir Adet Taşıyan 3D Forklift'
        : 'Kapalı: Holo-Lift Manyetik Lazer';
    }
    const quickEng = document.getElementById('quickEngineLabel');
    if (quickEng) quickEng.textContent = m.forklift_enabled ? '🚜 Forklift' : '✨ Holo-Lift';

    (document.getElementById('toggleDoors') as HTMLInputElement).checked = m.doors_open;
    (document.getElementById('toggleDunnage') as HTMLInputElement).checked = m.show_dunnage;

    const qtyInput = document.getElementById('qtyInput') as HTMLInputElement;
    if (document.activeElement !== qtyInput) qtyInput.value = String(m.qty);
    const fillMaxLabel = document.getElementById('fillMaxLabel');
    if (fillMaxLabel) fillMaxLabel.textContent = `Tam Doldur (${m.max_equip})`;
    document.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.qty) === m.qty);
    });

    const setText = (id: string, val: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setText('rtVehicleSubtitle', `${m.container.name} • ${m.nx}×${m.ny} Sağa Yaslı`);
    setText(
      'rtAccessBadge',
      m.access_mode === 'tenteli' ? '🎪 Tenteli' : m.access_mode === 'open' ? '🚚 Açık Kasa' : '🔒 Kapalı',
    );
    setText('rtGradePill', m.grade);
    setText('rtQty', String(m.inside_boxes));
    setText('rtPallets', String(m.occupied.length));
    setText('rtMaxPallets', `/ ${m.max_pallets} slot`);
    setText('rtNetKg', Math.round(m.total_net_kg).toLocaleString('tr-TR'));
    setText('rtTareKg', Math.round(m.total_tare_kg).toLocaleString('tr-TR'));
    setText('rtRemCap', `+${m.rem_cap} ekipman`);
    setText('rtGrossVol', `${m.total_gross_vol_m3.toFixed(2)} m³ dolu`);

    // Clearance Strip
    setText('clFrontBack', `${Math.round(m.clearance.front_back_cm)} cm`);
    setText('clSide', `${Math.round(m.clearance.side_cm)} cm`);
    setText('clRoof', `${Math.round(m.clearance.roof_cm)} cm`);

    setText(
      'rtOrientSummary',
      `Palet: ${Math.round(m.pallet_l_cm)}×${Math.round(m.pallet_w_cm)} cm (${m.orientation === 'crosswise_90' ? 'Enine 90°' : 'Boyuna'})`,
    );
    setText('rtStackSummary', m.occupied.length > 0 ? m.occupied.map((p) => p.box_count).join(' + ') : 'Boş');
    const distBar = document.getElementById('stackDistBar');
    if (distBar) {
      distBar.innerHTML = '';
      for (const p of m.occupied) {
        const seg = document.createElement('div');
        seg.className = `dist-seg ${p.lane === 'right' ? 'dist-seg-right' : 'dist-seg-left'}`;
        seg.style.flex = String(p.box_count);
        seg.title = `#${p.slot_idx + 1} ${p.label}: ${p.box_count} ekipman`;
        distBar.appendChild(seg);
      }
    }

    setText('rtStabilityBadge', m.stability);
    setText('cogCoordsText', `X:${m.cog.x_cm}cm • Z:${m.cog.z_cm}cm`);
    setText(
      'cogXLabel',
      Math.abs(m.cog.x_cm) < 25 ? 'Dengeli' : m.cog.x_cm < 0 ? `Arka ${Math.abs(m.cog.x_cm)}cm` : `Ön ${m.cog.x_cm}cm`,
    );
    setText(
      'cogZLabel',
      Math.abs(m.cog.z_cm) < 18 ? 'Dengeli' : m.cog.z_cm < 0 ? `Sağ ${Math.abs(m.cog.z_cm)}cm` : `Sol ${m.cog.z_cm}cm`,
    );
    this.telemetryAnim.animateMetrics(m);

    this.pixiMap.sync(m, this.lastFrame?.is_busy ?? false);
    this.threeScene.syncStaticOverlays(m, m.show_dunnage, this.showCoG, this.showDims);

    // Card 3: Pallet Inventory
    const list = document.getElementById('palletList');
    if (list) {
      list.innerHTML = '';
      if (m.occupied.length === 0) {
        list.innerHTML = '<div class="pallet-empty">Henüz palet yüklenmedi.</div>';
      } else {
        for (const p of m.occupied) {
          const isSel = m.selected_slot_idx === p.slot_idx;
          let mini = '<div class="pallet-mini-stack"><div class="mini-wood"></div>';
          for (let b = 0; b < p.box_count; b++) mini += '<div class="mini-box"></div>';
          mini += '</div>';

          const btn = document.createElement('button');
          btn.className = `pallet-item${isSel ? ' selected' : ''}`;
          btn.innerHTML = `
            <span style="color:#64748b;font-size:12px">⋮⋮</span>
            ${mini}
            <div class="pallet-meta">
              <div class="pallet-row-top">
                <span>#${p.slot_idx + 1} ${p.label}</span>
                <span class="text-sky" style="font-size:9.5px">${p.box_count}x (${Math.round(p.total_h_cm)}cm)</span>
              </div>
              <div class="pallet-row-bot">
                <span>${Math.round(p.pallet_l_cm)}×${Math.round(p.pallet_w_cm)}cm • ${p.gross_vol_m3.toFixed(2)} m³</span>
                <span style="color:#e2e8f0;font-weight:600">${Math.round(p.gross_kg)} kg</span>
              </div>
            </div>
          `;
          btn.onclick = () => {
            const focus = this.engine.select_slot(p.slot_idx);
            this.threeScene.focusSlot(focus);
          };
          list.appendChild(btn);
        }
      }
    }

    // Card 4: Smart Advisory
    setText('rtEngineBadge', m.forklift_enabled ? '🚜 Forklift' : '✨ Holo-Lift');
    const adv = document.getElementById('smartAdvisoryList');
    if (adv) {
      adv.innerHTML = '';
      for (const item of m.advisories) {
        const card = document.createElement('div');
        card.className = `adv-card adv-${item.kind}`;
        const msgEl = document.createElement('div');
        msgEl.textContent = item.message;
        card.appendChild(msgEl);

        if (item.action_label && item.action_id) {
          const btn = document.createElement('button');
          btn.className = item.kind === 'overflow' ? 'adv-btn-amber' : 'adv-btn-soft';
          btn.textContent = item.action_label;
          btn.onclick = () => {
            if (item.action_id === 'enable_200cm') this.engine.set_200cm_mode(true);
            else if (item.action_id === 'enable_dunnage') this.engine.set_show_dunnage(true);
            else if (item.action_id === 'enable_crosswise') this.engine.set_orientation('crosswise_90');
          };
          card.appendChild(btn);
        }
        adv.appendChild(card);
      }
    }
  }
}
