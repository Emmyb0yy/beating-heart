// Live instruments, drawn on 2D canvases. The same drawers are used by the
// page and by the video capture, so both always show the same thing.

export const PAL = {
  paper: '#F2EEE6',
  paperDeep: '#E9E3D7',
  ink: '#1D1D1F',
  ink2: '#4A4642',
  ink3: '#8A837A',
  rule: '#CFC6B8',
  red: '#D62A2A',
  redDeep: '#9E1F1C',
  blue: '#2E4FA3',
  pink: '#F1B8B0',
  pinkFaint: '#F7DAD5',
  yellow: '#F2B705',
  muscle: '#B8453F',
  leaflet: '#EFE1CC',
  annulus: '#C9AE8B',
};
export const FONT = {
  display: '"Fraunces", Georgia, serif',
  sans: '"Inter Tight", "Helvetica Neue", Arial, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, Menlo, monospace',
};

// ---------- a rolling record of the simulation ----------
export function createRecorder(seconds = 12, dt = 0.004) {
  const N = Math.ceil(seconds / dt);
  const keys = ['t', 'ecg', 'pLV', 'pAO', 'pLA', 'pRV', 'pPA', 'pRA', 'vLV', 'oM', 'oA', 'oT', 'oP', 'run'];
  const buf = {};
  for (const k of keys) buf[k] = new Float32Array(N);
  let head = 0, count = 0;
  const beats = []; // { t, meas }
  return {
    N, dt, buf,
    get count() { return count; },
    get head() { return head; },
    beats,
    sample(sim) {
      const s = sim.state;
      const i = head;
      buf.t[i] = s.t; buf.ecg[i] = s.ecg; buf.pLV[i] = s.p.LV; buf.pAO[i] = s.p.AO; buf.pLA[i] = s.p.LA;
      buf.pRV[i] = s.p.RV; buf.pPA[i] = s.p.PA; buf.pRA[i] = s.p.RA; buf.vLV[i] = s.V.LV;
      buf.oM[i] = s.open.mitral; buf.oA[i] = s.open.aortic; buf.oT[i] = s.open.tricuspid; buf.oP[i] = s.open.pulmonary;
      buf.run[i] = s.running ? 1 : 0;
      head = (head + 1) % N; count = Math.min(N, count + 1);
    },
    // index of the sample k steps back from the newest (0 = newest)
    back(k) { return (head - 1 - k + N * 2) % N; },
    reset() { head = 0; count = 0; beats.length = 0; },
  };
}

