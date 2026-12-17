// Camera, view blending and callouts. Shared by the page and the video,
// so a view looks the same in both.
import { VIEW_LABELS } from './instruments.js';

export const VIEWS = {
  anatomy: { cut: 0, ghost: 0, elec: 0, flow: 0, explode: 0, name: 'Anatomy', latin: 'facies sternocostalis' },
  cutaway: { cut: 1, ghost: 0, elec: 0, flow: 0, explode: 0, name: 'Cutaway', latin: 'sectio quattuor cavorum' },
  flow: { cut: 1, ghost: 1, elec: 0, flow: 1, explode: 0, name: 'Blood flow', latin: 'circulatio sanguinis' },
  electrical: { cut: 1, ghost: 0, elec: 1, flow: 0, explode: 0, name: 'Electrical', latin: 'systema conducens cordis' },
  exploded: { cut: 0, ghost: 0, elec: 0, flow: 0, explode: 1, name: 'Exploded', latin: 'partes separatae' },
};
export const VIEW_ORDER = ['anatomy', 'cutaway', 'flow', 'electrical', 'exploded'];

export function createDirector(THREE, heart, opts = {}) {
  const camera = new THREE.PerspectiveCamera(opts.fov || 30, 1, 1, 400);
  const scene = new THREE.Scene();
  scene.add(heart.root);
  const n = heart.anatomy.cut.n;
  const yawCut = Math.atan2(n[0], n[2]);
  const pitchCut = Math.asin(Math.max(-0.6, Math.min(0.6, n[1])));
  const CAM = {
    anatomy: { yaw: 0.0, pitch: 0.05, dist: 45, ty: 1.0 },
    cutaway: { yaw: yawCut, pitch: pitchCut * 0.6 + 0.04, dist: 43, ty: 0.6 },
    flow: { yaw: yawCut, pitch: pitchCut * 0.6 + 0.04, dist: 43, ty: 0.6 },
    electrical: { yaw: yawCut, pitch: pitchCut * 0.6 + 0.04, dist: 43, ty: 0.2 },
    exploded: { yaw: 0.1, pitch: 0.12, dist: 64, ty: 3.6 },
  };
  const mix = { cut: 0, ghost: 0, elec: 0, flow: 0, explode: 0 };
  const cam = { ...CAM.anatomy };
  let view = 'anatomy';
  let labelAlpha = 0, sinceChange = 10;
  const drag = { yaw: 0, pitch: 0 };
  let clock = 0;
  let aspectShift = opts.aspectShift || 0;

  function setView(v) {
    if (!VIEWS[v] || v === view) return;
    view = v; sinceChange = 0;
  }
  function update(dt, sim, wallDt = dt) {
    clock += wallDt;
    sinceChange += wallDt;
    const T = VIEWS[view];
    const k = 1 - Math.exp(-wallDt * 3.2);
    for (const key of Object.keys(mix)) {
      // the exploded view folds back before the cut slides in, and the other way round
      let target = T[key];
      if (key === 'cut' && mix.explode > 0.15) target = 0;
      if (key === 'explode' && view !== 'exploded' && mix.explode > 0) target = 0;
      if (key === 'explode' && view === 'exploded' && mix.cut > 0.2) target = 0;
      mix[key] += (target - mix[key]) * k;
      if (Math.abs(mix[key] - target) < 1e-3) mix[key] = target;
    }
    const C = CAM[view];
    const kc = 1 - Math.exp(-wallDt * 2.4);
    for (const key of ['yaw', 'pitch', 'dist', 'ty']) cam[key] += (C[key] - cam[key]) * kc;
    heart.update(sim, mix, dt);
    // gentle sway so the specimen reads as solid
    const sway = Math.sin(clock * 2 * Math.PI / 26) * 0.22 * (opts.sway ?? 1);
    const yaw = cam.yaw + sway + drag.yaw;
    const pitch = Math.max(-0.5, Math.min(0.7, cam.pitch + drag.pitch));
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * cam.dist,
      cam.ty + Math.sin(pitch) * cam.dist,
      Math.cos(yaw) * Math.cos(pitch) * cam.dist,
    );
    camera.lookAt(0, cam.ty, 0);
    if (aspectShift) {
      // keep the specimen to one side of the frame, where the layout wants it
      camera.setViewOffset(1000, 1000 / camera.aspect, -aspectShift * 1000, 0, 1000, 1000 / camera.aspect);
    }
    // callouts fade out while a view changes and back in when it settles
    const settled = sinceChange > 0.9 ? 1 : 0;
    labelAlpha += ((settled ? 1 : 0) - labelAlpha) * (1 - Math.exp(-wallDt * (settled ? 4 : 14)));
  }
  function resize(w, h) {
    camera.aspect = w / h;
    // fit the specimen to whichever side of the frame is shorter
    const baseFov = opts.fov || 30;
    camera.fov = w / h < 0.9 ? baseFov * (0.9 / (w / h)) ** 0.85 : baseFov;
    camera.updateProjectionMatrix();
  }
  const tmp = new THREE.Vector3();
  function labelItems(w, h, sim, keys) {
    const list = heart.anchors(keys || VIEW_LABELS[view], sim);
    camera.updateMatrixWorld();
    return list.map((it) => {
      tmp.copy(it.world).project(camera);
      return { en: it.en, la: it.la, x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h, key: it.key };
    }).filter((it) => it.x > -20 && it.x < w + 20 && it.y > -20 && it.y < h + 20);
  }
  return {
    scene, camera, mix, cam, drag,
    get view() { return view; },
    get labelAlpha() { return labelAlpha; },
    setView, update, resize, labelItems,
    setAspectShift(v) { aspectShift = v; },
  };
}
