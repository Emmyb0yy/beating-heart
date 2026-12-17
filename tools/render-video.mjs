// Frame-exact demo video. It runs the same simulation, specimen, instruments
// and callouts as the page, draws the page's layout with a scripted pointer,
// and pipes the frames to ffmpeg. The sound is mixed from the same heart-sound
// synthesis, at the exact times the simulated valves close.
//
//   xvfb-run -a -s "-screen 0 1280x1024x24" node tools/render-video.mjs landscape
//   xvfb-run -a -s "-screen 0 1280x1024x24" node tools/render-video.mjs portrait
//
// Needs ffmpeg, plus the dev packages "gl" and "@napi-rs/canvas".
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { makeRenderer } from './gl-node.mjs';
import { registerFonts, mapFont } from './fonts-node.mjs';
import { createHeartSim } from '../js/sim.js';
import { buildHeart } from '../js/heart-model.js';
import { createDirector, VIEWS, VIEW_ORDER } from '../js/director.js';
import * as I from '../js/instruments.js';
import { mixEvents, wavBytes } from '../js/audio.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORMAT = process.argv[2] || 'landscape';
const FPS = +(process.env.FPS || 60);
const LIMIT = process.env.SECONDS ? +process.env.SECONDS : null;   // render only the first N seconds (for checks)
const STILLS = process.env.STILLS ? process.env.STILLS.split(',').map(Number) : null; // write PNGs at these times instead
registerFonts();
const { PAL, FONT } = I;

const WARMUP = 'The first beats fill the arteries. Pressure builds toward 120/80 over about six beats.';
const NARRATION = {
  stopped: 'Press Start, or the space bar.',
  contraction: 'The ventricles squeeze with every valve shut. Pressure climbs while the volume holds.',
  ejection: 'The aortic and pulmonary valves open. Blood leaves for the body and the lungs.',
  relaxation: 'The ventricles relax with every valve shut. Pressure falls fast.',
  filling: 'The mitral and tricuspid valves open. Blood pours in from the atria.',
  'atrial kick': 'The atria squeeze last and top up the ventricles.',
};

// ---------- the script ----------
// Each step: at time t the pointer starts moving to a target, arrives, then acts.
const SCRIPT = [
  { t: 0.8, go: 'start', click: true, act: (S) => S.start() },
  { t: 6.6, go: 'lever', drag: [0.1, 0.78], dur: 2.6 },
  { t: 11.2, go: 'view:cutaway', click: true },
  { t: 17.0, go: 'view:flow', click: true },
  { t: 22.8, go: 'view:electrical', click: true },
  { t: 25.6, go: 'slow', click: true, act: (S) => (S.slow = true) },
  { t: 29.4, go: 'slow', click: true, act: (S) => (S.slow = false) },
  { t: 30.6, go: 'view:exploded', click: true },
  { t: 36.4, go: 'lever', drag: [0.78, 0.1], dur: 1.8 },
  { t: 39.0, go: 'view:anatomy', click: true },
];
const DURATION = 43.5;

// ---------- layout ----------
const L = FORMAT === 'portrait'
  ? { W: 1080, H: 1920, scale: 1.6, logical: [675, 1200] }
  : { W: 1920, H: 1080, scale: 1.2, logical: [1600, 900] };
const S_ = L.scale;
const [LW, LH] = L.logical;

function layoutLandscape() {
  const pad = 30, left = 330, right = 400, gap = 30;
  const cx = pad + left + gap, cw = LW - pad * 2 - left - right - gap * 2;
  return {
    left: { x: pad, y: 26, w: left - 26, h: LH - 48 },
    stage: { x: cx, y: 26, w: cw, h: LH - 26 - 22 - 132 },
    strip: { x: cx, y: LH - 22 - 128, w: cw, h: 128 },
    panel: { x: LW - pad - right + 26, y: 26, w: right - 26, h: LH - 48 },
    rules: [[pad + left, 26, pad + left, LH - 22], [LW - pad - right, 26, LW - pad - right, LH - 22]],
  };
}
function layoutPortrait() {
  const pad = 22;
  return {
    head: { x: pad, y: 26, w: LW - pad * 2, h: 134 },
    stage: { x: 0, y: 166, w: LW, h: 496 },
    controls: { x: pad, y: 668, w: LW - pad * 2, h: 142 },
    panel: { x: pad, y: 838, w: LW - pad * 2, h: 342 },
  };
}
const LAY = FORMAT === 'portrait' ? layoutPortrait() : layoutLandscape();

