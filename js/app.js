// The page: wires the simulation, the specimen, the instruments and the controls.
import * as THREE from '../vendor/three.module.js';
import { createHeartSim } from './sim.js';
import { buildHeart } from './heart-model.js';
import { createDirector, VIEWS, VIEW_ORDER } from './director.js';
import { createRecorder, drawRightPanel, drawBottomStrip, drawLabels, PAL, PHASE_NAMES } from './instruments.js';
import { createPlayer } from './audio.js';

const $ = (id) => document.getElementById(id);
let sim = createHeartSim();
const rec = createRecorder();
const player = createPlayer();
const phoneish = matchMedia('(max-width: 980px)').matches;

const WARMUP = 'The first beats fill the arteries. Pressure builds toward 120/80 over about six beats.';
const NARRATION = {
  stopped: 'Press Start, or the space bar.',
  contraction: 'The ventricles squeeze with every valve shut. Pressure climbs while the volume holds.',
  ejection: 'The aortic and pulmonary valves open. Blood leaves for the body and the lungs.',
  relaxation: 'The ventricles relax with every valve shut. Pressure falls fast.',
  filling: 'The mitral and tricuspid valves open. Blood pours in from the atria.',
  'atrial kick': 'The atria squeeze last and top up the ventricles.',
};

// ---------- renderer, with a WebGL 1 fallback for older machines ----------
const glCanvas = $('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
} catch (e) {
  try {
    renderer = new THREE.WebGL1Renderer({ canvas: glCanvas, antialias: true, alpha: true });
  } catch (e2) {
    const note = $('loading');
    if (note) note.textContent = 'This heart needs WebGL. Turn on hardware acceleration, or open it in Chrome, Safari or Firefox.';
    throw e2;
  }
}
renderer.setClearColor(0x000000, 0);
const dpr = Math.min(2, window.devicePixelRatio || 1);
renderer.setPixelRatio(dpr);

let heart = null, director = null;
const state = { slow: false, effort: 0.1, view: 'anatomy' };

function build() {
  heart = buildHeart(THREE, { step: phoneish ? 0.15 : 0.125, pixelRatio: dpr, particles: phoneish ? 900 : 1500 });
  director = createDirector(THREE, heart);
  $('loading').classList.add('done');
  resize();
}

// ---------- sizing ----------
const labelsCanvas = $('labels'), lctx = labelsCanvas.getContext('2d');
const panel = $('panel'), pctx = panel.getContext('2d');
const strip = $('strip'), sctx = strip.getContext('2d');
function fit(canvas, ctx) {
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return r;
}
let stageW = 1, stageH = 1, panelR, stripR;
function resize() {
  const r = $('stage').getBoundingClientRect();
  stageW = r.width; stageH = r.height;
  renderer.setSize(stageW, stageH, false);
  fit(labelsCanvas, lctx);
  panelR = fit(panel, pctx);
  stripR = fit(strip, sctx);
  if (director) director.resize(stageW, stageH);
}
addEventListener('resize', resize);

// ---------- controls ----------
function setRunning(on) {
  if (on) sim.start(); else sim.stop();
  $('start').setAttribute('aria-pressed', String(on));
  $('start').querySelector('.lbl').textContent = on ? 'Stop' : 'Start';
}
$('start').addEventListener('click', () => setRunning(!sim.state.running));
const effortInput = $('effort');
function setEffort(v) {
  state.effort = Math.max(0, Math.min(1, v));
  effortInput.value = String(state.effort);
  sim.setEffort(state.effort);
  $('target').textContent = `${Math.round(60 + 120 * state.effort)} bpm`;
}
effortInput.addEventListener('input', () => setEffort(parseFloat(effortInput.value)));
function setView(v) {
  state.view = v;
  director && director.setView(v);
  for (const b of document.querySelectorAll('.views button')) b.classList.toggle('on', b.dataset.view === v);
  $('viewName').innerHTML = `<span>${VIEWS[v].name}</span><i>${VIEWS[v].latin}</i>`;
}
for (const b of document.querySelectorAll('.views button')) b.addEventListener('click', () => setView(b.dataset.view));
function toggle(id, on) { $(id).classList.toggle('on', on); }
$('slow').addEventListener('click', () => { state.slow = !state.slow; toggle('slow', state.slow); });
$('sound').addEventListener('click', () => { player.setOn(!player.on); toggle('sound', player.on); });
$('beep').addEventListener('click', () => { player.setBeep(!player.beep); if (player.beep && !player.on) { player.setOn(true); toggle('sound', true); } toggle('beep', player.beep); });
$('reset').addEventListener('click', reset);
function reset() {
  setRunning(false);
  sim = createHeartSim();
  sim.on(onSimEvent);
  rec.reset();
  setEffort(0.1);
  setView('anatomy');
  state.slow = false; toggle('slow', false);
  if (director) { director.drag.yaw = 0; director.drag.pitch = 0; }
}
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.key !== ' ') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); setRunning(!sim.state.running); }
  else if (k >= '1' && k <= '5') setView(VIEW_ORDER[+k - 1]);
  else if (k === 's') { state.slow = !state.slow; toggle('slow', state.slow); }
  else if (k === 'm') { player.setOn(!player.on); toggle('sound', player.on); }
  else if (k === 'r') reset();
  else if (k === 'arrowup' || k === 'arrowright') setEffort(state.effort + 0.05);
  else if (k === 'arrowdown' || k === 'arrowleft') setEffort(state.effort - 0.05);
});