// ---------- helpers ----------
function px(ctx) { return ctx.__s || 1; }
// The video renderer swaps in its own font names (see tools/fonts-node.mjs).
export const fontHook = { map: null };
export function setFont(ctx, size, fam, weight = 400, italic = false) {
  if (fontHook.map) { ctx.font = `${size}px ${fontHook.map(fam, weight, italic)}`; return; }
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${fam}`;
}
function caption(ctx, x, y, text, color = PAL.ink2) {
  setFont(ctx, 10.5, FONT.sans, 600);
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  drawTracked(ctx, text.toUpperCase(), x, y, 1.1);
}
export function drawTracked(ctx, text, x, y, track) {
  if ('letterSpacing' in ctx) {
    const prev = ctx.letterSpacing;
    ctx.letterSpacing = `${track}px`;
    ctx.fillText(text, x, y);
    ctx.letterSpacing = prev;
    return;
  }
  let cx = x;
  for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + track; }
}
function trackedWidth(ctx, text, track) {
  return ctx.measureText(text).width + track * Math.max(0, text.length - 1);
}
function frame(ctx, x, y, w, h) {
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

// ---------- heart rate dial ----------
export function drawDial(ctx, x, y, w, h, hr, target, running) {
  const cx = x + w / 2, cy = y + h * 0.62, R = Math.min(w * 0.42, h * 0.56);
  const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
  const toA = (v) => a0 + (a1 - a0) * (v - 40) / (200 - 40);
  // zones: rest, moderate, hard (published bands, as share of a 190 bpm maximum)
  ctx.lineWidth = R * 0.1;
  const zones = [[40, 100, PAL.paperDeep], [100, 150, PAL.pinkFaint], [150, 200, PAL.pink]];
  for (const [lo, hi, c] of zones) {
    ctx.strokeStyle = c;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.86, toA(lo), toA(hi)); ctx.stroke();
  }
  ctx.strokeStyle = PAL.ink;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, R, a0, a1); ctx.stroke();
  for (let v = 40; v <= 200; v += 10) {
    const a = toA(v), major = v % 40 === 0;
    const r0 = R * (major ? 0.9 : 0.94);
    ctx.lineWidth = major ? 1.4 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    ctx.stroke();
    if (major) {
      setFont(ctx, 10, FONT.mono, 400);
      ctx.fillStyle = PAL.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(v), cx + Math.cos(a) * R * 0.7, cy + Math.sin(a) * R * 0.7);
    }
  }
  // target notch from the lever
  const at = toA(target);
  ctx.fillStyle = PAL.red;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(at) * (R + 2), cy + Math.sin(at) * (R + 2));
  ctx.lineTo(cx + Math.cos(at + 0.05) * (R + 9), cy + Math.sin(at + 0.05) * (R + 9));
  ctx.lineTo(cx + Math.cos(at - 0.05) * (R + 9), cy + Math.sin(at - 0.05) * (R + 9));
  ctx.fill();
  // needle
  const a = toA(Math.max(40, Math.min(200, running ? hr : 40)));
  ctx.strokeStyle = PAL.red; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * R * 0.12, cy - Math.sin(a) * R * 0.12);
  ctx.lineTo(cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92); ctx.stroke();
  ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'butt';
  // readout
  setFont(ctx, Math.round(R * 0.42), FONT.mono, 600);
  ctx.fillStyle = PAL.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(running ? String(Math.round(hr)) : '--', cx, cy + R * 0.5);
  setFont(ctx, 10, FONT.sans, 600);
  ctx.fillStyle = PAL.ink2;
  ctx.fillText('BPM', cx, cy + R * 0.72);
  caption(ctx, x, y + 11, 'Heart rate');
}

// ---------- ECG, lead II, sweeping like a bedside monitor ----------
export function drawECG(ctx, x, y, w, h, rec, sweepSeconds = 4) {
  caption(ctx, x, y + 11, 'ECG lead II');
  setFont(ctx, 10, FONT.mono); ctx.fillStyle = PAL.ink3; ctx.textAlign = 'right';
  ctx.fillText('25 mm/s', x + w, y + 11);
  const gy = y + 18, gh = h - 18;
  // pink grid: 0.2 s major, 0.04 s minor
  const pxs = w / sweepSeconds;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, gy, w, gh); ctx.clip();
  ctx.fillStyle = '#FBF1EE'; ctx.fillRect(x, gy, w, gh);
  ctx.lineWidth = 0.5; ctx.strokeStyle = PAL.pinkFaint;
  for (let t = 0; t <= sweepSeconds + 1e-6; t += 0.04) { const X = x + t * pxs; ctx.beginPath(); ctx.moveTo(X, gy); ctx.lineTo(X, gy + gh); ctx.stroke(); }
  const mv = gh / 3.2; // pixels per mV
  for (let v = -1.6; v <= 1.6; v += 0.1) { const Y = gy + gh * 0.62 - v * mv; ctx.beginPath(); ctx.moveTo(x, Y); ctx.lineTo(x + w, Y); ctx.stroke(); }
  ctx.lineWidth = 1; ctx.strokeStyle = PAL.pink;
  for (let t = 0; t <= sweepSeconds + 1e-6; t += 0.2) { const X = x + t * pxs; ctx.beginPath(); ctx.moveTo(X, gy); ctx.lineTo(X, gy + gh); ctx.stroke(); }
  for (let v = -1.5; v <= 1.6; v += 0.5) { const Y = gy + gh * 0.62 - v * mv; ctx.beginPath(); ctx.moveTo(x, Y); ctx.lineTo(x + w, Y); ctx.stroke(); }
  // trace
  if (rec.count > 1) {
    const now = rec.buf.t[rec.back(0)];
    const sweepPos = now % sweepSeconds;
    const n = Math.min(rec.count - 1, Math.floor(sweepSeconds / rec.dt));
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false, prevX = null;
    for (let k = n; k >= 0; k--) {
      const i = rec.back(k);
      const t = rec.buf.t[i];
      const X = x + (t % sweepSeconds) * pxs;
      const Y = gy + gh * 0.62 - rec.buf.ecg[i] * mv;
      const gap = (sweepPos - (t % sweepSeconds) + sweepSeconds) % sweepSeconds;
      if (gap < 0.12 && k > 0) { pen = false; continue; } // the erase bar
      if (!pen || (prevX !== null && X < prevX)) { ctx.moveTo(X, Y); pen = true; } else ctx.lineTo(X, Y);
      prevX = X;
    }
    ctx.stroke();
    // write head
    const i0 = rec.back(0);
    ctx.fillStyle = PAL.red;
    ctx.beginPath(); ctx.arc(x + sweepPos * pxs, gy + gh * 0.62 - rec.buf.ecg[i0] * mv, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  frame(ctx, x, gy, w, gh);
}

// ---------- Wiggers diagram: pressures in the left heart ----------
export function drawWiggers(ctx, x, y, w, h, rec, seconds = 2.4) {
  caption(ctx, x, y + 11, 'Left heart pressures');
  const gy = y + 18, gh = h - 34;
  const top = 180;
  const n = Math.min(rec.count - 1, Math.floor(seconds / rec.dt));
  const X = (k) => x + w - (k / Math.floor(seconds / rec.dt)) * w;
  const Y = (p) => gy + gh - Math.max(-5, Math.min(top, p)) / top * gh;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, gy, w, gh); ctx.clip();
  ctx.strokeStyle = PAL.rule; ctx.lineWidth = 0.6;
  for (let p = 0; p <= top; p += 40) { ctx.beginPath(); ctx.moveTo(x, Y(p)); ctx.lineTo(x + w, Y(p)); ctx.stroke(); }
  // shade ejection (aortic valve open)
  if (n > 2) {
    ctx.fillStyle = 'rgba(214,42,42,0.07)';
    let start = null;
    for (let k = n; k >= 0; k--) {
      const o = rec.buf.oA[rec.back(k)] > 0.5;
      if (o && start === null) start = k;
      if ((!o || k === 0) && start !== null) { ctx.fillRect(X(start), gy, X(k) - X(start), gh); start = null; }
    }
    const line = (key, color, width, dash) => {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (let k = n; k >= 0; k--) {
        const i = rec.back(k);
        if (k === n) ctx.moveTo(X(k), Y(rec.buf[key][i])); else ctx.lineTo(X(k), Y(rec.buf[key][i]));
      }
      ctx.stroke(); ctx.setLineDash([]);
    };
    line('pAO', PAL.redDeep, 1.4, [4, 3]);
    line('pLA', PAL.blue, 1.4);
    line('pLV', PAL.red, 1.9);
    // valve events as small ticks along the top
    const ev = [['oM', 'M'], ['oA', 'A']];
    setFont(ctx, 9, FONT.mono, 600);
    const marks = [];
    for (const [key, lab] of ev) {
      for (let k = n - 1; k >= 0; k--) {
        const a = rec.buf[key][rec.back(k + 1)] > 0.5, b = rec.buf[key][rec.back(k)] > 0.5;
        if (a !== b) {
          const xx = X(k);
          if (xx < x + 34 || xx > x + w - 10) continue;
          marks.push([xx, lab + (b ? 'O' : 'C')]);
        }
      }
    }
    // draw left to right, skipping labels that would collide
    marks.sort((p, q) => p[0] - q[0]);
    let lastX = -1e9;
    for (const [xx, t] of marks) {
      ctx.strokeStyle = PAL.ink3; ctx.lineWidth = 0.7; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(xx, gy); ctx.lineTo(xx, gy + gh); ctx.stroke(); ctx.setLineDash([]);
      if (xx - lastX < 22) continue;
      ctx.fillStyle = PAL.ink2; ctx.textAlign = 'center';
      ctx.fillText(t, xx, gy + 9);
      lastX = xx;
    }
  }
  ctx.restore();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 0.5, gy); ctx.lineTo(x + 0.5, gy + gh + 0.5); ctx.lineTo(x + w, gy + gh + 0.5); ctx.stroke();
  setFont(ctx, 9.5, FONT.mono); ctx.fillStyle = PAL.ink3; ctx.textAlign = 'left';
  for (let p = 40; p <= 160; p += 40) ctx.fillText(String(p), x + 3, Y(p) - 2);
  // legend
  const ly = y + h - 4;
  const items = [['Left ventricle', PAL.red, []], ['Aorta', PAL.redDeep, [4, 3]], ['Left atrium', PAL.blue, []]];
  let lx = x;
  setFont(ctx, 10, FONT.sans, 400);
  for (const [t, c, d] of items) {
    ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.setLineDash(d);
    ctx.beginPath(); ctx.moveTo(lx, ly - 3.5); ctx.lineTo(lx + 14, ly - 3.5); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = PAL.ink2; ctx.fillText(t, lx + 18, ly);
    lx += 18 + ctx.measureText(t).width + 12;
  }
  setFont(ctx, 9.5, FONT.mono); ctx.fillStyle = PAL.ink3; ctx.textAlign = 'right';
  ctx.fillText('mmHg', x + w, y + 11);
}

// ---------- LV pressure-volume loop ----------
export function drawPVLoop(ctx, x, y, w, h, rec, beats = 3) {
  caption(ctx, x, y + 11, 'Pressure-volume loop');
  const gx = x + 26, gy = y + 18, gw = w - 30, gh = h - 34;
  const vmax = 200, pmax = 180;
  const X = (v) => gx + Math.max(0, Math.min(vmax, v)) / vmax * gw;
  const Y = (p) => gy + gh - Math.max(0, Math.min(pmax, p)) / pmax * gh;
  ctx.strokeStyle = PAL.rule; ctx.lineWidth = 0.6;
  for (let v = 0; v <= vmax; v += 50) { ctx.beginPath(); ctx.moveTo(X(v), gy); ctx.lineTo(X(v), gy + gh); ctx.stroke(); }
  for (let p = 0; p <= pmax; p += 60) { ctx.beginPath(); ctx.moveTo(gx, Y(p)); ctx.lineTo(gx + gw, Y(p)); ctx.stroke(); }
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx, gy + gh); ctx.lineTo(gx + gw, gy + gh); ctx.stroke();
  setFont(ctx, 9.5, FONT.mono); ctx.fillStyle = PAL.ink3;
  ctx.textAlign = 'center';
  for (let v = 0; v < vmax; v += 100) ctx.fillText(String(v), X(v), gy + gh + 11);
  ctx.textAlign = 'right'; ctx.fillText('200 mL', gx + gw + 2, gy + gh + 11);
  ctx.textAlign = 'right';
  for (let p = 0; p <= pmax; p += 60) ctx.fillText(String(p), gx - 4, Y(p) + 3);
  const span = Math.min(rec.count - 1, Math.floor(60 / 50 * beats / rec.dt));
  if (span > 2) {
    // fade older beats
    const segs = 6;
    for (let sgi = 0; sgi < segs; sgi++) {
      const k0 = Math.floor(span * (1 - sgi / segs)), k1 = Math.floor(span * (1 - (sgi + 1) / segs));
      const alpha = 0.15 + 0.85 * ((sgi + 1) / segs);
      ctx.strokeStyle = `rgba(214,42,42,${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.2 + 0.8 * ((sgi + 1) / segs);
      ctx.beginPath();
      for (let k = k0; k >= k1; k--) {
        const i = rec.back(k);
        if (k === k0) ctx.moveTo(X(rec.buf.vLV[i]), Y(rec.buf.pLV[i])); else ctx.lineTo(X(rec.buf.vLV[i]), Y(rec.buf.pLV[i]));
      }
      ctx.stroke();
    }
    const i0 = rec.back(0);
    ctx.fillStyle = PAL.ink;
    ctx.beginPath(); ctx.arc(X(rec.buf.vLV[i0]), Y(rec.buf.pLV[i0]), 3.2, 0, Math.PI * 2); ctx.fill();
  }
}

