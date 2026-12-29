import type { MetricsSnapshot } from './types';

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getLayoutStats(m: MetricsSnapshot) {
  const L = Math.round(m.container.length_cm);
  const W = Math.round(m.container.width_cm);
  const H = Math.round(m.container.height_cm);
  const pL = Math.round(m.pallet_l_cm);
  const pW = Math.round(m.pallet_w_cm);
  const boxH = Math.round(m.box_h_cm || 50);
  const maxPerPallet = m.max_stack || (m.allow_200cm ? 4 : 3);
  const maxStackH = maxPerPallet * boxH;
  const maxTotalH = maxStackH + 15;
  const cols = m.nx || Math.max(1, Math.floor(L / Math.max(1, pL)));
  const rows = m.ny || Math.max(1, Math.floor(W / Math.max(1, pW)));
  const totalSlots = m.slots.length;
  const maxBoxes = totalSlots * maxPerPallet;

  const usedLenCm = Math.min(L, cols * pL);
  const remLenCm = Math.round(m.clearance.front_back_cm);
  const remWidthCm = Math.round(m.clearance.side_cm);
  const roofGapCm = Math.round(m.clearance.roof_cm);

  const totalFloorM2 = m.floor_total_m2 || (L * W) / 10000;
  const usedFloorM2 = m.floor_used_m2 || (m.occupied.length * pL * pW) / 10000;
  const totalVolM3 = m.container.vol_m3 || (L * W * H) / 1_000_000;
  const usedVolM3 = m.total_gross_vol_m3 || m.occupied.reduce((acc, p) => acc + p.gross_vol_m3, 0);

  return {
    L,
    W,
    H,
    pL,
    pW,
    boxH,
    maxPerPallet,
    maxStackH,
    maxTotalH,
    cols,
    rows,
    totalSlots,
    maxBoxes,
    usedLenCm,
    remLenCm,
    remWidthCm,
    roofGapCm,
    totalFloorM2,
    usedFloorM2,
    totalVolM3,
    usedVolM3,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawDimArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color = '#bae6fd',
): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 9;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Arrow head 1
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + head * Math.cos(angle - 0.4), y1 + head * Math.sin(angle - 0.4));
  ctx.lineTo(x1 + head * Math.cos(angle + 0.4), y1 + head * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();

  // Arrow head 2
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(angle - 0.4), y2 - head * Math.sin(angle - 0.4));
  ctx.lineTo(x2 - head * Math.cos(angle + 0.4), y2 - head * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a crisp, dynamic isometric cutaway container/truck visualization matching the
 * reference blueprint style: corrugated steel shell cut open, real occupied pallets & stacked
 * cartons placed inside at their exact coordinates, plus engineering dimension callouts!
 */
export function drawIsometricCutawayScene(
  ctx: CanvasRenderingContext2D,
  m: MetricsSnapshot,
  areaX: number,
  areaY: number,
  areaW: number,
  areaH: number,
): void {
  const st = getLayoutStats(m);
  const L = m.container.length_cm;
  const W = m.container.width_cm;
  const H = m.container.height_cm;

  // Isometric projection vectors tuned for both 20' and 40'/13.6m vehicles
  const cosL = 0.86;
  const sinL = 0.31;
  const cosW = 0.78;
  const sinW = 0.42;

  // Fit bounding box inside areaX..areaX+areaW, areaY..areaY+areaH with callout margins
  const rawSpanX = L * cosL + W * cosW;
  const rawSpanY = L * sinL + W * sinW + H;
  const scale = Math.min((areaW * 0.68) / rawSpanX, (areaH * 0.66) / rawSpanY);

  // Origin (x=0 back-right-bottom corner of container interior), vertically centered
  const ox = areaX + areaW * 0.5 + (W * cosW - L * cosL) * scale * 0.45 - 10;
  const oy = areaY + areaH * 0.48 + (H * 0.52 - (L * sinL + W * sinW) * 0.48) * scale;

  // Project container coordinates:
  // u = 0..L (back wall to rear door, going down-right)
  // v = 0..W (right wall to left wall, going down-left)
  // y = 0..H (floor to roof, going up)
  const proj = (u: number, v: number, y: number): [number, number] => [
    ox + (u * cosL - v * cosW) * scale,
    oy + (u * sinL + v * sinW - y) * scale,
  ];

  const poly = (pts: Array<[number, number]>, fill: string, stroke?: string, lw = 1.2) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  // Floor shadow glow
  const f0 = proj(0, 0, 0);
  const f1 = proj(L, 0, 0);
  const f2 = proj(L, W, 0);
  const f3 = proj(0, W, 0);

  // 1. Container Back-Right Wall (v=0, u=0..L, y=0..H) — Corrugated steel interior
  poly([proj(0, 0, 0), proj(L, 0, 0), proj(L, 0, H), proj(0, 0, H)], '#1c3b61', '#3b6a9c', 1.6);
  const ribStep = Math.max(22, L / 24);
  ctx.strokeStyle = 'rgba(148, 197, 240, 0.16)';
  ctx.lineWidth = 1.2;
  for (let u = ribStep; u < L; u += ribStep) {
    const [x1, y1] = proj(u, 0, 4);
    const [x2, y2] = proj(u, 0, H - 4);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // 2. Container Back Wall (u=0, v=0..W, y=0..H)
  poly([proj(0, 0, 0), proj(0, W, 0), proj(0, W, H), proj(0, 0, H)], '#142d4c', '#3b6a9c', 1.6);

  // 3. Container Floor Deck + Subtle Grid
  poly([f0, f1, f2, f3], '#394658', '#64748b', 1.8);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  for (let u = 0; u <= L; u += Math.max(60, L / 6)) {
    const [ax, ay] = proj(u, 0, 0);
    const [bx, by] = proj(u, W, 0);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }

  // Helper to draw a 3D isometric box [u0..u1, v0..v1, y0..y1]
  const drawIsoBox = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    y0: number,
    y1: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    strokeCol: string,
  ) => {
    // Top face (y1)
    poly([proj(u0, v0, y1), proj(u1, v0, y1), proj(u1, v1, y1), proj(u0, v1, y1)], topCol, strokeCol, 0.9);
    // Front-left visible face (v = v1)
    poly([proj(u0, v1, y0), proj(u1, v1, y0), proj(u1, v1, y1), proj(u0, v1, y1)], leftCol, strokeCol, 0.9);
    // Front-right visible face (u = u1)
    poly([proj(u1, v0, y0), proj(u1, v1, y0), proj(u1, v1, y1), proj(u1, v0, y1)], rightCol, strokeCol, 0.9);
  };

  // 4. Render Occupied Pallets & Stacked Cartons in Painter's Order (u ascending, v ascending)
  const sorted = [...m.occupied].sort((a, b) => a.row - b.row || a.col - b.col);
  for (const p of sorted) {
    const u0 = Math.max(0, p.x * 100 + L / 2 - p.pallet_l_cm / 2);
    const u1 = u0 + p.pallet_l_cm;
    const v0 = Math.max(0, p.z * 100 + W / 2 - p.pallet_w_cm / 2);
    const v1 = v0 + p.pallet_w_cm;

    // Wooden Euro Pallet base (15 cm) with realistic forklift fork pockets
    drawIsoBox(u0, u1, v0, v1, 0, 15, '#c69963', '#8c6239', '#a67846', '#5c3d1e');
    // Dark fork pocket openings on front-left & front-right faces of EUR pallet
    const uMid = (u0 + u1) / 2;
    const uQ1 = u0 + (u1 - u0) * 0.16;
    const uQ2 = u0 + (u1 - u0) * 0.44;
    const uQ3 = u0 + (u1 - u0) * 0.56;
    const uQ4 = u0 + (u1 - u0) * 0.84;
    poly([proj(uQ1, v1, 2), proj(uQ2, v1, 2), proj(uQ2, v1, 11), proj(uQ1, v1, 11)], '#3b2410');
    poly([proj(uQ3, v1, 2), proj(uQ4, v1, 2), proj(uQ4, v1, 11), proj(uQ3, v1, 11)], '#3b2410');
    const vQ1 = v0 + (v1 - v0) * 0.18;
    const vQ2 = v0 + (v1 - v0) * 0.44;
    const vQ3 = v0 + (v1 - v0) * 0.56;
    const vQ4 = v0 + (v1 - v0) * 0.82;
    poly([proj(u1, vQ1, 2), proj(u1, vQ2, 2), proj(u1, vQ2, 11), proj(u1, vQ1, 11)], '#4a2e14');
    poly([proj(u1, vQ3, 2), proj(u1, vQ4, 2), proj(u1, vQ4, 11), proj(u1, vQ3, 11)], '#4a2e14');

    // Stacked cardboard cartons (box_count layers, each box_h_cm tall)
    for (let b = 0; b < p.box_count; b++) {
      const y0 = 15 + b * st.boxH;
      const y1 = y0 + st.boxH - 1.2;
      const isOverRoof = y1 > H;
      drawIsoBox(
        u0 + 1.5,
        u1 - 1.5,
        v0 + 1.5,
        v1 - 1.5,
        y0,
        y1,
        isOverRoof ? '#fca5a5' : '#e2be8f',
        isOverRoof ? '#dc2626' : '#b78954',
        isOverRoof ? '#ef4444' : '#cfa06b',
        isOverRoof ? '#7f1d1d' : '#78552d',
      );
      // Packaging polypropylene strapping bands across side faces
      const strapU1 = u0 + (u1 - u0) * 0.24;
      const strapU2 = u0 + (u1 - u0) * 0.76;
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.32)';
      ctx.lineWidth = 1.4;
      for (const su of [strapU1, strapU2]) {
        const [s1x, s1y] = proj(su, v1 - 1.5, y0);
        const [s2x, s2y] = proj(su, v1 - 1.5, y1);
        ctx.beginPath(); ctx.moveTo(s1x, s1y); ctx.lineTo(s2x, s2y); ctx.stroke();
      }
      // Top carton tape stripe & numbered slot badge (#1, #2...) matching loading sequence
      if (b === p.box_count - 1) {
        const vm = (v0 + v1) / 2;
        const [tx1, ty1] = proj(u0 + 3, vm, y1);
        const [tx2, ty2] = proj(u1 - 3, vm, y1);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(tx1, ty1); ctx.lineTo(tx2, ty2); ctx.stroke();

        const [bx, by] = proj(uMid, vm, y1);
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
        ctx.strokeStyle = isOverRoof ? '#f87171' : '#38bdf8';
        ctx.lineWidth = 1.4;
        drawRoundedRect(ctx, bx - 22, by - 11, 44, 21, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 11px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`#${p.slot_idx + 1} (${p.box_count}x)`, bx, by);
        ctx.restore();
      }
    }
  }

  // 5. Cutaway Roof Strip & Structural Steel Frame
  poly(
    [proj(0, 0, H), proj(L, 0, H), proj(L, W * 0.24, H), proj(0, W * 0.24, H)],
    'rgba(45, 92, 146, 0.92)',
    '#7dd3fc',
    1.5,
  );
  // Front-bottom rail & corner posts
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 3;
  const frameEdges: Array<[[number, number], [number, number]]> = [
    [proj(0, W, 0), proj(0, W, H)],
    [proj(L, W, 0), proj(L, W, H)],
    [proj(L, 0, 0), proj(L, 0, H)],
    [proj(0, W, 0), proj(L, W, 0)],
    [proj(L, 0, 0), proj(L, W, 0)],
    [proj(L, 0, H), proj(L, W, H)],
  ];
  for (const [pA, pB] of frameEdges) {
    ctx.beginPath(); ctx.moveTo(pA[0], pA[1]); ctx.lineTo(pB[0], pB[1]); ctx.stroke();
  }

  // 6. Technical Dimension Lines & Callouts (Matching Reference Image!)
  // Top-Left: İç Uzunluk
  const [ul1x, ul1y] = proj(0, 0, H + 34);
  const [ul2x, ul2y] = proj(L, 0, H + 34);
  drawDimArrow(ctx, ul1x, ul1y, ul2x, ul2y, '#93c5fd');
  ctx.save();
  ctx.translate((ul1x + ul2x) / 2, (ul1y + ul2y) / 2 - 12);
  ctx.rotate(Math.atan2(ul2y - ul1y, ul2x - ul1x));
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 18px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`İç Uzunluk: ${st.L} cm`, 0, 0);
  ctx.restore();

  // Top-Back: İç Genişlik (always upright left-to-right)
  const [uw1x, uw1y] = proj(0, 0, H + 34);
  const [uw2x, uw2y] = proj(0, W, H + 34);
  drawDimArrow(ctx, uw1x, uw1y, uw2x, uw2y, '#93c5fd');
  ctx.save();
  ctx.translate((uw1x + uw2x) / 2, (uw1y + uw2y) / 2 - 14);
  let wAngle = Math.atan2(uw2y - uw1y, uw2x - uw1x);
  if (wAngle > Math.PI / 2) wAngle -= Math.PI;
  if (wAngle < -Math.PI / 2) wAngle += Math.PI;
  ctx.rotate(wAngle);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 17px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`İç Genişlik: ${st.W} cm`, 0, 0);
  ctx.restore();

  // Right Vertical: İç Yükseklik
  const [rh1x, rh1y] = proj(L + 26, 0, 0);
  const [rh2x, rh2y] = proj(L + 26, 0, H);
  drawDimArrow(ctx, rh1x, rh1y, rh2x, rh2y, '#93c5fd');
  ctx.save();
  ctx.translate(rh1x + 22, (rh1y + rh2y) / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 17px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`İç Yükseklik: ${st.H} cm`, 0, 0);
  ctx.restore();

  // Left Vertical: Ürün Yüksekliği
  const activeProdH = Math.round(m.max_h_cm > 15 ? m.max_h_cm - 15 : st.maxStackH);
  const activeLayers = Math.max(1, Math.round(activeProdH / Math.max(1, st.boxH)));
  const [lh1x, lh1y] = proj(0, W + 36, 15);
  const [lh2x, lh2y] = proj(0, W + 36, 15 + activeProdH);
  drawDimArrow(ctx, lh1x, lh1y, lh2x, lh2y, '#fbbf24');
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 16px Inter, system-ui, sans-serif';
  ctx.fillText(`Ürün Yüksekliği: ${activeProdH} cm`, lh1x - 14, (lh1y + lh2y) / 2 - 4);
  ctx.fillStyle = '#fde68a';
  ctx.font = '600 14px Inter, system-ui, sans-serif';
  ctx.fillText(`(${activeLayers} × ${st.boxH} cm Koli)`, lh1x - 14, (lh1y + lh2y) / 2 + 16);

  // Bottom Callouts: Pallet dimensions & Matrix
  const [botX, botY] = proj(L * 0.45, W, 0);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 16px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Palet Ölçüleri: ${st.pL} × ${st.pW} × ${Math.round(m.max_h_cm || st.maxTotalH)} cm (${st.maxPerPallet}'li İstif)`,
    areaX + 26,
    areaY + areaH - 36,
  );
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '700 15px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${st.rows} Sıra × ${st.cols} Sütun = ${st.totalSlots} Palet (${m.occupied.length} Dolu)`,
    areaX + areaW - 26,
    areaY + areaH - 36,
  );
  void botX;
  void botY;
}

