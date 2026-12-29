import type { WasmSimEngine } from './wasmBridge';
import type { ContainerSpec, FrameSnapshot, MetricsSnapshot } from './types';
import type { ThreeSceneManager } from './threeScene';
import type { PixiMap2D } from './pixiMap';
import type { AudioFX } from './audio';
import { TelemetryAnimator, UiMotion } from './animations';
import {
  downloadBlob,
  downloadDataUrl,
  downloadFile,
  generateInteractiveReportHtml,
  generateReportPdfBlob,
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
  private vehicleSearchQuery = '';
  private catalog: ContainerSpec[] = [];
  private lastMetrics: MetricsSnapshot | null = null;
  private lastFrame: FrameSnapshot | null = null;
  private lastReportHtml = '';
  private dismissedWarningKey = '';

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

  private toggleVehiclePicker(forceOpen?: boolean): void {
    const drawer = document.getElementById('vehiclePickerDrawer');
    const btn = document.getElementById('toggleVehiclePickerBtn');
    const chev = document.getElementById('avhChevron');
    if (!drawer) return;
    const isHidden = drawer.classList.contains('hidden');
    const shouldOpen = forceOpen !== undefined ? forceOpen : isHidden;
    drawer.classList.toggle('hidden', !shouldOpen);
    if (btn) btn.setAttribute('aria-expanded', String(shouldOpen));
    if (chev) chev.textContent = shouldOpen ? 'Kapat ▴' : 'Değiştir ▾';
  }

  private renderVehicleCatalog(): void {
    const container = document.getElementById('containerBtns');
    if (!container) return;
    container.innerHTML = '';

    const activeKey = this.lastMetrics?.container.key ?? '20dc';
    const q = this.vehicleSearchQuery.trim().toLocaleLowerCase('tr-TR');
    const filtered = this.catalog.filter((v) => {
      const catOk = this.vehicleFilter === 'all' || v.category === this.vehicleFilter;
      if (!catOk) return false;
      if (!q) return true;
      return (
        v.name.toLocaleLowerCase('tr-TR').includes(q) ||
        v.short.toLocaleLowerCase('tr-TR').includes(q) ||
        v.body_style.toLocaleLowerCase('tr-TR').includes(q)
      );
    });

    if (filtered.length === 0) {
      container.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:#94a3b8;font-size:11px;padding:12px">Aramanızla eşleşen araç bulunamadı.</div>';
      return;
    }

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
        // Auto-collapse picker drawer after choosing for calm UX
        this.toggleVehiclePicker(false);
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

    this.setupMobileExperience(leftSb, rightPn);

    document.getElementById('desktopRightToggle')?.addEventListener('click', () => {
      this.rightPanelOpen = !this.rightPanelOpen;
      const icon = document.getElementById('rightToggleIcon');
      if (icon) icon.textContent = this.rightPanelOpen ? '⇥' : '⇤';
      this.motion.toggleRightPanel(rightPn, this.rightPanelOpen, () => this.threeScene.resize());
    });

    // Vehicle picker drawer toggle & instant search
    document.getElementById('toggleVehiclePickerBtn')?.addEventListener('click', () => {
      this.toggleVehiclePicker();
    });
    document.getElementById('vehicleSearchInput')?.addEventListener('input', (e) => {
      this.vehicleSearchQuery = (e.target as HTMLInputElement).value || '';
      this.renderVehicleCatalog();
    });

    // Clickable top config summary pills jump directly to their tab
    document.querySelectorAll<HTMLButtonElement>('[data-jump-ltab]').forEach((pill) => {
      pill.addEventListener('click', () => {
        const target = pill.dataset.jumpLtab;
        if (!target) return;
        const tabBtn = document.querySelector<HTMLButtonElement>(`#leftPanelTabs [data-ltab="${target}"]`);
        tabBtn?.click();
        if (pill.id === 'uxSumVehicle') {
          this.toggleVehiclePicker(true);
        }
      });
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

    // 90° Pallet orientation (available on ALL vehicle types)
    document.getElementById('orientLengthBtn')?.addEventListener('click', () => this.engine.set_orientation('lengthwise'));
    document.getElementById('orientCrossBtn')?.addEventListener('click', () => this.engine.set_orientation('crosswise_90'));

    // Product / Box Dimension Standards (240x90x50 & 230x72x40) + Creator Wizard
    document.getElementById('boxPresetStdBtn')?.addEventListener('click', () => {
      this.dismissedWarningKey = '';
      this.engine.set_box_dims(240, 90, 50, 95, 'Standart Pilates (240×90×50)');
    });
    document.getElementById('boxPresetAltBtn')?.addEventListener('click', () => {
      this.dismissedWarningKey = '';
      this.engine.set_box_dims(230, 72, 40, 75, 'Alternatif Standart (230×72×40)');
    });
    this.setupBoxWizard();

    // Live Clearance HUD collapse/expand toggle
    document.getElementById('liveClearanceToggle')?.addEventListener('click', () => {
      document.getElementById('liveClearanceHud')?.classList.toggle('collapsed');
    });

    // Animated Dimension Warning Pop-up close button
    document.getElementById('dimAlertCloseBtn')?.addEventListener('click', () => {
      if (this.lastMetrics?.warnings?.length) {
        this.dismissedWarningKey = this.lastMetrics.warnings.map((w) => `${w.code}:${w.metric_text}`).join('|');
      }
      document.getElementById('dimAlertPopup')?.classList.add('hidden');
    });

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

    // 3 / 4 / 5 Stack Mode Selector
    document.querySelectorAll<HTMLButtonElement>('#stackModeGroup [data-stack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.dismissedWarningKey = '';
        this.motion.pulseElement(btn);
        this.engine.set_max_stack(Number(btn.dataset.stack) || 3);
      });
    });

    const toggleForklift = () => {
      this.engine.set_forklift_mode(!(this.lastMetrics?.forklift_enabled ?? false));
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

    const downloadReportPdf = async () => {
      const m = this.lastMetrics ?? this.engine.get_metrics();
      const snap = this.threeScene.captureSnapshotDataUrl();
      const pdfBlob = await generateReportPdfBlob(m, snap);
      const fname = `port-pilates-rapor-${m.container.key}-${m.inside_boxes}adet.pdf`;
      downloadBlob(fname, pdfBlob);
      this.motion.showToast('📄', `PDF yükleme planı indirildi: ${fname}`);
    };

    document.getElementById('modalDownloadPdfBtn')?.addEventListener('click', () => {
      void downloadReportPdf();
    });
    document.getElementById('btnDownloadReportPdf')?.addEventListener('click', () => {
      void downloadReportPdf();
    });

    document.getElementById('modalDownloadPngBtn')?.addEventListener('click', () => {
      void downloadPosterPng();
    });

    document.getElementById('modalPrintBtn')?.addEventListener('click', () => {
      reportFrame.contentWindow?.print();
    });

    document.getElementById('btnDownloadSnapshotPng')?.addEventListener('click', () => {
      void downloadPosterPng();
    });

    this.setupPanelTabs();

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
    this.threeScene.setBoxDims(m.box_l_cm, m.box_w_cm, m.box_h_cm);

    // Sync top compact active config pills (always visible in redesigned left panel)
    const sumVeh = document.getElementById('uxSumVehicle');
    if (sumVeh) sumVeh.textContent = `🚛 ${m.container.short}`;
    const sumBox = document.getElementById('uxSumBox');
    if (sumBox) sumBox.textContent = `📦 ${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)}`;
    const sumStack = document.getElementById('uxSumStack');
    if (sumStack) sumStack.textContent = `${m.max_stack}'li İstif`;
    const sumOrient = document.getElementById('uxSumOrient');
    if (sumOrient) sumOrient.textContent = m.orientation === 'crosswise_90' ? 'Enine 90°' : 'Boyuna';

    // Highlight active vehicle
    document.querySelectorAll<HTMLButtonElement>('.cont-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.cont === m.container.key);
    });

    // Access mode buttons + Informative Blocker Scenario Explainer Card
    const closedBtn = document.getElementById('accessClosedBtn');
    const tenteliBtn = document.getElementById('accessTenteliBtn');
    const openBtn = document.getElementById('accessOpenBtn');
    if (closedBtn) closedBtn.className = m.access_mode === 'closed' ? 'access-btn active-sky' : 'access-btn';
    if (tenteliBtn) tenteliBtn.className = m.access_mode === 'tenteli' ? 'access-btn active-emerald' : 'access-btn';
    if (openBtn) openBtn.className = m.access_mode === 'open' ? 'access-btn active-amber' : 'access-btn';

    const scenCard = document.getElementById('accessScenarioInfo');
    if (scenCard) {
      if (m.access_mode === 'tenteli') {
        scenCard.className = 'scenario-info-card mode-tenteli';
        scenCard.innerHTML =
          '<div class="scenario-info-title">🎪 Tenteli Araç — Yandan Erişim Senaryosu</div>' +
          '<p class="scenario-info-desc">Yan branda otomatik açılır. Arka paletin önü dolu olsa bile forklift <strong>öndeki paleti sökmeden doğrudan yandan yanaşarak</strong> ekleme/çıkarma yapar.</p>';
      } else if (m.access_mode === 'open') {
        scenCard.className = 'scenario-info-card mode-open';
        scenCard.innerHTML =
          '<div class="scenario-info-title">🚚 Açık Kasa — Serbest Yandan &amp; Üstten Erişim</div>' +
          '<p class="scenario-info-desc">Yan duvar yoktur. Forklift her sıraya doğrudan yandan serbestçe erişir; öndeki paletler arka paleti bloke etmez.</p>';
      } else {
        scenCard.className = 'scenario-info-card';
        scenCard.innerHTML =
          '<div class="scenario-info-title">🔒 Kapalı Kasa — 3 Aşamalı Blokaj Senaryosu</div>' +
          '<p class="scenario-info-desc">Yan duvarlar kapalıdır. Arka palete ürün eklendiğinde önde palet varsa forklift: <strong>1)</strong> Öndeki paleti dışarı alır, <strong>2)</strong> Arkaya yüklemeyi yapar, <strong>3)</strong> Öndeki paleti geri yerleştirir.</p>';
      }
    }

    // 90° Orientation buttons (selectable on ALL vehicles!)
    const lenBtn = document.getElementById('orientLengthBtn');
    const crossBtn = document.getElementById('orientCrossBtn');
    const orientHint = document.getElementById('orientHint');
    if (lenBtn) lenBtn.className = m.orientation === 'lengthwise' ? 'access-btn active-sky' : 'access-btn';
    if (crossBtn) {
      crossBtn.className =
        m.orientation === 'crosswise_90'
          ? m.can_rotate_90
            ? 'access-btn active-emerald'
            : 'access-btn active-amber'
          : 'access-btn';
    }
    const lenSub = document.getElementById('orientLengthSub');
    const crossSub = document.getElementById('orientCrossSub');
    if (lenSub) lenSub.textContent = `${Math.round(m.box_l_cm)} × ${Math.round(m.box_w_cm)} cm`;
    if (crossSub) crossSub.textContent = `${Math.round(m.box_w_cm)} × ${Math.round(m.box_l_cm)} cm`;
    if (orientHint) {
      orientHint.textContent = m.can_rotate_90
        ? `Temiz Sığar (${Math.round(m.container.width_cm)} cm)`
        : `Dar (${Math.round(m.container.width_cm)} cm • Uyarılı)`;
    }

    // Product / Box Dimension Preset highlight
    const isStd = Math.abs(m.box_l_cm - 240) < 0.5 && Math.abs(m.box_w_cm - 90) < 0.5 && Math.abs(m.box_h_cm - 50) < 0.5;
    const isAlt = Math.abs(m.box_l_cm - 230) < 0.5 && Math.abs(m.box_w_cm - 72) < 0.5 && Math.abs(m.box_h_cm - 40) < 0.5;
    const stdBtn = document.getElementById('boxPresetStdBtn');
    const altBtn = document.getElementById('boxPresetAltBtn');
    if (stdBtn) stdBtn.className = isStd ? 'access-btn active-sky' : 'access-btn';
    if (altBtn) altBtn.className = isAlt ? 'access-btn active-emerald' : 'access-btn';
    const boxBadge = document.getElementById('activeBoxBadge');
    if (boxBadge) boxBadge.textContent = `${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm`;

    document.getElementById('manualBadgePill')?.classList.toggle('hidden', !m.is_manual_layout);
    document.getElementById('btnResetManualSide')?.classList.toggle('hidden', !m.is_manual_layout);

    // 3 / 4 / 5 Stack Mode Selector + Dynamic Heights
    const h3 = Math.round(15 + 3 * m.box_h_cm);
    const h4 = Math.round(15 + 4 * m.box_h_cm);
    const h5 = Math.round(15 + 5 * m.box_h_cm);
    const activeH = Math.round(15 + m.max_stack * m.box_h_cm);
    const s3Sub = document.getElementById('stack3Sub');
    const s4Sub = document.getElementById('stack4Sub');
    const s5Sub = document.getElementById('stack5Sub');
    if (s3Sub) s3Sub.textContent = `${h3} cm`;
    if (s4Sub) s4Sub.textContent = `${h4} cm`;
    if (s5Sub) s5Sub.textContent = `${h5} cm`;
    const shBadge = document.getElementById('stackHeightBadge');
    if (shBadge) shBadge.textContent = `${activeH} cm / ${Math.round(m.container.height_cm)} cm`;
    document.querySelectorAll<HTMLButtonElement>('#stackModeGroup [data-stack]').forEach((btn) => {
      const s = Number(btn.dataset.stack);
      const isActive = s === m.max_stack;
      const overflows = 15 + s * m.box_h_cm > m.container.height_cm;
      btn.className = isActive
        ? overflows
          ? 'access-btn active-amber'
          : s >= 4
            ? 'access-btn active-emerald'
            : 'access-btn active-sky'
        : 'access-btn';
    });
    const ruleEl = document.getElementById('stackRulePreview');
    if (ruleEl) {
      const warnTxt =
        activeH > m.container.height_cm
          ? ` <strong style="color:#f87171">(+${Math.round(activeH - m.container.height_cm)} cm tavan aşımı!)</strong>`
          : '';
      ruleEl.innerHTML = `Kural: <strong class="text-sky">Maks ${m.max_stack}/palet</strong> (${activeH} cm)${warnTxt}`;
    }

    // Forklift switch & pill
    const fkBtn = document.getElementById('toggleForkliftBtn');
    const fkThumb = document.getElementById('toggleForkliftThumb');
    if (fkBtn && fkThumb) {
      fkBtn.setAttribute('aria-checked', String(m.forklift_enabled));
      fkBtn.className = m.forklift_enabled ? 'switch-track switch-amber' : 'switch-track';
      fkThumb.className = m.forklift_enabled ? 'switch-thumb thumb-on' : 'switch-thumb';
    }
    const engineSub = document.getElementById('engineModeSub');
    if (engineSub) {
      engineSub.textContent = m.forklift_enabled
        ? 'Açık: Birebir Adet Taşıyan 3D Forklift'
        : 'Kapalı: Hızlı Yerleşim (İsteğe bağlı açılır)';
    }
    const quickEng = document.getElementById('quickEngineLabel');
    if (quickEng) quickEng.textContent = m.forklift_enabled ? '🚜 Forklift: AÇIK' : '🚜 Forklift: KAPALI';
    const quickEngPill = document.getElementById('quickEnginePill');
    if (quickEngPill) {
      quickEngPill.className = m.forklift_enabled
        ? 'liquid-glass quick-pill pill-amber'
        : 'liquid-glass quick-pill pill-sky';
    }

    // Smart Interactive Live Clearance HUD & Animated Dimension Warning Pop-up
    this.renderLiveClearanceHud(m);
    this.renderDimensionWarnings(m);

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

    // Sync Active Vehicle Hero Card (Progressive Disclosure)
    const avhIcon = document.getElementById('avhIcon');
    const avhName = document.getElementById('avhName');
    const avhDims = document.getElementById('avhDims');
    if (avhIcon) {
      avhIcon.textContent =
        m.container.category === 'container' ? '📦' : m.container.body_style === 'open_flatbed' ? '🚚' : '🚛';
    }
    if (avhName) avhName.textContent = m.container.name;
    if (avhDims) {
      avhDims.textContent = `${Math.round(m.container.length_cm)} × ${Math.round(m.container.width_cm)} × ${Math.round(m.container.height_cm)} cm • ${m.container.vol_m3} m³ • ${(m.container.max_kg / 1000).toFixed(1)}t`;
    }

    // Sync Live Capacity Progress Bar
    const capFill = document.getElementById('qtyCapBarFill');
    const capText = document.getElementById('qtyCapText');
    const capPct = m.max_equip > 0 ? Math.min(100, Math.round((m.inside_boxes / m.max_equip) * 100)) : 0;
    if (capFill) {
      capFill.style.width = `${capPct}%`;
      capFill.classList.toggle('is-full', capPct >= 100);
    }
    if (capText) {
      capText.textContent = `${m.inside_boxes}/${m.max_equip} • ${m.occupied.length}/${m.max_pallets} palet (%${capPct})`;
    }

    // Sync Mobile-Only Header & Thumb-Zone Quick Quantity Bar
    setText(
      'mobHeaderSub',
      `${m.container.short} • ${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)}`,
    );
    setText('mobGradeChip', m.grade);
    setText('mobQtyVal', String(m.qty));
    setText('mobQtySub', `${m.occupied.length}/${m.max_pallets} palet • %${capPct}`);

    // Sync Progressive-Disclosure Accordion Header Pills
    setText('accForkliftPill', m.forklift_enabled ? 'Açık • 3D' : 'Kapalı');
    setText(
      'accClearancePill',
      `${Math.round(m.clearance.front_back_cm)} / ${Math.round(m.clearance.side_cm)} / ${Math.round(m.clearance.roof_cm)} cm`,
    );
    setText('accWeightPill', `${Math.round(m.unit_kg)} kg • ${Math.round(m.pallet_tare_kg)} kg`);
    setText('accPalletsPill', `${m.occupied.length} / ${m.max_pallets} palet`);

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
          btn.onclick = () => this.executeActionId(item.action_id!);
          card.appendChild(btn);
        }
        adv.appendChild(card);
      }
    }
  }

  private executeActionId(actionId: string): void {
    this.dismissedWarningKey = '';
    if (actionId === 'enable_200cm' || actionId === 'set_stack_4') {
      this.engine.set_max_stack(4);
    } else if (actionId === 'set_stack_3') {
      this.engine.set_max_stack(3);
    } else if (actionId === 'set_stack_5') {
      this.engine.set_max_stack(5);
    } else if (actionId === 'preset_230') {
      this.engine.set_box_dims(230, 72, 40, 75, 'Alternatif Standart (230×72×40)');
    } else if (actionId === 'set_lengthwise') {
      this.engine.set_orientation('lengthwise');
    } else if (actionId === 'enable_crosswise') {
      this.engine.set_orientation('crosswise_90');
    } else if (actionId === 'enable_dunnage') {
      this.engine.set_show_dunnage(true);
    }
  }

  private renderLiveClearanceHud(m: MetricsSnapshot): void {
    const tag = document.getElementById('liveHudBoxTag');
    if (tag) {
      tag.textContent = `${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm • ${m.max_stack}'li`;
    }

    const fbVal = document.getElementById('hudValFrontBack');
    const fbCell = document.getElementById('hudCellFrontBack');
    const fb = Math.round(m.clearance.front_back_cm);
    if (fbVal) fbVal.textContent = fb < 0 ? `${fb} cm TAŞMA!` : `${fb} cm`;
    if (fbCell) fbCell.className = fb < 0 ? 'hud-metric-cell is-danger' : 'hud-metric-cell';

    const sideVal = document.getElementById('hudValSide');
    const sideCell = document.getElementById('hudCellSide');
    const sd = Math.round(m.clearance.side_cm);
    if (sideVal) sideVal.textContent = sd < 0 ? `${sd} cm TAŞMA!` : `${sd} cm`;
    if (sideCell) sideCell.className = sd < 0 ? 'hud-metric-cell is-danger' : 'hud-metric-cell';

    const roofVal = document.getElementById('hudValRoof');
    const roofCell = document.getElementById('hudCellRoof');
    const rf = Math.round(m.clearance.roof_cm);
    if (roofVal) roofVal.textContent = rf < 0 ? `${rf} cm TAŞMA!` : `${rf} cm`;
    if (roofCell) {
      roofCell.className =
        rf < 0 ? 'hud-metric-cell is-danger' : rf < 15 ? 'hud-metric-cell is-warn' : 'hud-metric-cell';
    }

    const stVal = document.getElementById('hudValStack');
    const stCell = document.getElementById('hudCellStack');
    const activeH = Math.round(m.max_h_cm > 0 ? m.max_h_cm : 15 + m.max_stack * m.box_h_cm);
    const contH = Math.round(m.container.height_cm);
    if (stVal) stVal.textContent = `${activeH} / ${contH} cm`;
    if (stCell) stCell.className = activeH > contH ? 'hud-metric-cell is-danger' : 'hud-metric-cell';
  }

  private renderDimensionWarnings(m: MetricsSnapshot): void {
    const popup = document.getElementById('dimAlertPopup');
    if (!popup) return;
    if (!m.warnings || m.warnings.length === 0) {
      popup.classList.add('hidden');
      this.dismissedWarningKey = '';
      return;
    }

    const key = m.warnings.map((w) => `${w.code}:${w.metric_text}`).join('|');
    if (key === this.dismissedWarningKey) {
      popup.classList.add('hidden');
      return;
    }

    const primary = m.warnings[0];
    popup.classList.remove('hidden', 'severity-warning');
    if (primary.severity === 'warning') popup.classList.add('severity-warning');

    // Re-trigger entry animation when warning changes
    popup.style.animation = 'none';
    void popup.offsetWidth;
    popup.style.animation = '';

    const titleEl = document.getElementById('dimAlertTitle');
    const metricEl = document.getElementById('dimAlertMetric');
    const bodyEl = document.getElementById('dimAlertBody');
    const actionsEl = document.getElementById('dimAlertActions');

    if (titleEl) {
      titleEl.textContent =
        m.warnings.length > 1 ? `${primary.title} (+${m.warnings.length - 1} ek uyarı)` : primary.title;
    }
    if (metricEl) metricEl.textContent = primary.metric_text;
    if (bodyEl) {
      bodyEl.innerHTML = m.warnings
        .map((w) => `<div>• <strong>${w.title}:</strong> ${w.message}</div>`)
        .join('');
    }
    if (actionsEl) {
      actionsEl.innerHTML = '';
      const seen = new Set<string>();
      for (const w of m.warnings) {
        if (w.action_label && w.action_id && !seen.has(w.action_id)) {
          seen.add(w.action_id);
          const btn = document.createElement('button');
          btn.className = 'dim-alert-action-btn';
          btn.textContent = `✓ ${w.action_label}`;
          btn.onclick = () => this.executeActionId(w.action_id!);
          actionsEl.appendChild(btn);
        }
      }
    }
  }

  private setupBoxWizard(): void {
    const modal = document.getElementById('boxWizardModal');
    const nameIn = document.getElementById('wizName') as HTMLInputElement | null;
    const lIn = document.getElementById('wizL') as HTMLInputElement | null;
    const wIn = document.getElementById('wizW') as HTMLInputElement | null;
    const hIn = document.getElementById('wizH') as HTMLInputElement | null;
    const kgIn = document.getElementById('wizKg') as HTMLInputElement | null;
    const preview = document.getElementById('wizardPreviewBox');

    const updatePreview = () => {
      if (!lIn || !wIn || !hIn || !kgIn || !preview) return;
      const l = Math.max(40, Math.min(400, Number(lIn.value) || 240));
      const w = Math.max(30, Math.min(260, Number(wIn.value) || 90));
      const h = Math.max(15, Math.min(150, Number(hIn.value) || 50));
      const kg = Math.max(20, Math.min(500, Number(kgIn.value) || 95));
      const cont = this.lastMetrics?.container;
      const stack = this.lastMetrics?.max_stack ?? 3;
      const orient = this.lastMetrics?.orientation ?? 'lengthwise';
      const pL = orient === 'crosswise_90' ? w : l;
      const pW = orient === 'crosswise_90' ? l : w;
      const totalH = Math.round(15 + stack * h);

      if (!cont) {
        preview.textContent = `Koli: ${l}×${w}×${h} cm • ${stack}'li istif yüksekliği: ${totalH} cm • Birim: ${kg} kg`;
        return;
      }
      const nx = Math.max(1, Math.floor((cont.length_cm - 2) / pL));
      const ny = Math.max(1, Math.floor((cont.width_cm - 2) / pW));
      const maxPallets = nx * ny;
      const maxEquip = maxPallets * stack;
      const hOk = totalH <= cont.height_cm;
      const wOk = pW <= cont.width_cm;
      const statusHtml =
        hOk && wOk
          ? `<span style="color:#4ade80;font-weight:800">✓ ${cont.short} için tam uyumlu!</span>`
          : `<span style="color:#f87171;font-weight:800">⚠ ${!hOk ? `Tavan aşımı (${totalH} > ${Math.round(cont.height_cm)} cm)` : ''} ${!wOk ? `Genişlik aşımı (${pW} > ${Math.round(cont.width_cm)} cm)` : ''}</span>`;
      preview.innerHTML =
        `<strong>${cont.short} Canlı Önizleme:</strong> ${nx}×${ny} = <strong>${maxPallets} palet</strong> (Maks <strong>${maxEquip} adet</strong> @ ${stack}'li istif)<br/>` +
        `Palet Yüksekliği: <strong>${totalH} cm</strong> / Araç: ${Math.round(cont.height_cm)} cm • ${statusHtml}`;
    };

    const openWizard = () => {
      const m = this.lastMetrics;
      if (m && nameIn && lIn && wIn && hIn && kgIn) {
        nameIn.value = m.product_preset_name;
        lIn.value = String(Math.round(m.box_l_cm));
        wIn.value = String(Math.round(m.box_w_cm));
        hIn.value = String(Math.round(m.box_h_cm));
        kgIn.value = String(Math.round(m.unit_kg));
      }
      updatePreview();
      modal?.classList.remove('hidden');
    };

    const closeWizard = () => modal?.classList.add('hidden');

    document.getElementById('btnOpenBoxWizard')?.addEventListener('click', openWizard);
    document.getElementById('wizardCloseBtn')?.addEventListener('click', closeWizard);
    document.getElementById('wizardCancelBtn')?.addEventListener('click', closeWizard);

    [lIn, wIn, hIn, kgIn].forEach((inp) => inp?.addEventListener('input', updatePreview));

    document.querySelectorAll<HTMLButtonElement>('.wiz-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (lIn) lIn.value = btn.dataset.l || '240';
        if (wIn) wIn.value = btn.dataset.w || '90';
        if (hIn) hIn.value = btn.dataset.h || '50';
        if (kgIn) kgIn.value = btn.dataset.kg || '95';
        if (nameIn) nameIn.value = btn.dataset.name || 'Özel Koli';
        updatePreview();
      });
    });

    document.getElementById('wizardApplyBtn')?.addEventListener('click', () => {
      const l = Number(lIn?.value) || 240;
      const w = Number(wIn?.value) || 90;
      const h = Number(hIn?.value) || 50;
      const kg = Number(kgIn?.value) || 95;
      const name = (nameIn?.value || '').trim() || `Özel (${Math.round(l)}×${Math.round(w)}×${Math.round(h)})`;
      this.dismissedWarningKey = '';
      this.engine.set_box_dims(l, w, h, kg, name);
      closeWizard();
    });
  }

  private setupPanelTabs(): void {
    // Left config panel 4-tab navigation
    document.querySelectorAll<HTMLButtonElement>('#leftPanelTabs [data-ltab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.ltab;
        if (!target) return;
        document.querySelectorAll<HTMLButtonElement>('#leftPanelTabs [data-ltab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.ltab === target);
        });
        document.querySelectorAll<HTMLElement>('[data-lpane]').forEach((pane) => {
          pane.classList.toggle('active', pane.dataset.lpane === target);
        });
      });
    });

    // Right telemetry panel 4-tab navigation
    document.querySelectorAll<HTMLButtonElement>('#rightPanelTabs [data-rtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.rtab;
        if (!target) return;
        document.querySelectorAll<HTMLButtonElement>('#rightPanelTabs [data-rtab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.rtab === target);
        });
        document.querySelectorAll<HTMLElement>('[data-rpane]').forEach((pane) => {
          pane.classList.toggle('active', pane.dataset.rpane === target);
        });
        if (target === 'map' && this.lastMetrics) {
          this.pixiMap.sync(this.lastMetrics, Boolean(this.lastFrame?.is_busy));
        }
      });
    });
  }

  private setupMobileExperience(leftSb: HTMLElement, rightPn: HTMLElement): void {
    const backdrop = document.getElementById('mobileSheetBackdrop');
    let lastIsMobile: boolean | null = null;

    const applyMobileDetection = () => {
      const w = window.innerWidth;
      const coarse =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const mobileUa = /Android|iPhone|iPod|IEMobile|Opera Mini|Mobile/i.test(navigator.userAgent);
      // Activate dedicated Mobile UI automatically ONLY on mobile devices / phone viewports
      const isMobile = w <= 900 || (w <= 1024 && (coarse || mobileUa));

      document.documentElement.classList.toggle('is-mobile-ui', isMobile);
      document.body.classList.toggle('is-mobile-ui', isMobile);

      if (isMobile !== lastIsMobile) {
        lastIsMobile = isMobile;
        if (isMobile) {
          // Keep 3D stage clear on phone startup by collapsing the clearance HUD into a 1-line pill
          document.getElementById('liveClearanceHud')?.classList.add('collapsed');
        } else {
          leftSb.classList.remove('drawer-open');
          rightPn.classList.remove('drawer-open');
          backdrop?.classList.add('hidden');
        }
        requestAnimationFrame(() => this.threeScene.resize());
      }
    };

    applyMobileDetection();
    window.addEventListener('resize', applyMobileDetection);
    window.addEventListener('orientationchange', applyMobileDetection);

    const setActiveMobNav = (key: string) => {
      document.querySelectorAll<HTMLButtonElement>('#mobileBottomNav [data-mobnav]').forEach((b) => {
        b.classList.toggle('active', b.dataset.mobnav === key);
      });
    };

    const closeSheets = () => {
      leftSb.classList.remove('drawer-open');
      rightPn.classList.remove('drawer-open');
      backdrop?.classList.add('hidden');
      setActiveMobNav('scene');
    };

    const openSheet = (side: 'left' | 'right', subTab?: string, navKey?: string) => {
      if (side === 'left') {
        rightPn.classList.remove('drawer-open');
        leftSb.classList.add('drawer-open');
        if (subTab) {
          document.querySelector<HTMLButtonElement>(`#leftPanelTabs [data-ltab="${subTab}"]`)?.click();
        }
      } else {
        leftSb.classList.remove('drawer-open');
        rightPn.classList.add('drawer-open');
        if (subTab) {
          document.querySelector<HTMLButtonElement>(`#rightPanelTabs [data-rtab="${subTab}"]`)?.click();
        }
      }
      backdrop?.classList.remove('hidden');
      if (navKey) setActiveMobNav(navKey);
    };

    document.getElementById('closeLeftBtn')?.addEventListener('click', closeSheets);
    document.getElementById('closeRightBtn')?.addEventListener('click', closeSheets);
    document.getElementById('leftSheetHandle')?.addEventListener('click', closeSheets);
    document.getElementById('rightSheetHandle')?.addEventListener('click', closeSheets);
    backdrop?.addEventListener('click', closeSheets);

    // 5-Tab Native Bottom Navigation Bar
    document.querySelectorAll<HTMLButtonElement>('#mobileBottomNav [data-mobnav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.mobnav || 'scene';
        const isAlreadyActive = btn.classList.contains('active') && key !== 'scene';
        if (key === 'scene' || isAlreadyActive) {
          closeSheets();
        } else if (key === 'vehicle') {
          openSheet('left', 'vehicle', 'vehicle');
        } else if (key === 'cargo') {
          openSheet('left', 'cargo', 'cargo');
        } else if (key === 'telemetry') {
          openSheet('right', 'summary', 'telemetry');
        } else if (key === 'report') {
          openSheet('right', 'export', 'report');
        }
      });
    });

    // Mobile Top Header Quick Actions
    document.getElementById('mobileBrandBtn')?.addEventListener('click', () => {
      openSheet('left', 'vehicle', 'vehicle');
      this.toggleVehiclePicker(true);
    });
    document.getElementById('mobQuickScenarioBtn')?.addEventListener('click', () => {
      openSheet('left', 'scenario', 'vehicle');
    });
    document.getElementById('mobToggleHudBtn')?.addEventListener('click', () => {
      document.getElementById('liveClearanceHud')?.classList.toggle('collapsed');
    });

    // Mobile Thumb-Zone Quick Quantity Bar
    document.getElementById('mobQtyMinus')?.addEventListener('click', () => {
      const qty = this.lastMetrics?.qty ?? 6;
      if (qty > 0) this.engine.apply_quantity_change(qty - 1, true);
    });
    document.getElementById('mobQtyPlus')?.addEventListener('click', () => {
      const qty = this.lastMetrics?.qty ?? 6;
      if (qty < 64) this.engine.apply_quantity_change(qty + 1, true);
    });
    document.getElementById('mobQtyCenterBtn')?.addEventListener('click', () => {
      openSheet('left', 'vehicle', 'vehicle');
    });
    document.getElementById('mobFillMaxBtn')?.addEventListener('click', () => {
      const maxEquip = this.lastMetrics?.max_equip ?? 12;
      this.engine.apply_quantity_change(maxEquip, false);
    });
    document.getElementById('mobReportQuickBtn')?.addEventListener('click', () => {
      document.getElementById('quickReportBtn')?.click();
    });
  }
}
