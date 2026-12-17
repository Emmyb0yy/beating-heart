// Runs js/app.js against a tiny fake DOM in Node, to catch runtime errors
// without a browser. WebGL comes from headless-gl, 2D from @napi-rs/canvas.
import createGL from 'gl';
import { createCanvas } from '@napi-rs/canvas';
import { registerFonts } from '../fonts-node.mjs';
registerFonts();
const sizes = { stage: [640, 700], gl: [640, 700], labels: [640, 700], panel: [400, 850], strip: [640, 132] };
const listeners = {};
function el(id) {
  const [w, h] = sizes[id] || [100, 20];
  let cw = w, ch = h, c2d = null, glc = null;
  const e = {
    id, style: {}, dataset: {}, textContent: '', innerHTML: '', tagName: 'DIV',
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); } },
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; },
    addEventListener(t, f) { (e._l ||= {})[t] = f; },
    setPointerCapture() {},
    querySelector() { return { textContent: '' }; },
    getBoundingClientRect: () => ({ width: w, height: h, left: 0, top: 0 }),
    get width() { return cw; }, set width(v) { cw = v; c2d = null; },
    get height() { return ch; }, set height(v) { ch = v; c2d = null; },
    getContext(type) {
      if (type === '2d') { if (!c2d) c2d = createCanvas(cw, ch).getContext('2d'); return c2d; }
      if (type === 'webgl2') return null;
      if (type === 'webgl' || type === 'experimental-webgl') { if (!glc) glc = createGL(cw, ch, { preserveDrawingBuffer: true }); return glc; }
      return null;
    },
  };
  return e;
}
const els = {};
const viewButtons = ['anatomy', 'cutaway', 'flow', 'electrical', 'exploded'].map((v) => { const b = el('b' + v); b.dataset.view = v; return b; });
globalThis.document = {
  getElementById: (id) => (els[id] ||= el(id)),
  querySelectorAll: () => viewButtons,
  fonts: { ready: Promise.resolve() },
};
let rafs = [];
globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.matchMedia = () => ({ matches: false });
globalThis.addEventListener = (t, f) => { (listeners[t] ||= []).push(f); };
globalThis.requestAnimationFrame = (f) => { rafs.push(f); return rafs.length; };
globalThis.HTMLCanvasElement = function () {};
globalThis.self = globalThis;
let now = 0;
globalThis.performance = { now: () => now };
await import('../../js/app.js');
const tick = (n) => { for (let i = 0; i < n; i++) { now += 16.7; const r = rafs; rafs = []; r.forEach((f) => f(now)); } };
await new Promise((r) => setTimeout(r, 100));
tick(3);
await new Promise((r) => setTimeout(r, 2000));
tick(5);
els.start._l.click();
tick(120);
for (const b of viewButtons) { b._l.click(); tick(90); console.log('view', b.dataset.view, 'ok'); }
listeners.keydown.forEach((f) => f({ key: 's', target: { tagName: 'BODY' }, preventDefault() {} }));
tick(30);
listeners.keydown.forEach((f) => f({ key: 'r', target: { tagName: 'BODY' }, preventDefault() {} }));
tick(30);
console.log('phase text:', els.phase.innerHTML, '| narration:', els.narration.textContent);
console.log('smoke ok');
process.exit(0);