function buildIsometricDataUrl(m: MetricsSnapshot): string {
  const c = document.createElement('canvas');
  c.width = 1180;
  c.height = 700;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createRadialGradient(590, 280, 40, 590, 350, 680);
  bg.addColorStop(0, '#0f2744');
  bg.addColorStop(0.6, '#071426');
  bg.addColorStop(1, '#040b16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Technical grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x < c.width; x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, c.height); ctx.stroke();
  }
  for (let y = 0; y < c.height; y += 48) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(c.width, y); ctx.stroke();
  }

  drawIsometricCutawayScene(ctx, m, 10, 10, c.width - 20, c.height - 20);
  return c.toDataURL('image/png');
}

function buildTopDownSvg(m: MetricsSnapshot): string {
  const st = getLayoutStats(m);
  const L = m.container.length_cm;
  const W = m.container.width_cm;
  const svgW = 460;
  const svgH = 210;
  const padL = 52;
  const padR = 46;
  const padT = 32;
  const padB = 34;
  const boxW = svgW - padL - padR;
  const boxH = svgH - padT - padB;
  const scaleX = boxW / L;
  const scaleY = boxH / W;

  let rects = '';
  for (const s of m.slots) {
    const cnt = m.slot_contents[s.slot_idx] || 0;
    const xStartCm = s.x * 100 + L / 2 - m.pallet_l_cm / 2;
    const zStartCm = s.z * 100 + W / 2 - m.pallet_w_cm / 2;
    const rx = padL + xStartCm * scaleX;
    const ry = padT + zStartCm * scaleY;
    const rw = m.pallet_l_cm * scaleX;
    const rh = m.pallet_w_cm * scaleY;

    const fill = cnt > 0 ? 'url(#cartonGrad)' : 'rgba(15, 23, 42, 0.55)';
    const stroke = cnt > 0 ? '#f59e0b' : 'rgba(148, 163, 184, 0.32)';
    const dash = cnt > 0 ? '' : 'stroke-dasharray="4 3"';

    rects += `
      <g class="svg-slot" data-slot="${s.slot_idx}" style="cursor:pointer">
        <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${Math.max(4, rw - 1).toFixed(1)}" height="${Math.max(4, rh - 1).toFixed(1)}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${cnt > 0 ? 1.5 : 1}" ${dash} />
        ${
          rw > 26 && rh > 18
            ? `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 - 3).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#1c1917' : '#64748b'}" font-size="9.5" font-weight="800">${st.pL} × ${st.pW} cm</text>
               <text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 9).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#44403c' : '#475569'}" font-size="8" font-weight="700">#${s.slot_idx + 1} • ${cnt > 0 ? `${cnt} adet` : 'Boş'}</text>`
            : `<text x="${(rx + rw / 2).toFixed(1)}" y="${(ry + rh / 2 + 3).toFixed(1)}" text-anchor="middle" fill="${cnt > 0 ? '#1c1917' : '#64748b'}" font-size="7.5" font-weight="800">${s.slot_idx + 1}</text>`
        }
      </g>
    `;
  }

  let cogSvg = '';
  if (m.occupied.length > 0) {
    const cx = padL + (m.cog.x * 100 + L / 2) * scaleX;
    const cy = padT + (m.cog.z * 100 + W / 2) * scaleY;
    cogSvg = `
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="rgba(244,63,94,0.28)" stroke="#f43f5e" stroke-width="1.5"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="#f43f5e" stroke="#fff" stroke-width="1.5"/>
    `;
  }

  const usedW = st.usedLenCm * scaleX;

  return `
  <svg viewBox="0 0 ${svgW} ${svgH}" class="plan-svg" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="cartonGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e5c190"/>
        <stop offset="100%" stop-color="#b98a55"/>
      </linearGradient>
    </defs>
    <rect x="${padL}" y="${padT}" width="${boxW}" height="${boxH}" rx="4" fill="#0b1526" stroke="#38bdf8" stroke-width="1.8"/>
    ${rects}
    ${cogSvg}
    <line x1="${padL}" y1="15" x2="${padL + boxW}" y2="15" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${padL}" y1="10" x2="${padL}" y2="20" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${padL + boxW}" y1="10" x2="${padL + boxW}" y2="20" stroke="#7dd3fc" stroke-width="1.2"/>
    <rect x="${padL + boxW / 2 - 32}" y="6" width="64" height="17" rx="4" fill="#0b182c"/>
    <text x="${padL + boxW / 2}" y="18" text-anchor="middle" fill="#e0f2fe" font-size="10.5" font-weight="800">${st.L} cm</text>
    <line x1="${padL}" y1="${svgH - 18}" x2="${padL + usedW}" y2="${svgH - 18}" stroke="#38bdf8" stroke-width="1.2"/>
    <text x="${padL + usedW / 2}" y="${svgH - 6}" text-anchor="middle" fill="#bae6fd" font-size="9.5" font-weight="700">${st.usedLenCm} cm</text>
    ${
      st.remLenCm > 0
        ? `<line x1="${padL + usedW}" y1="${svgH - 18}" x2="${padL + boxW}" y2="${svgH - 18}" stroke="#fbbf24" stroke-width="1.2" stroke-dasharray="3 2"/>
           <text x="${padL + usedW + (boxW - usedW) / 2}" y="${svgH - 6}" text-anchor="middle" fill="#fbbf24" font-size="9" font-weight="700">Kalan: ${st.remLenCm} cm</text>`
        : ''
    }
    <line x1="${svgW - 20}" y1="${padT}" x2="${svgW - 20}" y2="${padT + boxH}" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${svgW - 25}" y1="${padT}" x2="${svgW - 15}" y2="${padT}" stroke="#7dd3fc" stroke-width="1.2"/>
    <line x1="${svgW - 25}" y1="${padT + boxH}" x2="${svgW - 15}" y2="${padT + boxH}" stroke="#7dd3fc" stroke-width="1.2"/>
    <text x="${svgW - 9}" y="${padT + boxH / 2}" text-anchor="middle" fill="#e0f2fe" font-size="10" font-weight="800" transform="rotate(-90 ${svgW - 9} ${padT + boxH / 2})">${st.W} cm</text>
    <text x="24" y="${padT + boxH / 2}" text-anchor="middle" fill="#94a3b8" font-size="9" font-weight="700" transform="rotate(-90 24 ${padT + boxH / 2})">${st.rows}×${st.pW} cm</text>
  </svg>`;
}

export function generateInteractiveReportHtml(m: MetricsSnapshot, snapshotDataUrl: string): string {
  const st = getLayoutStats(m);
  const nowStr = new Date().toLocaleString('tr-TR');
  const isoUrl = buildIsometricDataUrl(m);
  const orientText =
    m.orientation === 'crosswise_90'
      ? `Enine 90° (${Math.round(m.box_w_cm)} × ${Math.round(m.box_l_cm)} cm)`
      : `Boyuna (${Math.round(m.box_l_cm)} × ${Math.round(m.box_w_cm)} cm)`;
  const accessText =
    m.access_mode === 'tenteli'
      ? 'Tenteli (Yandan & Arkadan)'
      : m.access_mode === 'open'
        ? 'Açık Kasa (Yandan & Üstten)'
        : 'Kapalı Kasa (Arkadan)';
  const svgPlan = buildTopDownSvg(m);
  const canDoubleStack = st.roofGapCm >= st.maxStackH;

  const instructionRows =
    m.loading_steps.length === 0
      ? '<div class="empty-note">Araçta yüklü palet bulunmuyor.</div>'
      : m.loading_steps
          .map(
            (stStep) => `
          <label class="step-row" data-slot="${stStep.slot_idx}">
            <input type="checkbox" class="step-check" />
            <span class="step-badge">ADIM ${stStep.step_no}</span>
            <div class="step-body">
              <div class="step-main">${esc(stStep.instruction)}</div>
              <div class="step-meta">Ölçü: <strong>${esc(stStep.dims_text)}</strong> • Brüt: <strong>${Math.round(stStep.gross_kg)} kg</strong> • Ekipman: <strong>${stStep.box_count} adet</strong></div>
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
<title>${esc(m.container.name)} — Palet Yükleme Simülasyonu Raporu</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background:
      linear-gradient(rgba(56, 189, 248, 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(56, 189, 248, 0.04) 1px, transparent 1px),
      radial-gradient(circle at 35% 15%, #0e2440 0%, #071426 55%, #040b16 100%);
    background-size: 48px 48px, 48px 48px, 100% 100%;
    color: #f1f5f9;
    min-height: 100vh;
    padding: 20px 24px 36px;
    font-variant-numeric: tabular-nums;
  }
  .report-shell { max-width: 1420px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
  .poster-header { text-align: center; padding: 6px 0 14px; border-bottom: 1px solid rgba(125, 211, 252, 0.22); }
  .poster-header h1 { font-size: 27px; font-weight: 900; letter-spacing: 0.04em; color: #f8fafc; text-transform: uppercase; }
  .poster-header .subtitle { font-size: 13px; color: #94a3b8; margin-top: 4px; }
  .toolbar { display: flex; justify-content: center; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
  .btn { padding: 7px 13px; border-radius: 9px; border: 1px solid rgba(56, 189, 248, 0.4); background: rgba(14, 165, 233, 0.14); color: #e0f2fe; font-weight: 700; font-size: 12px; cursor: pointer; }
  .btn:hover, .btn.active { background: rgba(14, 165, 233, 0.34); }
  .btn-gold { background: linear-gradient(90deg, #f59e0b, #d97706); color: #020617; border-color: #fbbf24; }
  .hero-grid { display: grid; grid-template-columns: 1.62fr 1fr; gap: 18px; align-items: stretch; }
  @media (max-width: 1024px) { .hero-grid { grid-template-columns: 1fr; } }
  .stage-card {
    background: linear-gradient(155deg, rgba(14, 29, 52, 0.86), rgba(6, 14, 28, 0.94));
    border: 1px solid rgba(125, 211, 252, 0.28);
    border-radius: 16px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-shadow: 0 22px 50px rgba(0, 0, 0, 0.45);
  }
  .stage-top-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  .view-switch { display: flex; gap: 6px; }
  .dim-tag { padding: 5px 11px; border-radius: 8px; background: rgba(15, 34, 62, 0.85); border: 1px solid rgba(56, 189, 248, 0.4); color: #e0f2fe; font-size: 12px; font-weight: 700; }
  .stage-visual-wrap { position: relative; flex: 1; min-height: 410px; border-radius: 12px; overflow: hidden; border: 1px solid rgba(56, 189, 248, 0.26); background: #060e1d; display: flex; align-items: center; justify-content: center; }
  .stage-visual-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .stage-dims-bottom { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 6px; border-top: 1px solid rgba(148, 163, 184, 0.16); font-size: 12px; color: #cbd5e1; }
  .sidebar-shell { background: linear-gradient(170deg, rgba(17, 32, 56, 0.92), rgba(8, 16, 30, 0.96)); border: 1px solid rgba(148, 163, 184, 0.3); border-radius: 16px; padding: 15px; display: flex; flex-direction: column; gap: 10px; }
  .sidebar-title { text-align: center; font-size: 13.5px; font-weight: 900; letter-spacing: 0.06em; color: #e2e8f0; padding-bottom: 8px; border-bottom: 1px solid rgba(148, 163, 184, 0.24); }
  .info-card { background: rgba(10, 21, 39, 0.72); border: 1px solid rgba(148, 163, 184, 0.22); border-radius: 11px; padding: 10px 12px; }
  .card-h { font-size: 11px; font-weight: 800; letter-spacing: 0.05em; color: #7dd3fc; text-transform: uppercase; margin-bottom: 4px; }
  .cap-big { font-size: 21px; font-weight: 900; color: #fbbf24; }
  .card-sub { font-size: 11.8px; color: #cbd5e1; margin-top: 2px; line-height: 1.42; }
  .bar-row { margin-top: 6px; }
  .bar-top { display: flex; justify-content: space-between; font-size: 11.8px; font-weight: 700; color: #e2e8f0; margin-bottom: 3px; }
  .bar-track { height: 7px; border-radius: 999px; background: rgba(30, 41, 59, 0.9); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #0ea5e9, #38bdf8); }
  .bar-meta { font-size: 10.8px; color: #94a3b8; margin-top: 2px; }
  .notes-list { list-style: none; display: flex; flex-direction: column; gap: 3px; font-size: 11.2px; color: #cbd5e1; line-height: 1.4; }
  .notes-list li::before { content: "• "; color: #38bdf8; font-weight: 900; }
  .plan-box { background: rgba(8, 17, 32, 0.88); border: 1px solid rgba(56, 189, 248, 0.28); border-radius: 11px; padding: 9px 9px 5px; }
  .plan-title { text-align: center; font-size: 11px; font-weight: 800; letter-spacing: 0.05em; color: #e2e8f0; margin-bottom: 5px; }
  .plan-svg { width: 100%; height: auto; display: block; }
  .svg-slot.active rect { stroke: #38bdf8 !important; stroke-width: 2.8 !important; }
  .panel { background: linear-gradient(160deg, rgba(17, 32, 56, 0.88), rgba(8, 16, 30, 0.95)); border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 16px; padding: 18px; }
  .section-h { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13.5px; font-weight: 800; color: #e0f2fe; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid rgba(148, 163, 184, 0.2); }
  .steps-list { display: flex; flex-direction: column; gap: 8px; }
  .step-row { display: flex; align-items: flex-start; gap: 12px; padding: 10px 13px; border-radius: 10px; background: rgba(10, 21, 39, 0.72); border: 1px solid rgba(148, 163, 184, 0.18); cursor: pointer; }
  .step-row:hover, .step-row.active { border-color: rgba(56, 189, 248, 0.65); background: rgba(14, 165, 233, 0.12); }
  .step-check { margin-top: 3px; width: 16px; height: 16px; accent-color: #22c55e; }
  .step-badge { padding: 3px 9px; border-radius: 6px; background: rgba(56, 189, 248, 0.18); color: #7dd3fc; font-size: 11px; font-weight: 800; white-space: nowrap; }
  .step-main { font-size: 12.8px; font-weight: 700; color: #f8fafc; }
  .step-meta { font-size: 11.2px; color: #94a3b8; margin-top: 3px; }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.2px; }
  th { text-align: left; padding: 9px 11px; background: rgba(10, 21, 39, 0.9); color: #7dd3fc; font-size: 11px; text-transform: uppercase; border-bottom: 1px solid rgba(148, 163, 184, 0.25); }
  td { padding: 9px 11px; border-bottom: 1px solid rgba(148, 163, 184, 0.12); color: #e2e8f0; }
  tr.pallet-row { cursor: pointer; }
  tr.pallet-row:hover, tr.pallet-row.active { background: rgba(56, 189, 248, 0.14); }
  .pill-qty { padding: 2px 8px; border-radius: 999px; background: rgba(251, 191, 36, 0.18); color: #fde68a; font-weight: 800; font-size: 11px; }
  .empty-note { color: #94a3b8; padding: 14px; text-align: center; font-size: 13px; }
  @media (max-width: 680px) {
    body { padding: 12px 10px 28px; }
    .poster-header h1 { font-size: 17px; line-height: 1.25; }
    .poster-header .subtitle { font-size: 11px; }
    .stage-card, .sidebar-shell, .panel { padding: 12px; border-radius: 13px; }
    .stage-visual-wrap { min-height: 230px; }
    .step-row { padding: 10px; gap: 9px; }
    .step-check { width: 20px; height: 20px; flex-shrink: 0; }
    .step-main { font-size: 12px; }
    table { font-size: 11px; }
    th, td { padding: 7px 8px; white-space: nowrap; }
  }
  @media print { .toolbar, .view-switch { display: none !important; } body { background: #071426 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 10px; } }
</style>
</head>
<body>
  <div class="report-shell">
    <header class="poster-header">
      <h1>${esc(m.container.name)} PALET YÜKLEME SİMÜLASYONU</h1>
      <div class="subtitle">Akıllı 3D Yerleşim, Yük Analizi &amp; Hacim Optimizasyonu • ${esc(m.product_preset_name)} • ${esc(nowStr)}</div>
      <div class="toolbar">
        <button class="btn btn-gold" id="copyBtn">📋 Yükleme Planını Kopyala</button>
        <button class="btn" onclick="window.print()">🖨 Yazdır / PDF</button>
      </div>
    </header>

    <section class="hero-grid">
      <div class="stage-card">
        <div class="stage-top-bar">
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <span class="dim-tag">📦 Koli: ${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm</span>
            <span class="dim-tag">🚛 ${esc(accessText)}</span>
          </div>
          <div class="view-switch">
            <button class="btn active" id="btnViewIso">📐 Teknik Kesit</button>
            ${snapshotDataUrl ? '<button class="btn" id="btnView3D">🎥 3D Sahne</button>' : ''}
          </div>
        </div>

        <div class="stage-visual-wrap">
          <img id="stageMainImg" src="${isoUrl}" alt="Konteyner İçi Yükleme Görünümü" />
        </div>

        <div class="stage-dims-bottom">
          <div>Araç İç Ölçü: <strong>${st.L} × ${st.W} × ${st.H} cm</strong></div>
          <div>Palet: <strong>${st.pL} × ${st.pW} × ${Math.round(m.max_h_cm || st.maxTotalH)} cm</strong> (${st.maxPerPallet}'li İstif)</div>
          <div>Kalan Boşluk: <strong>Ön/Arka ${st.remLenCm} • Yan ${st.remWidthCm} • Tavan ${st.roofGapCm} cm</strong></div>
        </div>
      </div>

      <aside class="sidebar-shell">
        <div class="sidebar-title">YÜKLEME ANALİZİ &amp; OPTİMİZASYON</div>

        <div class="info-card">
          <div class="card-h">⚖ TOPLAM KAPASİTE</div>
          <div class="cap-big">${m.occupied.length} PALET (${m.inside_boxes} EKİPMAN)</div>
          <div class="card-sub">Maks. Kapasite: ${st.totalSlots} Palet (${st.maxBoxes} Ekipman) • Brüt: <strong>${Math.round(m.total_gross_kg)} kg</strong></div>
        </div>

        <div class="info-card">
          <div class="card-h">⊞ YERLEŞİM DÜZENİ</div>
          <div class="card-sub"><strong>${st.rows} × ${st.cols} Matris</strong> • ${esc(orientText)}</div>
          <div class="card-sub">Koli: <strong>${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm</strong> (${st.maxPerPallet}'li İstif)</div>
        </div>

        <div class="info-card">
          <div class="card-h">🧊 HACİM VE ALAN VERİMLİLİĞİ</div>
          <div class="bar-row">
            <div class="bar-top"><span>Zemin Alanı Kullanımı:</span><span>%${m.floor_util.toFixed(1)}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, m.floor_util).toFixed(1)}%"></div></div>
            <div class="bar-meta">${st.usedFloorM2.toFixed(2)} m² / ${st.totalFloorM2.toFixed(2)} m²</div>
          </div>
          <div class="bar-row">
            <div class="bar-top"><span>Hacim Doluluk Oranı:</span><span>%${m.vol_util.toFixed(1)}</span></div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, m.vol_util).toFixed(1)}%"></div></div>
            <div class="bar-meta">${st.usedVolM3.toFixed(2)} m³ / ${st.totalVolM3.toFixed(2)} m³</div>
          </div>
        </div>

        <div class="info-card">
          <div class="card-h">⤢ KALAN BOŞLUK ANALİZİ</div>
          <div class="card-sub">Ön-Arka Boşluk: <strong>${st.remLenCm} cm</strong> (Lashing / Sabitleme Toleransı)</div>
          <div class="card-sub">Yan Boşluk: <strong>${st.remWidthCm} cm</strong> (Sağa Yaslı • 0 cm Ara Boşluk)</div>
          <div class="card-sub">Tavan Boşluğu: <strong>${st.roofGapCm} cm</strong> (${canDoubleStack ? '2. Kat Müsait' : `Tek Kat: ${st.maxStackH} cm`})</div>
        </div>

        <div class="info-card">
          <div class="card-h">💡 AKILLI OPTİMİZASYON NOTU</div>
          <ul class="notes-list">
            <li>Her dolu palet maks. ${st.maxPerPallet} ekipman taşır (Yüklü: ${m.inside_boxes} / ${st.maxBoxes}).</li>
            <li>Paletler sağ duvara sıfır boşlukla yaslı, arkadan öne sıralanır.</li>
            <li>Ağırlık merkezi (CoG): X ${Math.round(m.cog.x * 100)} cm, Z ${Math.round(m.cog.z * 100)} cm.</li>
            <li>Boş alanlar için sabitleme (lashing) ve hava yastığı önerilir.</li>
          </ul>
        </div>

        <div class="plan-box">
          <div class="plan-title">ÜSTTEN GÖRÜNÜM (2D YERLEŞİM PLANI)</div>
          ${svgPlan}
        </div>
      </aside>
    </section>

    <section class="panel">
      <div class="section-h">
        <span>📋 ADIM ADIM SIRALI YÜKLEME TALİMATI (Arkadan Öne • Sağ Duvara Yaslı • 0 cm Ara Boşluk)</span>
        <span style="font-size:11.5px;color:#94a3b8;font-weight:600">Tamamlanan adımları işaretleyebilirsiniz</span>
      </div>
      <div class="steps-list">${instructionRows}</div>
    </section>

    <section class="panel">
      <div class="section-h">
        <span>📐 TEK TEK PALET ÖLÇÜLERİ &amp; AĞIRLIK ENVANTERİ</span>
        <span style="font-size:11.5px;color:#94a3b8;font-weight:600">Satıra tıklayarak 2D planda paleti vurgulayın</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Sıra</th><th>Konum / Slot</th><th>Palet Yönü</th><th>Ekipman</th>
              <th>Palet Ölçüsü (U × G × Y)</th><th>Tavan Boşluğu</th><th>Net / Dara / Brüt</th><th>Hacim</th>
            </tr>
          </thead>
          <tbody>${palletRows}</tbody>
        </table>
      </div>
    </section>
  </div>

  <script>
    (function () {
      var isoSrc = ${JSON.stringify(isoUrl)};
      var live3DSrc = ${JSON.stringify(snapshotDataUrl || '')};
      var imgEl = document.getElementById('stageMainImg');
      var bIso = document.getElementById('btnViewIso');
      var b3D = document.getElementById('btnView3D');
      if (bIso && imgEl) {
        bIso.addEventListener('click', function () {
          imgEl.src = isoSrc;
          bIso.classList.add('active');
          if (b3D) b3D.classList.remove('active');
        });
      }
      if (b3D && imgEl && live3DSrc) {
        b3D.addEventListener('click', function () {
          imgEl.src = live3DSrc;
          b3D.classList.add('active');
          if (bIso) bIso.classList.remove('active');
        });
      }
      function highlightSlot(slotId) {
        document.querySelectorAll('[data-slot]').forEach(function (el) {
          el.classList.toggle('active', el.getAttribute('data-slot') === String(slotId));
        });
      }
      document.querySelectorAll('[data-slot]').forEach(function (el) {
        el.addEventListener('click', function () { highlightSlot(el.getAttribute('data-slot')); });
      });
      var copyBtn = document.getElementById('copyBtn');
      if (copyBtn) {
        copyBtn.addEventListener('click', function () {
          var summary = ${JSON.stringify(
            `PORT PILATES — ${m.container.name}\nKoli: ${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm | Toplam: ${m.occupied.length} Palet / ${m.inside_boxes} Ekipman | Brüt: ${Math.round(m.total_gross_kg)} kg\n` +
              m.loading_steps.map((s) => `${s.step_no}. ${s.instruction}`).join('\n'),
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

/**
 * Renders the full 1920x1420 executive report poster canvas (isometric cutaway container view +
 * right analytics sidebar + 2D top-down blueprint + bottom step-by-step loading instructions).
 * Used for both high-res PNG and direct binary PDF downloads.
 */
async function buildReportPosterCanvas(m: MetricsSnapshot): Promise<HTMLCanvasElement> {
  const W = 1920;
  const H = 1420;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const st = getLayoutStats(m);

  // 1. Deep maritime navy radial background + technical grid
  const bgGrad = ctx.createRadialGradient(W * 0.35, H * 0.2, 60, W * 0.5, H * 0.5, W * 0.85);
  bgGrad.addColorStop(0, '#0f2744');
  bgGrad.addColorStop(0.55, '#071426');
  bgGrad.addColorStop(1, '#040a14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // 2. Centered Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 40px Inter, system-ui, sans-serif';
  ctx.fillText(`${m.container.name.toUpperCase()} PALET YÜKLEME SİMÜLASYONU`, W / 2, 60);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Akıllı 3D Yerleşim, Yük Analizi & Hacim Optimizasyonu • ${m.product_preset_name} (${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)} cm)`,
    W / 2,
    90,
  );

  ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(42, 112); ctx.lineTo(W - 42, 112); ctx.stroke();

  // 3. Left Stage: Dynamic Isometric Cutaway Container Inside View (matching reference!)
  const stageX = 42;
  const stageY = 132;
  const stageW = 1230;
  const stageH = 910;

  drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 18);
  ctx.fillStyle = 'rgba(9, 20, 38, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawIsometricCutawayScene(ctx, m, stageX + 8, stageY + 8, stageW - 16, stageH - 16);

  // 4. Right Sidebar: YÜKLEME ANALİZİ & OPTİMİZASYON
  const sbX = 1296;
  const sbY = 132;
  const sbW = 582;
  const sbH = 910;

  drawRoundedRect(ctx, sbX, sbY, sbW, sbH, 18);
  ctx.fillStyle = 'rgba(13, 27, 48, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '900 19px Inter, system-ui, sans-serif';
  ctx.fillText('YÜKLEME ANALİZİ & OPTİMİZASYON', sbX + sbW / 2, sbY + 34);

  let cy = sbY + 52;
  const cardX = sbX + 16;
  const cardW = sbW - 32;

  const drawCard = (h: number, title: string, drawBody: (y0: number) => void) => {
    drawRoundedRect(ctx, cardX, cy, cardW, h, 11);
    ctx.fillStyle = 'rgba(8, 18, 35, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 13.5px Inter, system-ui, sans-serif';
    ctx.fillText(title, cardX + 16, cy + 24);
    drawBody(cy + 46);
    cy += h + 11;
  };

  drawCard(94, 'TOPLAM KAPASİTE', (y0) => {
    ctx.fillStyle = '#fbbf24';
    ctx.font = '900 28px Inter, system-ui, sans-serif';
    ctx.fillText(`${m.occupied.length} PALET (${m.inside_boxes} EKİPMAN)`, cardX + 16, y0 + 6);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 14px Inter, system-ui, sans-serif';
    ctx.fillText(
      `Maks: ${st.totalSlots} Palet (${st.maxBoxes} Ekipman) • Brüt: ${Math.round(m.total_gross_kg)} kg`,
      cardX + 16,
      y0 + 30,
    );
  });

  drawCard(84, 'YERLEŞİM DÜZENİ', (y0) => {
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.fillText(`${st.rows} × ${st.cols} Matris (${m.orientation === 'crosswise_90' ? 'Enine 90°' : 'Boyuna'})`, cardX + 16, y0);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 14px Inter, system-ui, sans-serif';
    ctx.fillText(`Palet: ${st.pL} × ${st.pW} × ${Math.round(m.max_h_cm || st.maxTotalH)} cm • Koli: ${Math.round(m.box_l_cm)}×${Math.round(m.box_w_cm)}×${Math.round(m.box_h_cm)}`, cardX + 16, y0 + 23);
  });

  drawCard(132, 'HACİM VE ALAN VERİMLİLİĞİ', (y0) => {
    const barW = cardW - 32;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 14px Inter, system-ui, sans-serif';
    ctx.fillText('Zemin Alanı Kullanımı:', cardX + 16, y0);
    ctx.textAlign = 'right';
    ctx.fillText(`%${m.floor_util.toFixed(1)}`, cardX + cardW - 16, y0);
    ctx.textAlign = 'left';
    drawRoundedRect(ctx, cardX + 16, y0 + 8, barW, 8, 4);
    ctx.fillStyle = '#1e293b'; ctx.fill();
    drawRoundedRect(ctx, cardX + 16, y0 + 8, Math.max(8, (barW * Math.min(100, m.floor_util)) / 100), 8, 4);
    ctx.fillStyle = '#38bdf8'; ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12.5px Inter, system-ui, sans-serif';
    ctx.fillText(`${st.usedFloorM2.toFixed(2)} m² / ${st.totalFloorM2.toFixed(2)} m²`, cardX + 16, y0 + 30);

    const y2 = y0 + 52;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 14px Inter, system-ui, sans-serif';
    ctx.fillText('Hacim Doluluk Oranı:', cardX + 16, y2);
    ctx.textAlign = 'right';
    ctx.fillText(`%${m.vol_util.toFixed(1)}`, cardX + cardW - 16, y2);
    ctx.textAlign = 'left';
    drawRoundedRect(ctx, cardX + 16, y2 + 8, barW, 8, 4);
    ctx.fillStyle = '#1e293b'; ctx.fill();
    drawRoundedRect(ctx, cardX + 16, y2 + 8, Math.max(8, (barW * Math.min(100, m.vol_util)) / 100), 8, 4);
    ctx.fillStyle = '#0ea5e9'; ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12.5px Inter, system-ui, sans-serif';
    ctx.fillText(`${st.usedVolM3.toFixed(2)} m³ / ${st.totalVolM3.toFixed(2)} m³`, cardX + 16, y2 + 30);
  });

  drawCard(104, 'KALAN BOŞLUK ANALİZİ', (y0) => {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 13.5px Inter, system-ui, sans-serif';
    ctx.fillText(`Ön-Arka Boşluk: ${st.remLenCm} cm (Lashing / Sabitleme Toleransı)`, cardX + 16, y0);
    ctx.fillText(`Yan Boşluklar: ${st.remWidthCm} cm (Sağa Yaslı • 0 cm Ara Boşluk)`, cardX + 16, y0 + 21);
    ctx.fillText(`Tavan Boşluğu: ${st.roofGapCm} cm (${st.maxPerPallet}'li İstif: ${Math.round(m.max_h_cm || st.maxTotalH)} / ${st.H} cm)`, cardX + 16, y0 + 42);
  });

  drawCard(108, 'AKILLI OPTİMİZASYON NOTU', (y0) => {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 13px Inter, system-ui, sans-serif';
    ctx.fillText(`• Her dolu palet maks. ${st.maxPerPallet} ekipman taşır (Yüklü: ${m.inside_boxes} adet).`, cardX + 16, y0);
    ctx.fillText('• Paletler sağ duvara sıfır boşlukla yaslı, arkadan öne dizilir.', cardX + 16, y0 + 20);
    ctx.fillText(`• Ağırlık Merkezi (CoG): X ${Math.round(m.cog.x * 100)} cm, Z ${Math.round(m.cog.z * 100)} cm.`, cardX + 16, y0 + 40);
    ctx.fillText('• Boş alanlar için sabitleme (lashing) ve hava yastığı önerilir.', cardX + 16, y0 + 60);
  });

  // Card 6: ÜSTTEN GÖRÜNÜM (2D YERLEŞİM PLANI)
  const planH = sbY + sbH - cy - 14;
  drawRoundedRect(ctx, cardX, cy, cardW, planH, 11);
  ctx.fillStyle = 'rgba(7, 15, 28, 0.9)'; ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)'; ctx.lineWidth = 1.2; ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '800 14px Inter, system-ui, sans-serif';
  ctx.fillText('ÜSTTEN GÖRÜNÜM (2D YERLEŞİM PLANI)', cardX + cardW / 2, cy + 24);

  const bx = cardX + 46;
  const by = cy + 52;
  const bw = cardW - 92;
  const bh = planH - 86;
  const scX = bw / m.container.length_cm;
  const scY = bh / m.container.width_cm;

  drawRoundedRect(ctx, bx, by, bw, bh, 4);
  ctx.fillStyle = '#0b1526'; ctx.fill();
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.stroke();

  for (const s of m.slots) {
    const cnt = m.slot_contents[s.slot_idx] || 0;
    const xStart = s.x * 100 + m.container.length_cm / 2 - m.pallet_l_cm / 2;
    const zStart = s.z * 100 + m.container.width_cm / 2 - m.pallet_w_cm / 2;
    const rx = bx + xStart * scX;
    const ry = by + zStart * scY;
    const rw = m.pallet_l_cm * scX;
    const rh = m.pallet_w_cm * scY;

    drawRoundedRect(ctx, rx + 1, ry + 1, Math.max(4, rw - 2), Math.max(4, rh - 2), 3);
    ctx.fillStyle = cnt > 0 ? '#d8ad78' : 'rgba(15, 23, 42, 0.55)'; ctx.fill();
    ctx.strokeStyle = cnt > 0 ? '#f59e0b' : 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 1.4; ctx.stroke();

    if (rw > 34 && rh > 18) {
      ctx.fillStyle = cnt > 0 ? '#1c1917' : '#64748b';
      ctx.font = '800 11.5px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`#${s.slot_idx + 1} (${cnt}x)`, rx + rw / 2, ry + rh / 2 + 4);
    }
  }

  ctx.fillStyle = '#bae6fd';
  ctx.font = '700 13px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${st.L} cm`, bx + bw / 2, by - 8);
  ctx.fillText(`${st.usedLenCm} cm`, bx + (st.usedLenCm * scX) / 2, by + bh + 18);
  if (st.remLenCm > 0) {
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`Kalan: ${st.remLenCm} cm`, bx + st.usedLenCm * scX + (bw - st.usedLenCm * scX) / 2, by + bh + 18);
  }
  ctx.fillStyle = '#bae6fd';
  ctx.fillText(`${st.W} cm`, bx + bw + 24, by + bh / 2 + 4);

  // 5. Bottom Section: SIRALI ADIM ADIM YÜKLEME TALİMATI
  const instX = 42;
  const instY = 1064;
  const instW = W - 84;
  const instH = H - instY - 32;

  drawRoundedRect(ctx, instX, instY, instW, instH, 16);
  ctx.fillStyle = 'rgba(11, 23, 42, 0.92)'; ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)'; ctx.lineWidth = 1.4; ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '900 18px Inter, system-ui, sans-serif';
  ctx.fillText('ADIM ADIM SIRALI YÜKLEME TALİMATI (Arkadan Öne • Sağ Duvara Yaslı • 0 cm Ara Boşluk)', instX + 24, instY + 34);

  const steps = m.loading_steps.slice(0, 8);
  if (steps.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 16px Inter, system-ui, sans-serif';
    ctx.fillText('Araçta yüklü palet bulunmuyor.', instX + 24, instY + 76);
  } else {
    const colCount = steps.length > 4 ? 2 : 1;
    const colW = (instW - 64) / colCount;
    steps.forEach((step, idx) => {
      const col = colCount === 2 ? Math.floor(idx / 4) : 0;
      const row = colCount === 2 ? idx % 4 : idx;
      const sx = instX + 24 + col * (colW + 16);
      const sy = instY + 56 + row * 62;

      drawRoundedRect(ctx, sx, sy, colW, 52, 9);
      ctx.fillStyle = 'rgba(15, 31, 56, 0.85)'; ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)'; ctx.lineWidth = 1; ctx.stroke();

      drawRoundedRect(ctx, sx + 10, sy + 11, 78, 30, 6);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)'; ctx.fill();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`ADIM ${step.step_no}`, sx + 49, sy + 31);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      const line1 = `#${step.slot_idx + 1} ${step.label} — ${step.box_count} adet • ${step.dims_text} • ${Math.round(step.gross_kg)} kg`;
      ctx.fillText(line1, sx + 102, sy + 24);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 12.5px Inter, system-ui, sans-serif';
      const trimmed = step.instruction.length > 96 ? `${step.instruction.slice(0, 93)}...` : step.instruction;
      ctx.fillText(trimmed, sx + 102, sy + 43);
    });
  }

  return canvas;
}

export async function generateReportPosterPngDataUrl(
  m: MetricsSnapshot,
  _snapshotDataUrl: string,
): Promise<string> {
  const canvas = await buildReportPosterCanvas(m);
  return canvas.toDataURL('image/png');
}

/**
 * Generates a real, self-contained binary PDF 1.4 Blob (offline, zero external libraries)
 * embedding the 1920x1420 Ultra-HD technical poster + loading instructions.
 */
export async function generateReportPdfBlob(
  m: MetricsSnapshot,
  _snapshotDataUrl: string,
): Promise<Blob> {
  const canvas = await buildReportPosterCanvas(m);
  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const b64 = jpegDataUrl.split(',')[1] || '';
  const binStr = atob(b64);
  const imgBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) imgBytes[i] = binStr.charCodeAt(i);

  // Landscape A4-proportioned PDF page in points (842 x 622 pt matches 1920x1420 aspect ratio)
  const pageW = 842;
  const pageH = Math.round((canvas.height / canvas.width) * pageW);
  const enc = new TextEncoder();

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;
  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(byteLen);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  offsets.push(byteLen);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject (DCTDecode JPEG)
  offsets.push(byteLen);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`,
  );
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  // 5: Content stream drawing image full-page
  const contentStr = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(`5 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream\nendobj\n`);

  // Cross-reference table
  const xrefOffset = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: 'application/pdf' });
}

export function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob): void {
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