// drag to turn the specimen
let dragging = null;
$('stage').addEventListener('pointerdown', (e) => { dragging = { x: e.clientX, y: e.clientY }; $('stage').setPointerCapture(e.pointerId); });
$('stage').addEventListener('pointermove', (e) => {
  if (!dragging || !director) return;
  director.drag.yaw -= (e.clientX - dragging.x) * 0.006;
  // on touch, vertical swipes scroll the page, so only horizontal drags turn the heart
  if (e.pointerType !== 'touch') director.drag.pitch += (e.clientY - dragging.y) * 0.004;
  dragging = { x: e.clientX, y: e.clientY };
});
$('stage').addEventListener('pointerup', () => { dragging = null; });
$('stage').addEventListener('pointercancel', () => { dragging = null; });
$('stage').addEventListener('dblclick', () => { if (director) { director.drag.yaw = 0; director.drag.pitch = 0; } });

// ---------- sound follows the valve events ----------
function onSimEvent(e) {
  const rate = state.slow ? 0.6 : 1;
  const intensity = 0.8 + 0.4 * state.effort;
  if (e.type === 'mitralClose') player.play('s1', intensity, rate);
  else if (e.type === 'aorticClose') player.play('s2', intensity, rate);
  else if (e.type === 'qrs') player.play('beep', 1, 1);
}
sim.on(onSimEvent);

// ---------- main loop ----------
let last = performance.now();
let lastPhase = '';
function frame(now) {
  const wall = Math.min(0.05, (now - last) / 1000);
  last = now;
  const dt = wall * (state.slow ? 0.1 : 1);
  // step the model in 4 ms pieces so the traces are even
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(rec.dt, left);
    sim.advance(h);
    left -= h;
    if (h >= rec.dt - 1e-9) rec.sample(sim);
  }
  sim.drainEvents && sim.drainEvents();
  if (director) {
    director.update(dt, sim, wall);
    renderer.render(director.scene, director.camera);
    lctx.clearRect(0, 0, stageW, stageH);
    drawLabels(lctx, director.labelItems(stageW, stageH, sim), stageW, stageH, director.labelAlpha);
  }
  pctx.clearRect(0, 0, panelR.width, panelR.height);
  drawRightPanel(pctx, panelR.width, panelR.height, sim, rec, 60 + 120 * state.effort);
  sctx.clearRect(0, 0, stripR.width, stripR.height);
  drawBottomStrip(sctx, stripR.width, stripR.height - 4, sim);
  const ph = sim.phase();
  const warming = sim.state.running && sim.state.sinceStart < 6;
  const key = ph + (warming ? ':warm' : '');
  if (key !== lastPhase) {
    lastPhase = key;
    $('phase').innerHTML = `<span class="phase-name">${PHASE_NAMES[ph] || ''}</span>`;
    $('narration').textContent = warming ? WARMUP : (NARRATION[ph] || '');
  }
  requestAnimationFrame(frame);
}

document.fonts && document.fonts.ready.then(() => {});
resize();
setEffort(0.1);
setView('anatomy');
requestAnimationFrame(() => setTimeout(() => { build(); requestAnimationFrame(frame); }, 30));
