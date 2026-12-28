import type { MetricsSnapshot } from './types';

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildTopDownSvg(m: MetricsSnapshot): string {
  const L = m.container.length_cm;
  const W = m.container.width_cm;
  const svgW = 460;
  const svgH = 220;
  const padL = 56;
  const padR = 52;
  const padT = 34;
  const padB = 34;
  const boxW = svgW - padL - padR;
  const boxH = svgH - padT - padB;
  const scaleX = boxW / L;
  const scaleY = boxH / W;

  let rects = '';
  for (const s of m.slots) {
    const cnt = m.slot_contents[s.slot_idx] || 0;
    // x_cm from back wall (-L/2 -> 0)
    const xStartCm = s.x * 100 + L / 2 - m.pallet_l_cm / 2;
    // Right wall is BOTTOM (or TOP). Let's place RIGHT wall (-Z) at bottom so pallets flush to bottom edge cleanly,
    // or right wall at top. Let's put RIGHT wall (-Z) at top (y = padT) so right-aligned pallets sit flush at top edge!
    const zStartCm = s.z * 100 + W / 2 - m.pallet_w_cm / 2;
    const rx = padL + xStartCm * scaleX;
    const ry = padT + zStartCm * scaleY;
    const rw = m.pallet_l_cm * scaleX;
    const rh = m.pallet_w_cm * scaleY;

    const fill = cnt > 0 ? 'url(#cartonGrad)' : 'rgba(15, 23, 42, 0.55)';
    const stroke = cnt > 0 ? '#f59e0b' : 'rgba(148, 163, 184, 0.35)';
    const dash = cnt > 0 ? '' : 'stroke-dasharray="4 3"';

    rects += `
      <g class="svg-slot" data-slot="${s.slot_idx}" style="cursor:pointer">
        <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${Math.max(4, rw - 1).toFixed(1)}" height="${Math.max(4, rh - 1).toFixed(1)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${cnt > 0 ? 1.5 : 1}" ${dash} />
        ${
          rw > 26 && rh > 20
            ? `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 - 4).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#1c1917' : '#64748b'}" font-size="9.5" font-weight="800">#${s.slot_idx + 1} ${cnt > 0 ? `${cnt}x` : 'Boş'}</text>
               <text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 8).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#44403c' : '#475569'}" font-size="8" font-weight="700">${Math.round(m.pallet_l_cm)}×${Math.round(m.pallet_w_cm)} cm</text>`
            : `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 3).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#1c1917' : '#64748b'}" font-size="7.5" font-weight="800">${s.slot_idx + 1}</text>`
        }
      </g>
    `;
  }

  // CoG dot on 2D blueprint
  let cogSvg = '';
  if (m.occupied.length > 0) {
    const cx = padL + (m.cog.x * 100 + L / 2) * scaleX;
    const cy = padT + (m.cog.z * 100 + W / 2) * scaleY;
    cogSvg = `
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="rgba(244,63,94,0.28)" stroke="#f43f5e" stroke-width="1.5"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="#f43f5e" stroke="#fff" stroke-width="1.5"/>
    `;
  }

  return `
  <svg viewBox="0 0 ${svgW} ${svgH}" class="plan-svg" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="cartonGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e3be8d"/>
        <stop offset="100%" stop-color="#b98a55"/>
      </linearGradient>
    </defs>
    <!-- Container shell -->
    <rect x="${padL}" y="${padT}" width="${boxW}" height="${boxH}" rx="4" fill="#0b1526" stroke="#38bdf8" stroke-width="2"/>
    ${rects}
    ${cogSvg}
    <!-- Top Length Dimension -->
    <line x1="${padL}" y1="16" x2="${padL + boxW}" y2="16" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${padL}" y1="11" x2="${padL}" y2="21" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${padL + boxW}" y1="11" x2="${padL + boxW}" y2="21" stroke="#7dd3fc" stroke-width="1.2"/>
    <rect x="${padL + boxW / 2 - 34}" y="7" width="68" height="17" rx="4" fill="#0c182c"/>
    <text x="${padL + boxW / 2}" y="19" text-anchor="middle" fill="#bae6fd" font-size="10.5" font-weight="800">${Math.round(L)} cm</text>

    <!-- Bottom label -->
    <text x="${padL + 4}" y="${svgH - 12}" fill="#6ee7b7" font-size="9" font-weight="700">◀ ARKA DUVAR</text>
    <text x="${padL + boxW / 2}" y="${svgH - 12}" text-anchor="middle" fill="#94a3b8" font-size="9" font-weight="700">SAĞ DUVARA YASLI • 0 CM ARA BOŞLUK</text>
    <text x="${padL + boxW - 4}" y="${svgH - 12}" text-anchor="end" fill="#fbbf24" font-size="9" font-weight="700">KAPI ▶</text>

    <!-- Right Width Dimension -->
    <line x1="${svgW - 22}" y1="${padT}" x2="${svgW - 22}" y2="${padT + boxH}" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${svgW - 27}" y1="${padT}" x2="${svgW - 17}" y2="${padT}" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${svgW - 27}" y1="${padT + boxH}" x2="${svgW - 17}" y2="${padT + boxH}" stroke="#7dd3fc" stroke-width="1.2"/>
    <text x="${svgW - 10}" y="${padT + boxH / 2}" text-anchor="middle" fill="#bae6fd" font-size="10" font-weight="800" transform="rotate(-90 ${svgW - 10} ${padT + boxH / 2})">${Math.round(W)} cm</text>

    <!-- Left Side Labels -->
    <text x="26" y="${padT + 14}" text-anchor="middle" fill="#34d399" font-size="8.5" font-weight="800">SAĞ</text>
    <text x="26" y="${padT + boxH - 6}" text-anchor="middle" fill="#38bdf8" font-size="8.5" font-weight="800">SOL</text>
  </svg>`;
}

export function generateInteractiveReportHtml(m: MetricsSnapshot, snapshotDataUrl: string): string {
  const nowStr = new Date().toLocaleString('tr-TR');
  const orientText =
    m.orientation === 'crosswise_90' ? 'Enine 90° (90 × 240 cm)' : 'Boyuna (240 × 90 cm)';
  const accessText =
    m.access_mode === 'tenteli'
      ? 'Tenteli (Yandan & Arkadan)'
      : m.access_mode === 'open'
        ? 'Açık Kasa (Yandan & Üstten)'
        : 'Kapalı Kasa (Arkadan)';
  const stackText = m.allow_200cm ? "200 cm (4'lü İstif)" : "150 cm (3'lü İstif)";
  const svgPlan = buildTopDownSvg(m);

  const instructionRows =
    m.loading_steps.length === 0
      ? '<div class="empty-note">Araçta yüklü palet bulunmuyor.</div>'
      : m.loading_steps
          .map(
            (st) => `
          <label class="step-row" data-slot="${st.slot_idx}">
            <input type="checkbox" class="step-check" />
            <span class="step-badge">ADIM ${st.step_no}</span>
            <div class="step-body">
              <div class="step-main">${esc(st.instruction)}</div>
              <div class="step-meta">Ölçü: <strong>${esc(st.dims_text)}</strong> • Brüt: <strong>${Math.round(st.gross_kg)} kg</strong> • Ekipman: <strong>${st.box_count} adet</strong></div>
            </div>
          </label>`,
          )
          .join('');

  const palletRows =
    m.occupied.length === 0
      ? '<tr><td colspan="8" style="text-align:center;color:#94a3b8;padding:18px;">Yüklü palet bulunmuyor.</td></tr>'
      : m.occupied
          .map(
            (p, i) => `
          <tr class="pallet-row" data-slot="${p.slot_idx}">
            <td><strong>#${i + 1}</strong></td>
            <td><strong>#${p.slot_idx + 1} ${esc(p.label)}</strong></td>
            <td>${m.orientation === 'crosswise_90' ? 'Enine 90°' : 'Boyuna'}</td>
            <td><span class="pill-qty">${p.box_count} adet</span></td>
            <td class="mono">${Math.round(p.pallet_l_cm)} × ${Math.round(p.pallet_w_cm)} × ${Math.round(p.total_h_cm)} cm</td>
            <td class="mono">${Math.round(p.roof_clearance_cm)} cm</td>
            <td class="mono">${Math.round(p.net_kg)} / ${Math.round(m.pallet_tare_kg)} / <strong>${Math.round(p.gross_kg)} kg</strong></td>
            <td class="mono">${p.gross_vol_m3.toFixed(2)} m³</td>
          </tr>`,
          )
          .join('');

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PORT PILATES — ${esc(m.container.name)} Yükleme Raporu</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(circle at 20% 0%, #102442 0%, #07101f 55%, #040914 100%);
    color: #f1f5f9;
    min-height: 100vh;
    padding: 24px;
    font-variant-numeric: tabular-nums;
  }
  .report-shell {
    max-width: 1320px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .top-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 14px;
    border-bottom: 1px solid rgba(148, 163, 184, 0.22);
  }
  .title-block h1 {
    font-size: 26px;
    font-weight: 900;
    letter-spacing: 0.02em;
    color: #f8fafc;
    text-transform: uppercase;
  }
  .title-block p {
    font-size: 13px;
    color: #94a3b8;
    margin-top: 4px;
  }
  .action-btns { display: flex; gap: 8px; flex-wrap: wrap; }
  .btn {
    padding: 9px 15px;
    border-radius: 10px;
    border: 1px solid rgba(56, 189, 248, 0.4);
    background: rgba(14, 165, 233, 0.16);
    color: #e0f2fe;
    font-weight: 700;
    font-size: 12.5px;
    cursor: pointer;
    transition: all 0.15s;
  }
  .btn:hover { background: rgba(14, 165, 233, 0.3); }
  .btn-gold {
    background: linear-gradient(90deg, #f59e0b, #d97706);
    color: #020617;
    border-color: #fbbf24;
  }

  /* Hero Grid matching reference visual */
  .hero-grid {
    display: grid;
    grid-template-columns: 1.55fr 1fr;
    gap: 18px;
    align-items: stretch;
  }
  @media (max-width: 980px) {
    .hero-grid { grid-template-columns: 1fr; }
  }
  .panel {
    background: linear-gradient(160deg, rgba(20, 34, 58, 0.86), rgba(9, 16, 31, 0.94));
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 16px;
    padding: 18px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.42);
  }
  .visual-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    position: relative;
  }
  .dim-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: space-between;
  }
  .dim-pill {
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(14, 165, 233, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.38);
    color: #bae6fd;
    font-size: 12px;
    font-weight: 700;
  }
  .dim-pill-gold {
    background: rgba(245, 158, 11, 0.14);
    border-color: rgba(251, 191, 36, 0.45);
    color: #fde68a;
  }
  .render-frame {
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid rgba(56, 189, 248, 0.28);
    background: #060a13;
    position: relative;
    min-height: 320px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .render-frame img {
    width: 100%;
    height: auto;
    display: block;
    object-fit: contain;
  }
  .visual-footer {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.1);
    font-size: 12.5px;
    color: #cbd5e1;
  }
  .visual-footer strong { color: #fde68a; }

  /* Right Summary + 2D Plan */
  .right-col { display: flex; flex-direction: column; gap: 16px; }
  .cap-title {
    text-align: center;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.08em;
    color: #cbd5e1;
    margin-bottom: 10px;
  }
  .cap-hero {
    border: 2px solid #f59e0b;
    background: linear-gradient(180deg, rgba(245, 158, 11, 0.14), rgba(15, 23, 42, 0.8));
    border-radius: 12px;
    padding: 14px;
    text-align: center;
    margin-bottom: 14px;
  }
  .cap-hero .big {
    font-size: 32px;
    font-weight: 900;
    color: #fde68a;
    line-height: 1.1;
  }
  .cap-hero .sub {
    font-size: 12px;
    color: #e2e8f0;
    margin-top: 4px;
  }
  .metric-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 7px 0;
    border-bottom: 1px solid rgba(148, 163, 184, 0.12);
    font-size: 13px;
  }
  .metric-row .lbl { color: #94a3b8; font-weight: 600; }
  .metric-row .val { color: #f8fafc; font-weight: 800; }
  .metric-row .val-green { color: #34d399; font-weight: 900; }
  .metric-row .val-sky { color: #38bdf8; font-weight: 900; }
  .clearance-list {
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(2, 6, 23, 0.55);
    border: 1px solid rgba(148, 163, 184, 0.16);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .clearance-title { font-weight: 800; color: #7dd3fc; margin-bottom: 2px; }
  .clearance-item { display: flex; justify-content: space-between; color: #cbd5e1; }
  .warn-box {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1.5px solid #f59e0b;
    background: rgba(245, 158, 11, 0.12);
    color: #fde68a;
    font-size: 12px;
    line-height: 1.4;
    font-weight: 600;
  }
  .plan-title {
    text-align: center;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: #cbd5e1;
    margin-bottom: 8px;
  }
  .plan-svg { width: 100%; height: auto; display: block; }
  .svg-slot.active rect { stroke: #38bdf8 !important; stroke-width: 3 !important; filter: drop-shadow(0 0 6px #38bdf8); }

  /* Below Visuals: Loading Instructions & Pallet Dimension Table */
  .section-h {
    font-size: 15px;
    font-weight: 800;
    letter-spacing: 0.03em;
    color: #7dd3fc;
    margin-bottom: 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .steps-list { display: flex; flex-direction: column; gap: 8px; }
  .step-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid rgba(148, 163, 184, 0.16);
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }
  .step-row:hover, .step-row.active {
    border-color: #38bdf8;
    background: rgba(14, 165, 233, 0.14);
  }
  .step-check { width: 16px; height: 16px; margin-top: 2px; accent-color: #10b981; }
  .step-badge {
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(14, 165, 233, 0.22);
    color: #7dd3fc;
    font-size: 10.5px;
    font-weight: 800;
    white-space: nowrap;
  }
  .step-main { font-size: 13px; color: #f1f5f9; font-weight: 600; line-height: 1.4; }
  .step-meta { font-size: 11.5px; color: #94a3b8; margin-top: 3px; }
  .step-meta strong { color: #fde68a; }

  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th {
    text-align: left;
    padding: 10px 10px;
    background: rgba(15, 23, 42, 0.9);
    color: #7dd3fc;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-bottom: 1px solid rgba(56, 189, 248, 0.35);
  }
  td {
    padding: 10px 10px;
    border-bottom: 1px solid rgba(148, 163, 184, 0.12);
    color: #e2e8f0;
  }
  tr.pallet-row { cursor: pointer; transition: background 0.15s; }
  tr.pallet-row:hover, tr.pallet-row.active { background: rgba(14, 165, 233, 0.16); }
  .mono { font-family: ui-monospace, SFMono-Regular, monospace; }
  .pill-qty {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(16, 185, 129, 0.18);
    color: #6ee7b7;
    font-weight: 800;
    font-size: 11.5px;
  }
  .empty-note { color: #94a3b8; font-size: 13px; padding: 12px; text-align: center; }

  @media print {
    body { background: #07101f !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 10px; }
    .no-print { display: none !important; }
    .panel { break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="report-shell">
    <header class="top-actions">
      <div class="title-block">
        <h1>${esc(m.container.name)} — PALET YÜKLEME SİMÜLASYONU</h1>
        <p>PORT PILATES • Akıllı 3D Yerleşim &amp; Kapasite Analizörü • ${esc(nowStr)}</p>
      </div>
      <div class="action-btns no-print">
        <button class="btn btn-gold" onclick="window.print()">🖨️ PDF / Yazdır</button>
        <button class="btn" id="copyBtn">📋 Yükleme Planını Kopyala</button>
      </div>
    </header>

    <section class="hero-grid">
      <!-- Left: 3D Technical Visual -->
      <div class="panel visual-card">
        <div class="dim-badges">
          <span class="dim-pill">İç Uzunluk: ${Math.round(m.container.length_cm)} cm</span>
          <span class="dim-pill">İç Genişlik: ${Math.round(m.container.width_cm)} cm</span>
          <span class="dim-pill">İç Yükseklik: ${Math.round(m.container.height_cm)} cm</span>
          <span class="dim-pill dim-pill-gold">${m.nx} Sıra × ${m.ny} Sütun = ${m.max_pallets} Palet Kapasite</span>
        </div>
        <div class="render-frame">
          ${snapshotDataUrl ? `<img src="${snapshotDataUrl}" alt="3D Yükleme Görünümü" />` : '<div style="color:#94a3b8;padding:40px;">3D Görsel Alınamadı</div>'}
        </div>
        <div class="visual-footer">
          <div>Palet Ölçüsü: <strong>${Math.round(m.pallet_l_cm)} × ${Math.round(m.pallet_w_cm)} cm</strong> (${esc(orientText)})</div>
          <div>Erişim: <strong>${esc(accessText)}</strong> • İstif: <strong>${esc(stackText)}</strong></div>
        </div>
      </div>

      <!-- Right: Executive Summary & 2D Top-Down Blueprint -->
      <div class="right-col">
        <div class="panel">
          <div class="cap-title">TOPLAM KAPASİTE &amp; ANALİZ</div>
          <div class="cap-hero">
            <div class="big">${m.occupied.length} / ${m.max_pallets} PALET</div>
            <div class="sub">Yüklenen: <strong>${m.inside_boxes} Ekipman</strong> (Maks. ${m.max_equip} Ekipman • Kalan +${m.rem_cap})</div>
          </div>

          <div class="metric-row">
            <span class="lbl">Yerleşim Düzeni:</span>
            <span class="val">${m.nx} × ${m.ny} (${esc(orientText)})</span>
          </div>
          <div class="metric-row">
            <span class="lbl">Hacim Doluluk Oranı:</span>
            <span class="val-green">%${m.vol_util.toFixed(1)} (${m.total_gross_vol_m3.toFixed(2)} / ${m.container.vol_m3.toFixed(1)} m³)</span>
          </div>
          <div class="metric-row">
            <span class="lbl">Zemin Alanı Kullanımı:</span>
            <span class="val-green">%${m.floor_util.toFixed(1)} (${m.floor_used_m2.toFixed(2)} / ${m.floor_total_m2.toFixed(2)} m²)</span>
          </div>
          <div class="metric-row">
            <span class="lbl">Toplam Ağırlık (Brüt):</span>
            <span class="val-sky">${Math.round(m.total_gross_kg).toLocaleString('tr-TR')} kg (Net ${Math.round(m.total_net_kg)} + Dara ${Math.round(m.total_tare_kg)})</span>
          </div>
          <div class="metric-row">
            <span class="lbl">Ağırlık Merkezi (CoG):</span>
            <span class="val">X: ${m.cog.x_cm} cm • Z: ${m.cog.z_cm} cm (${esc(m.stability)})</span>
          </div>

          <div class="clearance-list">
            <div class="clearance-title">Kalan Boşluk Analizi:</div>
            <div class="clearance-item"><span>• Ön / Arka Boşluk:</span><strong>${Math.round(m.clearance.front_back_cm)} cm</strong></div>
            <div class="clearance-item"><span>• Sol Yan Boşluk (Sağa Yaslı):</span><strong>${Math.round(m.clearance.side_cm)} cm</strong></div>
            <div class="clearance-item"><span>• Tavan Boşluğu:</span><strong>${Math.round(m.clearance.roof_cm)} cm</strong></div>
          </div>

          <div class="warn-box">${esc(m.clearance.double_stack_note)}</div>
        </div>

        <div class="panel">
          <div class="plan-title">ÜSTTEN GÖRÜNÜM (2D İNTERAKTİF YERLEŞİM PLANI)</div>
          ${svgPlan}
        </div>
      </div>
    </section>

    <!-- Below Visuals: Step-by-step Loading Instructions -->
    <section class="panel">
      <div class="section-h">
        <span>📋 ADIM ADIM YÜKLEME TALİMATI (Arkadan Öne • Sağ Duvara Yaslı • 0 cm Ara Boşluk)</span>
        <span style="font-size:11.5px;color:#94a3b8;font-weight:600">Tamamlanan adımları işaretleyebilirsiniz</span>
      </div>
      <div class="steps-list">
        ${instructionRows}
      </div>
    </section>

    <!-- Below Visuals: Individual Pallet Dimensions Table -->
    <section class="panel">
      <div class="section-h">
        <span>📐 TEK TEK PALET ÖLÇÜLERİ &amp; AĞIRLIK ENVANTERİ</span>
        <span style="font-size:11.5px;color:#94a3b8;font-weight:600">Satıra tıklayarak 2D planda paleti vurgulayın</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Sıra</th>
              <th>Konum / Slot</th>
              <th>Palet Yönü</th>
              <th>Ekipman</th>
              <th>Palet Ölçüsü (U × G × Y)</th>
              <th>Tavan Boşluğu</th>
              <th>Net / Dara / Brüt</th>
              <th>Hacim</th>
            </tr>
          </thead>
          <tbody>
            ${palletRows}
          </tbody>
        </table>
      </div>
    </section>
  </div>

  <script>
    (function () {
      function highlightSlot(slotId) {
        document.querySelectorAll('[data-slot]').forEach(function (el) {
          el.classList.toggle('active', el.getAttribute('data-slot') === String(slotId));
        });
      }
      document.querySelectorAll('[data-slot]').forEach(function (el) {
        el.addEventListener('click', function () {
          highlightSlot(el.getAttribute('data-slot'));
        });
      });
      var copyBtn = document.getElementById('copyBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          var summary = ${JSON.stringify(
            `PORT PILATES — ${m.container.name}\nToplam: ${m.occupied.length} Palet / ${m.inside_boxes} Ekipman | Brüt: ${Math.round(m.total_gross_kg)} kg | Hacim: %${m.vol_util.toFixed(1)}\n` +
              m.occupied
                .map(
                  (p, i) =>
                    `${i + 1}. #${p.slot_idx + 1} ${p.label}: ${p.box_count} adet | ${Math.round(p.pallet_l_cm)}×${Math.round(p.pallet_w_cm)}×${Math.round(p.total_h_cm)} cm | ${Math.round(p.gross_kg)} kg`,
                )
                .join('\n'),
          )};
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(summary).then(function () {
              copyBtn.textContent = '✓ Kopyalandı!';
              setTimeout(function () { copyBtn.textContent = '📋 Yükleme Planını Kopyala'; }, 2000);
            });
          }
        });
      }
    })();
  </script>
</body>
</html>`;
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadDataUrl(filename: string, dataUrl: string): void {
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