// ---------- the four valves seen from above, opening and closing ----------
export function drawValves(ctx, x, y, w, h, open) {
  caption(ctx, x, y + 11, 'Valves');
  const names = [['tricuspid', 'Tricuspid', 3], ['pulmonary', 'Pulmonary', 3], ['mitral', 'Mitral', 2], ['aortic', 'Aortic', 3]];
  const cell = w / 4;
  const r = Math.min(cell * 0.3, (h - 44) * 0.4);
  for (let i = 0; i < 4; i++) {
    const [key, label, nl] = names[i];
    const cx = x + cell * (i + 0.5), cy = y + 18 + (h - 44) / 2 + 2;
    const o = Math.max(0, Math.min(1, open[key] || 0));
    ctx.fillStyle = '#3B1513';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    // leaflets fold back toward the ring as the valve opens
    for (let l = 0; l < nl; l++) {
      const rot = nl === 2 ? 0 : -Math.PI / 2;
      const a0 = (l / nl) * Math.PI * 2 + rot, a1 = a0 + Math.PI * 2 / nl;
      const am = (a0 + a1) / 2;
      const gap = 0.6 + 4 * o;
      // free edge: closed, it meets the others at the centre; open, it lies back near the ring
      const mx = cx + Math.cos(am) * (gap + r * 0.72 * o), my = cy + Math.sin(am) * (gap + r * 0.72 * o);
      const e0x = cx + Math.cos(a0) * r, e0y = cy + Math.sin(a0) * r;
      const e1x = cx + Math.cos(a1) * r, e1y = cy + Math.sin(a1) * r;
      const pull = 0.35 + 0.4 * o;
      ctx.fillStyle = PAL.leaflet; ctx.strokeStyle = PAL.ink2; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(e0x, e0y);
      ctx.arc(cx, cy, r, a0, a1);
      ctx.quadraticCurveTo(e1x + (mx - e1x) * pull + Math.cos(am) * r * 0.1 * o, e1y + (my - e1y) * pull + Math.sin(am) * r * 0.1 * o, mx, my);
      ctx.quadraticCurveTo(e0x + (mx - e0x) * pull + Math.cos(am) * r * 0.1 * o, e0y + (my - e0y) * pull + Math.sin(am) * r * 0.1 * o, e0x, e0y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = PAL.annulus; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    setFont(ctx, 10.5, FONT.sans, 400);
    ctx.fillStyle = PAL.ink2; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(label, cx, y + h - 6);
    setFont(ctx, 9, FONT.mono, 600);
    ctx.fillStyle = o > 0.5 ? PAL.red : PAL.ink3;
    ctx.fillText(o > 0.5 ? 'OPEN' : 'SHUT', cx, y + h - 19);
  }
}

// ---------- conduction schematic ----------
export function drawConduction(ctx, x, y, w, h, sim) {
  caption(ctx, x, y + 11, 'Conduction');
  const s = sim.state, T = sim.timing();
  const t = s.running ? s.cycleT : -1;
  const gx = x, gy = y + 18, gw = w, gh = h - 20;
  const sc = Math.min(gw / 100, gh / 100);
  const ox = gx + (gw - 100 * sc) / 2, oy = gy + (gh - 100 * sc) / 2;
  const P = (u, v) => [ox + u * sc, oy + v * sc];
  // heart silhouette, front view, apex down and to the right of the page
  ctx.save();
  ctx.strokeStyle = PAL.ink2; ctx.lineWidth = 1.1; ctx.fillStyle = 'rgba(184,69,63,0.08)';
  ctx.beginPath();
  ctx.moveTo(...P(30, 18));
  ctx.bezierCurveTo(...P(48, 8), ...P(80, 10), ...P(86, 30));
  ctx.bezierCurveTo(...P(94, 52), ...P(84, 78), ...P(64, 94));
  ctx.bezierCurveTo(...P(52, 92), ...P(24, 78), ...P(12, 56));
  ctx.bezierCurveTo(...P(4, 40), ...P(14, 22), ...P(30, 18));
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // septum and the line between atria and ventricles
  ctx.setLineDash([2, 3]); ctx.strokeStyle = PAL.ink3; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(...P(14, 46)); ctx.bezierCurveTo(...P(40, 40), ...P(66, 36), ...P(90, 40)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(...P(50, 40)); ctx.bezierCurveTo(...P(52, 60), ...P(58, 78), ...P(64, 94)); ctx.stroke();
  ctx.setLineDash([]);
  const vS = T.vStart;
  const N = { sa: [24, 24], avn: [44, 40], his: [50, 46], ls: [55, 64], rs: [46, 64], apex: [62, 88], lwall: [82, 60], rwall: [22, 62] };
  const segs = [
    ['sa', 'avn', 0, 0.045, 1], ['avn', 'his', vS - 0.03, vS, 2],
    ['his', 'ls', vS, vS + 0.015, 2], ['his', 'rs', vS, vS + 0.016, 2],
    ['ls', 'apex', vS + 0.015, vS + 0.03, 1.6], ['rs', 'apex', vS + 0.016, vS + 0.03, 1.6],
    ['apex', 'lwall', vS + 0.03, vS + 0.06, 1], ['apex', 'rwall', vS + 0.03, vS + 0.06, 1],
    ['ls', 'lwall', vS + 0.015, vS + 0.05, 1], ['rs', 'rwall', vS + 0.016, vS + 0.05, 1],
  ];
  for (const [a, b, t0, t1, lw] of segs) {
    const [x0, y0] = P(...N[a]), [x1, y1] = P(...N[b]);
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    if (t >= t0 && t <= t1 + 0.14) {
      const f = Math.min(1, (t - t0) / Math.max(1e-3, t1 - t0));
      const fade = t > t1 ? 1 - (t - t1) / 0.14 : 1;
      ctx.strokeStyle = `rgba(242,183,5,${fade.toFixed(3)})`; ctx.lineWidth = lw + 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f); ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }
  // atria light up as the wave crosses them
  const atr = s.running ? Math.max(0, 1 - Math.abs(t - 0.04) / 0.06) : 0;
  if (atr > 0) { ctx.fillStyle = `rgba(242,183,5,${(0.25 * atr).toFixed(3)})`; ctx.beginPath(); ctx.ellipse(...P(32, 32), 18 * sc, 10 * sc, -0.2, 0, Math.PI * 2); ctx.fill(); }
  for (const [k, tt, label, side] of [['sa', 0, 'SA', -1], ['avn', vS - 0.05, 'AV', 1]]) {
    const [X, Y] = P(...N[k]);
    const g = s.running ? Math.exp(-Math.pow((t - tt) / 0.03, 2)) : 0;
    ctx.fillStyle = g > 0.05 ? PAL.yellow : PAL.paper;
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(X, Y, 3.6 + g * 2.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    setFont(ctx, 9, FONT.mono, 600); ctx.fillStyle = PAL.ink2;
    ctx.textAlign = side < 0 ? 'right' : 'left';
    ctx.fillText(label, X + side * 7, Y - 5);
  }
  ctx.restore();
}

// ---------- chamber volumes ----------
export function drawVolumes(ctx, x, y, w, h, sim) {
  caption(ctx, x, y + 11, 'Chamber volume');
  const V = sim.state.V;
  const rows = [['RA', V.RA, 120, PAL.blue], ['RV', V.RV, 200, PAL.blue], ['LA', V.LA, 120, PAL.red], ['LV', V.LV, 200, PAL.red]];
  const rh = (h - 22) / 4;
  for (let i = 0; i < 4; i++) {
    const [k, v, max, c] = rows[i];
    const yy = y + 20 + i * rh;
    setFont(ctx, 10, FONT.mono, 600); ctx.fillStyle = PAL.ink2; ctx.textAlign = 'left';
    ctx.fillText(k, x, yy + rh * 0.62);
    const bx = x + 24, bw = w - 24 - 46;
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = 0.8;
    ctx.strokeRect(bx + 0.5, yy + rh * 0.22 + 0.5, bw, rh * 0.5);
    ctx.fillStyle = c;
    ctx.fillRect(bx + 1, yy + rh * 0.22 + 1, Math.max(0, (bw - 1) * Math.min(1, v / max)), rh * 0.5 - 1);
    setFont(ctx, 10, FONT.mono, 400); ctx.fillStyle = PAL.ink; ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(v)} mL`, x + w, yy + rh * 0.62);
  }
}

// ---------- readings card ----------
export const PHASE_NAMES = {
  stopped: 'At rest, not beating',
  contraction: 'Isovolumic contraction',
  ejection: 'Ejection',
  relaxation: 'Isovolumic relaxation',
  filling: 'Filling',
  'atrial kick': 'Atrial kick',
};
export function readings(sim) {
  const m = sim.state.meas, s = sim.state;
  return [
    ['Heart rate', s.running ? `${Math.round(s.hr)}` : '--', 'bpm'],
    ['Pressure', s.running ? `${Math.round(m.aoSys)}/${Math.round(m.aoDia)}` : '--', 'mmHg'],
    ['Stroke volume', s.running ? `${Math.round(m.sv)}` : '--', 'mL'],
    ['Ejection fraction', s.running ? `${Math.round(m.ef * 100)}` : '--', '%'],
    ['Cardiac output', s.running ? `${m.co.toFixed(1)}` : '--', 'L/min'],
    ['Lung side', s.running ? `${Math.round(m.paSys)}/${Math.round(m.paDia)}` : '--', 'mmHg'],
  ];
}
export function drawReadings(ctx, x, y, w, h, sim) {
  caption(ctx, x, y + 11, 'Readings');
  setFont(ctx, 9.5, FONT.mono); ctx.fillStyle = PAL.ink3; ctx.textAlign = 'right';
  ctx.fillText('live, modelled', x + w, y + 11);
  const rows = readings(sim);
  const rh = (h - 40) / rows.length;
  for (let i = 0; i < rows.length; i++) {
    const [k, v, u] = rows[i];
    const yy = y + 20 + i * rh + rh * 0.7;
    setFont(ctx, 11, FONT.sans, 400); ctx.fillStyle = PAL.ink2; ctx.textAlign = 'left';
    ctx.fillText(k, x, yy);
    setFont(ctx, 12.5, FONT.mono, 600); ctx.fillStyle = PAL.ink; ctx.textAlign = 'right';
    const uw = 38;
    ctx.fillText(v, x + w - uw, yy);
    setFont(ctx, 10, FONT.mono, 400); ctx.fillStyle = PAL.ink3; ctx.textAlign = 'left';
    ctx.fillText(u, x + w - uw + 5, yy);
    ctx.strokeStyle = PAL.rule; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(x, yy + rh * 0.3); ctx.lineTo(x + w, yy + rh * 0.3); ctx.stroke();
  }
  const ph = PHASE_NAMES[sim.phase()] || '';
  setFont(ctx, 12, FONT.display, 400, true); ctx.fillStyle = PAL.red; ctx.textAlign = 'left';
  ctx.fillText(ph, x, y + h - 4);
}

// ---------- composed panels, shared by the page and the video ----------
export function drawRightPanel(ctx, w, h, sim, rec, target) {
  const g = 16;
  const r1 = Math.round(h * 0.22), r2 = Math.round(h * 0.17), r3 = Math.round(h * 0.29);
  const r4 = h - r1 - r2 - r3 - g * 3;
  const half = (w - g) / 2;
  let y = 0;
  drawDial(ctx, 0, y, half, r1, sim.state.hr, target, sim.state.running);
  drawReadings(ctx, half + g, y, half, r1, sim);
  y += r1 + g;
  drawECG(ctx, 0, y, w, r2, rec);
  y += r2 + g;
  drawWiggers(ctx, 0, y, w, r3, rec);
  y += r3 + g;
  drawPVLoop(ctx, 0, y, half, r4, rec);
  drawVolumes(ctx, half + g, y, half, Math.min(r4, 120), sim);
}

export function drawBottomStrip(ctx, w, h, sim) {
  const g = 18;
  const cw = Math.min(150, w * 0.24);
  drawValves(ctx, 0, 0, w - cw - g, h, sim.state.open);
  drawConduction(ctx, w - cw, 0, cw, h, sim);
}

// Callouts: English name in small capitals, Latin in italic, a leader line
// to a red dot on the specimen. Labels stack in two columns and never overlap.
export function drawLabels(ctx, items, w, h, alpha = 1, opts = {}) {
  if (alpha <= 0.01 || !items.length) return;
  const margin = opts.margin ?? 18, gap = opts.gap ?? 34;
  const cx = opts.centerX ?? w / 2;
  const left = items.filter((it) => it.x < cx).sort((a, b) => a.y - b.y);
  const right = items.filter((it) => it.x >= cx).sort((a, b) => a.y - b.y);
  ctx.save();
  ctx.globalAlpha = alpha;
  const place = (list, side) => {
    // relax positions so neighbours keep their distance
    const ys = list.map((it) => it.y);
    for (let pass = 0; pass < 30; pass++) {
      for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] < gap) { const d = (gap - (ys[i] - ys[i - 1])) / 2; ys[i - 1] -= d; ys[i] += d; }
      for (let i = 0; i < ys.length; i++) ys[i] = Math.max(opts.top ?? 40, Math.min(h - (opts.bottom ?? 30), ys[i]));
    }
    list.forEach((it, i) => {
      const tx = side < 0 ? (opts.leftX ?? margin) : w - (opts.rightX ?? margin);
      const ty = ys[i];
      setFont(ctx, 11, FONT.sans, 600);
      const en = it.en.toUpperCase();
      const tw = trackedWidth(ctx, en, 0.9);
      setFont(ctx, 12, FONT.display, 400, true);
      const lw = ctx.measureText(it.la).width;
      const blockW = Math.max(tw, lw);
      const elbowX = side < 0 ? tx + blockW + 8 : tx - blockW - 8;
      // leader
      ctx.strokeStyle = PAL.ink; ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(elbowX, ty - 4);
      ctx.lineTo(elbowX + (side < 0 ? 10 : -10), ty - 4);
      ctx.lineTo(it.x, it.y);
      ctx.stroke();
      ctx.fillStyle = PAL.red;
      ctx.beginPath(); ctx.arc(it.x, it.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = PAL.paper; ctx.lineWidth = 1; ctx.stroke();
      // text
      ctx.textBaseline = 'alphabetic';
      setFont(ctx, 11, FONT.sans, 600); ctx.fillStyle = PAL.ink;
      ctx.textAlign = 'left';
      drawTracked(ctx, en, side < 0 ? tx : tx - tw, ty - 1, 0.9);
      setFont(ctx, 12, FONT.display, 400, true); ctx.fillStyle = PAL.ink2;
      ctx.textAlign = side < 0 ? 'left' : 'right';
      ctx.fillText(it.la, tx, ty + 13);
    });
  };
  place(left, -1); place(right, 1);
  ctx.restore();
}

export const VIEW_LABELS = {
  anatomy: ['aorta', 'pt', 'svc', 'ivc', 'pv', 'RA', 'RV', 'LV', 'apex'],
  cutaway: ['RA', 'LA', 'RV', 'LV', 'tricuspid', 'mitral', 'septum', 'apex'],
  flow: ['svc', 'ivc', 'aorta', 'pt', 'pv', 'RV', 'LV'],
  electrical: ['sa', 'avn', 'his', 'purkinje'],
  exploded: ['tricuspid', 'pulmonary', 'mitral', 'aortic', 'LV', 'RA'],
};