// ---------- painters for the page's DOM parts ----------
function font(ctx, size, fam, weight = 400, italic = false) { ctx.font = `${size}px ${mapFont(fam, weight, italic)}`; }
function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = test;
  }
  if (line) { ctx.fillText(line, x, y); y += lh; }
  return y;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function kbd(ctx, x, y, k, on) {
  font(ctx, 10, FONT.mono, 600);
  const w = Math.max(16, ctx.measureText(k).width + 6);
  ctx.strokeStyle = on ? PAL.paper : PAL.ink3; ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, y - 11.5, w, 15, 3); ctx.stroke();
  ctx.fillStyle = on ? PAL.paper : PAL.ink2; ctx.textAlign = 'center';
  ctx.fillText(k, x + w / 2 + 0.5, y);
  ctx.textAlign = 'left';
  return w + 6;
}
function drawSwitch(ctx, x, y, on, label) {
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1.5;
  font(ctx, 14, FONT.sans, 600);
  const w = 8 + 34 + 10 + ctx.measureText(label).width + 16, h = 36;
  roundRect(ctx, x, y, w, h, 18); ctx.stroke();
  ctx.fillStyle = on ? PAL.red : PAL.paperDeep; ctx.lineWidth = 1;
  roundRect(ctx, x + 8, y + 8, 34, 20, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = on ? PAL.paper : PAL.ink;
  ctx.beginPath(); ctx.arc(x + 8 + (on ? 24 : 10), y + 18, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.ink; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 52, y + 18.5);
  ctx.textBaseline = 'alphabetic';
  return { x, y, w, h };
}
function drawLever(ctx, x, y, w, effort, label = 'Exertion') {
  font(ctx, 10.5, FONT.sans, 600); ctx.fillStyle = PAL.ink2; ctx.textAlign = 'left';
  I.drawTracked(ctx, label.toUpperCase(), x, y + 10, 1.3);
  font(ctx, 12, FONT.mono, 600); ctx.fillStyle = PAL.ink; ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(60 + 120 * effort)} bpm`, x + w, y + 10);
  const ty = y + 27;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, PAL.paperDeep); g.addColorStop(0.6, PAL.pink); g.addColorStop(1, PAL.red);
  ctx.fillStyle = g; ctx.fillRect(x, ty - 2, w, 4);
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, ty - 2.5, w - 1, 5);
  const tx = x + 7 + (w - 14) * effort;
  ctx.fillStyle = PAL.paper; ctx.lineWidth = 1.5;
  roundRect(ctx, tx - 7, ty - 11, 14, 22, 3); ctx.fill(); ctx.stroke();
  font(ctx, 10, FONT.mono, 400); ctx.fillStyle = PAL.ink3;
  const ticks = ['rest', 'walk', 'jog', 'run', 'sprint'];
  ticks.forEach((t, i) => { ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center'; ctx.fillText(t, x + (w * i) / 4, ty + 25); });
  ctx.textAlign = 'left';
  return { thumb: { x: tx, y: ty }, track: { x: x + 7, w: w - 14, y: ty } };
}
function drawViewButtons(ctx, x, y, w, active, cols = 2) {
  const rects = {};
  const bh = 32, g = 6;
  const bw = (w - g * (cols - 1)) / cols;
  VIEW_ORDER.forEach((v, i) => {
    let col = i % cols, row = Math.floor(i / cols);
    let ww = bw;
    if (cols === 2 && i === 4) { ww = w; col = 0; }
    const bx = x + col * (bw + g), by = y + row * (bh + g);
    const on = v === active;
    roundRect(ctx, bx + 0.5, by + 0.5, ww - 1, bh - 1, 4);
    if (on) { ctx.fillStyle = PAL.ink; ctx.fill(); } else { ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1; ctx.stroke(); }
    let cx = bx + 10;
    cx += kbd(ctx, cx, by + bh / 2 + 4, String(i + 1), on);
    font(ctx, 13, FONT.sans, 400); ctx.fillStyle = on ? PAL.paper : PAL.ink; ctx.textAlign = 'left';
    ctx.fillText(VIEWS[v].name, cx, by + bh / 2 + 4.5);
    rects['view:' + v] = { x: bx, y: by, w: ww, h: bh };
  });
  return rects;
}
function drawChip(ctx, x, y, k, label, on) {
  font(ctx, 12, FONT.sans, 400);
  const w = 9 + (k ? 22 : 0) + ctx.measureText(label).width + 9, h = 26;
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 4);
  ctx.strokeStyle = on ? PAL.red : PAL.rule; ctx.lineWidth = 1; ctx.stroke();
  let cx = x + 9;
  if (k) cx += kbd(ctx, cx, y + 17, k, false);
  font(ctx, 12, FONT.sans, 400);
  ctx.fillStyle = on ? PAL.red : PAL.ink; ctx.textAlign = 'left';
  ctx.fillText(label, cx, y + 17);
  return { x, y, w, h };
}

function paintLeft(ctx, box, S) {
  const { x } = box;
  let y = box.y;
  const hits = {};
  font(ctx, 10.5, FONT.sans, 600); ctx.fillStyle = PAL.ink2; ctx.textAlign = 'left';
  I.drawTracked(ctx, 'HUMAN PHYSIOLOGY', x, y + 10, 1.5);
  const kw = ctx.measureText('HUMAN PHYSIOLOGY').width + 1.5 * 15;
  ctx.fillStyle = PAL.red; ctx.fillText(' · ', x + kw, y + 10);
  ctx.fillStyle = PAL.ink2; I.drawTracked(ctx, 'PLATE 04', x + kw + ctx.measureText(' · ').width, y + 10, 1.5);
  y += 40;
  font(ctx, 17, FONT.display, 400, true); ctx.fillStyle = PAL.red; ctx.fillText('cor humanum', x, y);
  y += 78;
  font(ctx, 92, FONT.display, 600); ctx.fillStyle = PAL.ink;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '-2.7px';
  ctx.fillText('Heart', x - 3, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  y += 34;
  font(ctx, 21, FONT.display, 400); ctx.fillText('Four chambers. One beat.', x, y);
  y += 30;
  font(ctx, 13.5, FONT.sans, 400); ctx.fillStyle = PAL.ink2;
  y = wrap(ctx, 'Around 100,000 times a day a spark from the sinoatrial node crosses the atria, pauses at the AV node, then runs down the septum and squeezes the ventricles from the apex up. At rest that moves about 5 litres of blood a minute.', x, y, 290, 20);
  y += 14;
  hits.start = drawSwitch(ctx, x, y, S.running, S.running ? 'Stop' : 'Start');
  font(ctx, 15, FONT.display, 400, true); ctx.fillStyle = PAL.red;
  ctx.fillText(I.PHASE_NAMES[S.phase] || '', x + hits.start.w + 14, y + 23);
  y += 52;
  const lev = drawLever(ctx, x, y, box.w, S.effort);
  hits.lever = lev;
  y += 66;
  Object.assign(hits, drawViewButtons(ctx, x, y, box.w, S.view));
  y += 3 * 38 + 8;
  let cx = x;
  const c1 = drawChip(ctx, cx, y, 'S', 'Slow motion', S.slow); hits.slow = c1; cx += c1.w + 6;
  const c2 = drawChip(ctx, cx, y, 'M', 'Sound', true); cx += c2.w + 6;
  drawChip(ctx, cx, y, 'R', 'Reset', false);
  y += 56;
  font(ctx, 15.5, FONT.display, 400); ctx.fillStyle = PAL.ink;
  wrap(ctx, (S.warming ? WARMUP : NARRATION[S.phase]) || '', x, y, box.w, 21.5);
  // footer
  font(ctx, 10.5, FONT.sans, 400); ctx.fillStyle = PAL.ink3;
  let fy = box.y + box.h - 66;
  fy = wrap(ctx, 'Simulated values are modelled from published physiology, not a patient. No 3D models, no textures, no image files. Shape, motion, drawings and sound are all made from code.', x, fy, box.w, 15);
  return hits;
}

function paintHeadPortrait(ctx, box) {
  const { x } = box;
  let y = box.y;
  font(ctx, 11, FONT.sans, 600); ctx.fillStyle = PAL.ink2; ctx.textAlign = 'left';
  I.drawTracked(ctx, 'HUMAN PHYSIOLOGY · PLATE 04', x, y + 10, 1.5);
  font(ctx, 16, FONT.display, 400, true); ctx.fillStyle = PAL.red; ctx.textAlign = 'right';
  ctx.fillText('cor humanum', x + box.w, y + 10);
  ctx.textAlign = 'left';
  y += 92;
  font(ctx, 96, FONT.display, 600); ctx.fillStyle = PAL.ink;
  if ('letterSpacing' in ctx) ctx.letterSpacing = '-2.8px';
  ctx.fillText('Heart', x - 3, y);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  font(ctx, 20, FONT.display, 400); ctx.fillText('Four chambers. One beat.', x, y + 36);
  font(ctx, 12.5, FONT.sans, 400); ctx.fillStyle = PAL.ink2;
  wrap(ctx, 'A beating heart built only from code. Start it, speed it up, cut it open, take it apart.', x + 290, y - 46, box.w - 290, 18);
}

function paintControlsPortrait(ctx, box, S) {
  const hits = {};
  const { x, y, w } = box;
  hits.start = drawSwitch(ctx, x, y, S.running, S.running ? 'Stop' : 'Start');
  font(ctx, 15, FONT.display, 400, true); ctx.fillStyle = PAL.red; ctx.textAlign = 'left';
  ctx.fillText(I.PHASE_NAMES[S.phase] || '', x + hits.start.w + 14, y + 23);
  const c = drawChip(ctx, x + w - 120, y + 5, 'S', 'Slow motion', S.slow); c.x = x + w - 120; hits.slow = c;
  // shift chip to the right edge exactly
  hits.lever = drawLever(ctx, x, y + 50, w, S.effort);
  const views = drawViewButtons(ctx, x, y + 110, w, S.view, 5);
  Object.assign(hits, views);
  return hits;
}

// ---------- pointer ----------
function drawPointer(ctx, x, y, press) {
  ctx.save();
  ctx.translate(x, y);
  const s = 1 - 0.12 * press;
  ctx.scale(s, s);
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, 19); ctx.lineTo(4.6, 14.6); ctx.lineTo(8, 22.2); ctx.lineTo(11, 21); ctx.lineTo(7.8, 13.6); ctx.lineTo(14, 13.4); ctx.closePath();
  ctx.fillStyle = PAL.ink; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = PAL.paper; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
}
function drawRipple(ctx, x, y, age) {
  if (age < 0 || age > 0.5) return;
  const k = age / 0.5;
  ctx.strokeStyle = `rgba(214,42,42,${(0.55 * (1 - k)).toFixed(3)})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 6 + 22 * k, 0, Math.PI * 2); ctx.stroke();
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------- main ----------
async function main() {
  const t0 = Date.now();
  const sim = createHeartSim();
  const rec = I.createRecorder();
  const stage = LAY.stage;
  const SW = Math.round(stage.w * S_), SH = Math.round(stage.h * S_);
  const { renderer, read, THREE } = makeRenderer(SW, SH);
  const heart = buildHeart(THREE, { step: 0.11, pixelRatio: S_, particles: 1800 });
  const director = createDirector(THREE, heart);
  director.resize(stage.w, stage.h);
  console.log(`[${FORMAT}] mesh ${heart.stats.triangles} triangles, built in ${Date.now() - t0} ms`);

  const frame = createCanvas(L.W, L.H);
  const ctx = frame.getContext('2d');
  const glImg = createCanvas(SW, SH);
  const glCtx = glImg.getContext('2d');

  const S = {
    running: false, effort: 0.1, view: 'anatomy', slow: false, phase: 'stopped',
    start() { sim.start(); this.running = true; },
  };
  const audioEvents = [];
  let videoT = 0;
  sim.on((e) => {
    const intensity = 0.8 + 0.4 * S.effort;
    if (e.type === 'mitralClose') audioEvents.push({ t: videoT, kind: 's1', intensity });
    else if (e.type === 'aorticClose') audioEvents.push({ t: videoT, kind: 's2', intensity });
  });

  // pointer state
  let hits = {};
  const pointer = { x: LW * 0.62, y: LH * 0.72 };
  const steps = SCRIPT.map((s) => ({ ...s, done: false, from: null }));
  const MOVE = 0.85;

  const total = LIMIT ? Math.min(LIMIT, DURATION) : DURATION;
  const nFrames = Math.round(total * FPS);
  const outDir = path.join(root, 'media');
  fs.mkdirSync(outDir, { recursive: true });
  const base = FORMAT === 'portrait' ? 'heart-ig-portrait-1080x1920' : 'heart-x-landscape-1920x1080';
  const silent = path.join(outDir, base + '.video.mp4');
  let ff = null;
  if (!STILLS) {
    ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${L.W}x${L.H}`, '-r', String(FPS), '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
  }
  const stillSet = STILLS ? new Set(STILLS.map((s) => Math.round(s * FPS))) : null;

  for (let f = 0; f < nFrames; f++) {
    videoT = f / FPS;
    const wall = 1 / FPS;
    // script
    let press = 0, ripple = null;
    for (const st of steps) {
      const target = () => {
        if (st.go === 'lever') {
          const tr = hits.lever && hits.lever.track;
          if (!tr) return pointer;
          const e = S.effort;
          return { x: tr.x + tr.w * e, y: tr.y };
        }
        const r = hits[st.go];
        return r ? { x: r.x + Math.min(r.w * 0.5, 40), y: r.y + r.h * 0.55 } : pointer;
      };
      if (videoT >= st.t && !st.from) st.from = { ...pointer };
      if (st.from && !st.finished) {
        const k = Math.min(1, (videoT - st.t) / MOVE);
        const tg = target();
        const e = ease(k);
        pointer.x = st.from.x + (tg.x - st.from.x) * e;
        pointer.y = st.from.y + (tg.y - st.from.y) * e;
        if (k >= 1) {
          if (st.click) {
            const ca = videoT - st.t - MOVE;
            press = ca < 0.12 ? Math.sin(Math.PI * ca / 0.12) : 0;
            if (!st.done && ca >= 0.06) {
              st.done = true;
              audioEvents.push({ t: videoT, kind: 'click', intensity: 1 });
              if (st.act) st.act(S);
              if (st.go.startsWith('view:')) { S.view = st.go.slice(5); director.setView(S.view); }
            }
            ripple = { x: pointer.x, y: pointer.y, age: ca - 0.06 };
            if (ca > 0.6) st.finished = true;
          } else if (st.drag) {
            const da = videoT - st.t - MOVE;
            press = da > 0 && da < st.dur + 0.3 ? 1 : 0;
            if (!st.started && da >= 0.05) { st.started = true; audioEvents.push({ t: videoT, kind: 'click', intensity: 0.7 }); }
            const p = Math.max(0, Math.min(1, (da - 0.15) / st.dur));
            S.effort = st.drag[0] + (st.drag[1] - st.drag[0]) * ease(p);
            sim.setEffort(S.effort);
            if (da > st.dur + 0.4) st.finished = true;
          } else st.finished = true;
        }
      }
    }

    // advance the model exactly as the page does
    const dt = wall * (S.slow ? 0.1 : 1);
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(rec.dt, left);
      sim.advance(h);
      left -= h;
      if (h >= rec.dt - 1e-9) rec.sample(sim);
    }
    sim.drainEvents();
    S.phase = sim.phase();
    S.warming = sim.state.running && sim.state.sinceStart < 6;
    director.update(dt, sim, wall);
    renderer.render(director.scene, director.camera);

    if (stillSet && !stillSet.has(f)) continue;

    // compose the frame
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAL.paper; ctx.fillRect(0, 0, L.W, L.H);
    ctx.setTransform(S_, 0, 0, S_, 0, 0);
    // big faint numeral behind the specimen
    font(ctx, FORMAT === 'portrait' ? 260 : 300, FONT.display, 400);
    ctx.fillStyle = 'rgba(29,29,31,0.045)'; ctx.textAlign = 'right';
    ctx.fillText('IV', stage.x + stage.w - 6, stage.y + (FORMAT === 'portrait' ? 230 : 250));
    ctx.textAlign = 'left';
    // specimen
    const px = read();
    glCtx.putImageData(new ImageData(px, SW, SH), 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(glImg, Math.round(stage.x * S_), Math.round(stage.y * S_));
    ctx.restore();
    // callouts
    ctx.save(); ctx.translate(stage.x, stage.y);
    I.drawLabels(ctx, director.labelItems(stage.w, stage.h, sim), stage.w, stage.h, director.labelAlpha,
      FORMAT === 'portrait' ? { margin: 22, gap: 32, top: 30, bottom: 30 } : {});
    font(ctx, 10.5, FONT.sans, 600); ctx.fillStyle = PAL.ink;
    I.drawTracked(ctx, VIEWS[S.view].name.toUpperCase(), FORMAT === 'portrait' ? 22 : 0, stage.h - 22, 1.5);
    font(ctx, 13, FONT.display, 400, true); ctx.fillStyle = PAL.ink2;
    ctx.fillText(VIEWS[S.view].latin, FORMAT === 'portrait' ? 22 : 0, stage.h - 6);
    ctx.restore();

    if (FORMAT === 'portrait') {
      paintHeadPortrait(ctx, LAY.head);
      hits = paintControlsPortrait(ctx, LAY.controls, S);
      const P = LAY.panel;
      ctx.save(); ctx.translate(P.x, P.y);
      const half = (P.w - 16) / 2;
      I.drawDial(ctx, 0, 0, half * 0.8, 118, sim.state.hr, 60 + 120 * S.effort, sim.state.running);
      I.drawReadings(ctx, half * 0.8 + 16, 0, P.w - half * 0.8 - 16, 118, sim);
      I.drawECG(ctx, 0, 130, P.w, 76, rec);
      I.drawWiggers(ctx, 0, 218, P.w * 0.6, 124, rec);
      I.drawValves(ctx, P.w * 0.6 + 16, 218, P.w * 0.4 - 16, 124, sim.state.open);
      ctx.restore();
      ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(22, 824); ctx.lineTo(LW - 22, 824); ctx.stroke();
    } else {
      ctx.strokeStyle = PAL.rule; ctx.lineWidth = 1;
      for (const [a, b, c, d] of LAY.rules) { ctx.beginPath(); ctx.moveTo(a + 0.5, b); ctx.lineTo(c + 0.5, d); ctx.stroke(); }
      hits = paintLeft(ctx, LAY.left, S);
      const P = LAY.panel;
      ctx.save(); ctx.translate(P.x, P.y); I.drawRightPanel(ctx, P.w, P.h, sim, rec, 60 + 120 * S.effort); ctx.restore();
      const B = LAY.strip;
      ctx.beginPath(); ctx.moveTo(B.x, B.y - 4); ctx.lineTo(B.x + B.w, B.y - 4); ctx.stroke();
      ctx.save(); ctx.translate(B.x, B.y); I.drawBottomStrip(ctx, B.w, B.h, sim); ctx.restore();
    }
    if (ripple) drawRipple(ctx, ripple.x, ripple.y, ripple.age);
    drawPointer(ctx, pointer.x, pointer.y, press);

    const img = ctx.getImageData(0, 0, L.W, L.H);
    if (STILLS) {
      fs.writeFileSync(`/tmp/vstill-${FORMAT}-${(f / FPS).toFixed(1)}.png`, frame.toBuffer('image/png'));
      continue;
    }
    const ok = ff.stdin.write(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength));
    if (!ok) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % (FPS * 5) === 0) console.log(`[${FORMAT}] ${videoT.toFixed(1)} s, ${((Date.now() - t0) / 1000).toFixed(0)} s elapsed`);
  }
  if (STILLS) { console.log('stills written'); process.exit(0); }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));

  // sound, then mux
  const wav = path.join(outDir, base + '.wav');
  fs.writeFileSync(wav, wavBytes(mixEvents(audioEvents, total), 48000));
  const out = path.join(outDir, base + '.mp4');
  await new Promise((resolve, reject) => {
    const m = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: 'inherit' });
    m.on('close', (c) => (c === 0 ? resolve() : reject(new Error('ffmpeg mux failed'))));
  });
  fs.unlinkSync(silent); fs.unlinkSync(wav);
  console.log(`[${FORMAT}] wrote ${out} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
