// The 3D specimen: mesh, valves, conduction system, blood particles,
// shadow, and the per-frame update that ties it to the simulation.
// Works in the browser and in Node (headless-gl) for the video capture.
import { buildAnatomy, surfaceNets, spline, gradient, add, sub, mul, dot, cross, norm, len, lerp3 } from './anatomy.js';

export const INK = {
  paper: [0.949, 0.933, 0.902],
  muscle: [0.71, 0.27, 0.25],
  muscleHi: [0.86, 0.47, 0.41],
  endo: [0.89, 0.62, 0.56],
  artery: [0.84, 0.19, 0.16],
  vein: [0.2, 0.31, 0.62],
  hatchBg: [0.96, 0.84, 0.80],
  graphite: [0.12, 0.12, 0.13],
  leaflet: [0.95, 0.9, 0.8],
  spark: [1.0, 0.78, 0.18],
};

const REF_VOL = { LV: 120, RV: 128, LA: 58, RA: 62 };
const VALVE_FLOW = { mitral: ['LA', 'LV'], tricuspid: ['RA', 'RV'], aortic: ['LV', 'AO'], pulmonary: ['RV', 'PA'] };

const heartVS = `
attribute vec4 aW;
attribute vec3 aCol;
attribute vec2 aAct;
attribute float aInner;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
uniform vec4 uS;
uniform float uPulse;
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewPos;
varying vec3 vCol;
varying vec2 vAct;
varying float vInner;
varying float vVessel;
void main() {
  vec3 p = position;
  vec3 d = aW.x * (uS.x - 1.0) * (p - uC0) + aW.y * (uS.y - 1.0) * (p - uC1)
         + aW.z * (uS.z - 1.0) * (p - uC2) + aW.w * (uS.w - 1.0) * (p - uC3);
  float vessel = clamp(1.0 - (aW.x + aW.y + aW.z + aW.w), 0.0, 1.0);
  p += d + normal * uPulse * vessel * 0.12;
  vLocal = p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vViewPos = mv.xyz;
  vNormalV = normalize(normalMatrix * normal);
  vCol = aCol; vAct = aAct; vInner = aInner; vVessel = vessel;
  gl_Position = projectionMatrix * mv;
}`;

const heartFS = `
uniform vec4 uClip;
uniform float uClipSign;
uniform float uGhost;
uniform float uElec;
uniform float uCycleT;
uniform float uVStart;
uniform float uQT;
uniform float uRunning;
uniform float uOpacity;
uniform float uPx;
uniform vec3 uPaper; uniform vec3 uHatchBg; uniform vec3 uGraphite; uniform vec3 uSpark;
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewPos;
varying vec3 vCol;
varying vec2 vAct;
varying float vInner;
varying float vVessel;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  float s = dot(uClip.xyz, vLocal) + uClip.w;
  if (s * uClipSign > 0.0) discard;
  if (!gl_FrontFacing) {
    // section through tissue: printed hatch
    float h = mod(gl_FragCoord.x + gl_FragCoord.y, 6.0 * uPx);
    float line = step(h, 1.15 * uPx);
    vec3 c = mix(uHatchBg, uGraphite, line * 0.75);
    c = mix(c, uPaper, uGhost * 0.55);
    gl_FragColor = vec4(c, uOpacity * mix(1.0, 0.55, uGhost));
    return;
  }
  vec3 n = normalize(vNormalV);
  vec3 v = normalize(-vViewPos);
  vec3 L1 = normalize(vec3(-0.45, 0.75, 0.55));
  vec3 L2 = normalize(vec3(0.7, -0.2, 0.4));
  float dif = max(dot(n, L1), 0.0) * 0.78 + max(dot(n, L2), 0.0) * 0.22;
  float amb = 0.38 + 0.18 * n.y;
  vec3 hv = normalize(L1 + v);
  float spec = pow(max(dot(n, hv), 0.0), 42.0) * (0.35 + 0.25 * vVessel);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  // fibre striation and grain, subtle
  float fib = sin(dot(vLocal, vec3(2.4, 5.1, 1.7)) * 3.2 + sin(vLocal.y * 1.7) * 2.0);
  float grain = hash(floor(vLocal * 22.0)) - 0.5;
  vec3 base = vCol * (1.0 + 0.018 * fib * (1.0 - vVessel) + 0.04 * grain);
  vec3 col = base * (amb + dif * 0.85) + vec3(1.0, 0.93, 0.86) * spec;
  col = mix(col, uGraphite, rim * 0.55);
  // electrical wave
  float tAct = mix(vAct.y, uVStart + vAct.y, step(0.5, vAct.x));
  float dt = uCycleT - tAct;
  float front = exp(-pow(dt / 0.016, 2.0)) * uRunning;
  float plateau = smoothstep(0.0, 0.012, dt) * (1.0 - smoothstep(uQT * mix(0.7, 1.0, vAct.x), uQT * mix(0.7, 1.0, vAct.x) + 0.08, dt)) * uRunning;
  float tissue = 1.0 - vVessel;
  vec3 ghost = mix(uPaper * 0.92, uPaper * 0.75, rim);
  ghost = mix(ghost, vec3(0.86, 0.80, 0.74), 0.25 * tissue);
  vec3 elecCol = mix(ghost, vec3(0.93, 0.83, 0.62), plateau * tissue * 0.55);
  elecCol = mix(elecCol, uSpark, front * tissue);
  vec3 outc = mix(col, ghost, uGhost);
  outc = mix(outc, elecCol, uElec);
  float a = uOpacity * mix(1.0, 0.32 + 0.4 * rim, uGhost * (1.0 - uElec * 0.4));
  gl_FragColor = vec4(outc, a);
}`;

const flatVS = `
uniform vec4 uClip;
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewPos;
attribute float aT;
varying float vT;
void main() {
  vLocal = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  vNormalV = normalize(normalMatrix * normal);
  vT = aT;
  gl_Position = projectionMatrix * mv;
}`;

const leafletFS = `
uniform vec3 uCol;
uniform float uOpacity;
uniform vec3 uGraphite;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vec3 n = normalize(vNormalV);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(-vViewPos);
  float dif = abs(dot(n, normalize(vec3(-0.4, 0.8, 0.5))));
  float rim = pow(1.0 - abs(dot(n, v)), 2.0);
  vec3 c = uCol * (0.55 + 0.5 * dif);
  c = mix(c, uGraphite, rim * 0.45);
  gl_FragColor = vec4(c, uOpacity);
}`;

const wireFS = `
uniform float uCycleT;
uniform float uT0;
uniform float uT1;
uniform float uRunning;
uniform float uOpacity;
uniform vec3 uSpark;
uniform vec3 uGraphite;
varying float vT;
void main() {
  float tAct = mix(uT0, uT1, vT);
  float dt = uCycleT - tAct;
  float front = exp(-pow(dt / 0.012, 2.0)) * uRunning;
  float lit = smoothstep(0.0, 0.004, dt) * (1.0 - smoothstep(0.06, 0.16, dt)) * uRunning;
  vec3 c = mix(uGraphite * 1.6, vec3(0.95, 0.7, 0.2), lit * 0.7);
  c = mix(c, vec3(1.0, 0.97, 0.75), front);
  gl_FragColor = vec4(c, uOpacity);
}`;

const pointsVS = `
attribute vec3 aCol;
attribute float aSize;
uniform float uPx;
uniform float uScale;
varying vec3 vCol;
varying vec3 vLocal;
void main() {
  vCol = aCol;
  vLocal = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPx * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const pointsFS = `
uniform vec4 uClip;
uniform float uOpacity;
varying vec3 vCol;
varying vec3 vLocal;
void main() {
  if (dot(uClip.xyz, vLocal) + uClip.w > 0.0) discard;
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  float edge = smoothstep(1.0, 0.55, r);
  vec3 c = mix(vCol * 0.62, vCol * 1.08, smoothstep(0.9, 0.1, r));
  gl_FragColor = vec4(c, uOpacity * edge);
}`;

const shadowFS = `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  float a = smoothstep(1.0, 0.0, r);
  a = a * a * 0.42 + smoothstep(0.5, 0.0, r) * 0.18;
  gl_FragColor = vec4(0.16, 0.12, 0.12, a * uOpacity);
}`;
const shadowVS = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function hexOrArr(c) { return c; }

export function buildHeart(THREE, opts = {}) {
  const step = opts.step || 0.12;
  const A = buildAnatomy();
  const t0 = Date.now();
  const mesh = surfaceNets(A.sdf, A.bounds.min, A.bounds.max, step);
  const nV = mesh.positions.length / 3;

  // per-vertex attributes
  const aW = new Float32Array(nV * 4);
  const aCol = new Float32Array(nV * 3);
  const aAct = new Float32Array(nV * 2);
  const aInner = new Float32Array(nV);
  const p = [0, 0, 0];
  for (let i = 0; i < nV; i++) {
    p[0] = mesh.positions[i * 3]; p[1] = mesh.positions[i * 3 + 1]; p[2] = mesh.positions[i * 3 + 2];
    const info = A.regionInfo(p);
    aW.set(info.w, i * 4);
    const inner = A.cavity(p) > -0.25 && Math.abs(A.cavity(p)) < Math.abs(A.outer(p)) ? 1 : 0;
    aInner[i] = inner;
    let vc = INK.muscle;
    if (info.kind === 'artery' || info.kind === 'pulmVein') vc = INK.artery;
    else vc = INK.vein;
    const muscle = inner ? INK.endo : INK.muscle;
    const vw = Math.min(1, info.vessel * 1.15);
    for (let k = 0; k < 3; k++) aCol[i * 3 + k] = muscle[k] * (1 - vw) + (inner ? INK.endo[k] * 0.6 + vc[k] * 0.4 : vc[k]) * vw;
    const act = A.activation(p, info);
    aAct[i * 2] = act.isV; aAct[i * 2 + 1] = act.delay;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geo.setAttribute('aW', new THREE.BufferAttribute(aW, 4));
  geo.setAttribute('aCol', new THREE.BufferAttribute(aCol, 3));
  geo.setAttribute('aAct', new THREE.BufferAttribute(aAct, 2));
  geo.setAttribute('aInner', new THREE.BufferAttribute(aInner, 1));
  geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geo.computeBoundingSphere();
  const buildMs = Date.now() - t0;

  const vec3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const col3 = (a) => new THREE.Color(a[0], a[1], a[2]);
  const C = A.chamberCentre;
  const commonU = () => ({
    uC0: { value: vec3(C.LV) }, uC1: { value: vec3(C.RV) }, uC2: { value: vec3(C.LA) }, uC3: { value: vec3(C.RA) },
    uS: { value: new THREE.Vector4(1, 1, 1, 1) },
    uPulse: { value: 0 },
    uClip: { value: new THREE.Vector4(0, 0, 1, -100) },
    uClipSign: { value: 1 },
    uGhost: { value: 0 }, uElec: { value: 0 },
    uCycleT: { value: 0 }, uVStart: { value: 0.16 }, uQT: { value: 0.36 }, uRunning: { value: 0 },
    uOpacity: { value: 1 }, uPx: { value: opts.pixelRatio || 1 },
    uPaper: { value: col3(INK.paper) }, uHatchBg: { value: col3(INK.hatchBg) }, uGraphite: { value: col3(INK.graphite) }, uSpark: { value: col3(INK.spark) },
  });
  const makeHeartMat = () => new THREE.ShaderMaterial({
    uniforms: commonU(), vertexShader: heartVS, fragmentShader: heartFS,
    side: THREE.DoubleSide, transparent: true, depthWrite: true,
  });
  const backMat = makeHeartMat();
  const frontMat = makeHeartMat();
  frontMat.uniforms.uClipSign.value = -1;

  const root = new THREE.Group();
  const specimen = new THREE.Group();     // rotates as a whole
  root.add(specimen);
  const backHalf = new THREE.Group();
  const frontHalf = new THREE.Group();
  specimen.add(backHalf, frontHalf);
  const backMesh = new THREE.Mesh(geo, backMat);
  const frontMesh = new THREE.Mesh(geo, frontMat);
  backMesh.renderOrder = 2; frontMesh.renderOrder = 2;
  backHalf.add(backMesh);
  frontHalf.add(frontMesh);
  const frontExtras = [];
  // (coronary tubes are added once their geometry exists, below)

  // ---------- coronary vessels on the surface (positions modelled) ----------
  const coronaryGuides = [
    { kind: 'artery', r: 0.17, pts: [[0.35, 1.45, 0.75], [1.2, 0.9, 2.1], [1.75, -0.8, 2.95], [2.45, -3.2, 3.0], [3.0, -5.0, 2.5]] },            // anterior descending
    { kind: 'artery', r: 0.14, pts: [[0.75, 1.25, -0.4], [2.3, 0.8, -0.6], [3.55, -0.2, -1.2], [3.6, -1.1, -2.5], [2.8, -1.9, -3.2]] },        // circumflex
    { kind: 'artery', r: 0.16, pts: [[-0.75, 1.2, 0.7], [-2.0, 0.55, 1.75], [-3.3, -0.5, 1.35], [-3.75, -1.7, -0.1], [-2.8, -2.7, -1.5]] },   // right coronary
    { kind: 'artery', r: 0.1, pts: [[1.85, 0.2, 2.6], [3.0, -0.9, 2.2], [3.9, -2.4, 1.6]] },                                                 // diagonal
    { kind: 'artery', r: 0.09, pts: [[-3.3, -0.5, 1.35], [-2.2, -1.6, 2.6], [-0.6, -2.6, 3.0]] },                                            // marginal
    { kind: 'vein', r: 0.13, pts: [[3.2, -4.6, 2.4], [2.75, -3.0, 3.1], [2.15, -0.9, 3.05], [1.65, 0.6, 2.35], [2.6, 1.0, 0.7], [3.4, 0.2, -0.9]] }, // great cardiac vein
  ];
  function onSurface(q, lift) {
    let x = q.slice();
    for (let it = 0; it < 6; it++) {
      const d = A.outer(x);
      const g = norm(gradient(A.outer, x, 0.05));
      x = sub(x, mul(g, d));
    }
    const g = norm(gradient(A.outer, x, 0.05));
    return add(x, mul(g, lift));
  }
  const coronaryGroup = [];
  for (const cg of coronaryGuides) {
    const pts = spline(cg.pts, 10).map((q) => onSurface(q, cg.r * 0.35));
    const curve = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])));
    const segs = pts.length * 3;
    const tg = new THREE.TubeGeometry(curve, segs, cg.r, 7, false);
    const n = tg.attributes.position.count;
    const w = new Float32Array(n * 4), c = new Float32Array(n * 3), act = new Float32Array(n * 2), inn = new Float32Array(n);
    const col = cg.kind === 'artery' ? [0.8, 0.2, 0.17] : [0.27, 0.34, 0.6];
    for (let i = 0; i < n; i++) {
      const q = [tg.attributes.position.getX(i), tg.attributes.position.getY(i), tg.attributes.position.getZ(i)];
      const info = A.regionInfo(q);
      const ws = info.w[0] + info.w[1] + info.w[2] + info.w[3];
      for (let k = 0; k < 4; k++) w[i * 4 + k] = info.w[k] / ws;   // ride on the muscle, not as vessel
      c.set(col, i * 3);
      const a = A.activation(q, info); act[i * 2] = a.isV; act[i * 2 + 1] = a.delay;
    }
    tg.setAttribute('aW', new THREE.BufferAttribute(w, 4));
    tg.setAttribute('aCol', new THREE.BufferAttribute(c, 3));
    tg.setAttribute('aAct', new THREE.BufferAttribute(act, 2));
    tg.setAttribute('aInner', new THREE.BufferAttribute(inn, 1));
    coronaryGroup.push(tg);
  }
  const coronaryGeo = coronaryGroup;

  for (const tg of coronaryGeo) {
    const b = new THREE.Mesh(tg, backMat); b.renderOrder = 2; backHalf.add(b);
    const f = new THREE.Mesh(tg, frontMat); f.renderOrder = 2; frontHalf.add(f); frontExtras.push(f);
  }

  // ---------- the four-chamber section plane ----------
  const vM = A.valves.mitral.c, vT = A.valves.tricuspid.c;
  let n = norm(cross(sub(vT, A.apex), sub(vM, A.apex)));
  if (n[2] < 0) n = mul(n, -1);
  // tilt slightly so the atria are opened too
  n = norm(add(n, [0, 0.12, 0.25]));
  const planePoint = lerp3(lerp3(vM, vT, 0.5), A.apex, 0.25);
  const cutN = n;
  const cutD = -dot(n, add(planePoint, mul(n, 0.15)));
  A.cut = { n: cutN, d: cutD };

  // ---------- valves ----------
  const valveObjs = {};
  const leafMatBase = () => new THREE.ShaderMaterial({
    uniforms: { uCol: { value: col3(INK.leaflet) }, uOpacity: { value: 1 }, uGraphite: { value: col3(INK.graphite) }, uClip: { value: new THREE.Vector4(0, 0, 1, -100) } },
    vertexShader: flatVS.replace('attribute float aT;', '').replace('vT = aT;', 'vT = 0.0;'),
    fragmentShader: leafletFS, side: THREE.DoubleSide, transparent: true,
  });
  for (const key of Object.keys(A.valves)) {
    const V = A.valves[key];
    const group = new THREE.Group();
    const ax = V.axis;
    const ref = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(ax, ref)), w = cross(ax, u);
    const NU = 12, NV = 7;
    const nl = V.leaflets;
    const geoL = new THREE.BufferGeometry();
    const posL = new Float32Array(nl * (NU + 1) * (NV + 1) * 3);
    const idxL = [];
    for (let l = 0; l < nl; l++) {
      const base = l * (NU + 1) * (NV + 1);
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const a = base + i * (NV + 1) + j, b = a + NV + 1;
        idxL.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    geoL.setAttribute('position', new THREE.BufferAttribute(posL, 3));
    geoL.setIndex(idxL);
    const leafMat = leafMatBase();
    const leaflets = new THREE.Mesh(geoL, leafMat);
    leaflets.renderOrder = 3;
    group.add(leaflets);
    // annulus ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(V.r, 0.11, 8, 48), leafMatBase());
    ring.material.uniforms.uCol.value = new THREE.Color(0.86, 0.74, 0.6);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), vec3(ax));
    ring.quaternion.copy(q);
    group.add(ring);
    // chordae for the AV valves
    let chordae = null;
    if (key === 'mitral' || key === 'tricuspid') {
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nl * 4 * 2 * 3), 3));
      chordae = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xe9dcc6, transparent: true }));
      group.add(chordae);
    }
    specimen.add(group);
    valveObjs[key] = { V, group, leaflets, ring, chordae, u, w, ax, NU, NV, nl, open: 0, home: V.c, info: A.regionInfo(V.c) };
  }

  function updateValve(o, openAmt) {
    const { V, u, w, ax, NU, NV, nl } = o;
    const pos = o.leaflets.geometry.attributes.position.array;
    const r = V.r;
    const atrioV = V.name === 'mitral' || V.name === 'tricuspid';
    const Lopen = atrioV ? r * 1.25 : r * 0.95;
    const chordPts = [];
    for (let l = 0; l < nl; l++) {
      const th0 = (l / nl) * Math.PI * 2 + 0.06, th1 = ((l + 1) / nl) * Math.PI * 2 - 0.06;
      for (let i = 0; i <= NU; i++) {
        const th = th0 + (th1 - th0) * (i / NU);
        const radial = add(mul(u, Math.cos(th)), mul(w, Math.sin(th)));
        const H = mul(radial, r);
        const thMid = (th0 + th1) / 2;
        const edgeFrac = Math.abs((th - thMid) / ((th1 - th0) / 2));
        for (let j = 0; j <= NV; j++) {
          const v = j / NV;
          // closed: petals meet at the centre, AV valves bow toward the atrium,
          // semilunar cusps sag toward the ventricle like pockets
          const inward = mul(radial, -r * v * (1 - 0.12 * edgeFrac * v));
          const bowAmt = atrioV ? -0.32 : -0.42;
          const closed = add(add(H, inward), mul(ax, bowAmt * r * Math.sin(Math.PI * v * 0.95)));
          const opened = add(add(H, mul(ax, Lopen * v)), mul(radial, -r * 0.16 * Math.sin(Math.PI * v * 0.5) * (1 - edgeFrac * 0.5)));
          const P = lerp3(closed, opened, openAmt);
          const k = ((l * (NU + 1) + i) * (NV + 1) + j) * 3;
          pos[k] = P[0]; pos[k + 1] = P[1]; pos[k + 2] = P[2];
          if (o.chordae && j === NV && (i === 3 || i === 9)) chordPts.push(P);
        }
      }
    }
    o.leaflets.geometry.attributes.position.needsUpdate = true;
    o.leaflets.geometry.computeVertexNormals();
    if (o.chordae) {
      const cp = o.chordae.geometry.attributes.position.array;
      let k = 0;
      for (let c = 0; c < chordPts.length; c++) {
        const P = chordPts[c];
        const papTip = add(mul(ax, r * 2.3), mul(norm(sub(P, mul(ax, dot(P, ax)))), r * 0.55));
        for (let s = 0; s < 2; s++) {
          const q = s === 0 ? P : add(papTip, mul(u, (c % 2 ? 0.12 : -0.12)));
          cp[k++] = q[0]; cp[k++] = q[1]; cp[k++] = q[2];
        }
      }
      o.chordae.geometry.attributes.position.needsUpdate = true;
    }
  }

  // ---------- conduction system ----------
  const conduction = new THREE.Group();
  specimen.add(conduction);
  const wires = [];
  for (const path of A.conduction.paths) {
    const curve = new THREE.CatmullRomCurve3(path.pts.map(vec3));
    const segs = Math.max(12, path.pts.length * 3);
    const radius = path.name === 'purkinje' ? 0.06 : path.name === 'his' ? 0.13 : 0.1;
    const tg = new THREE.TubeGeometry(curve, segs, radius, 6, false);
    const aT = new Float32Array(tg.attributes.position.count);
    const ring = 7; // radial segments + 1
    for (let i = 0; i < aT.length; i++) aT[i] = Math.floor(i / ring) / segs;
    tg.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uCycleT: { value: 0 }, uT0: { value: 0 }, uT1: { value: 0 }, uRunning: { value: 0 }, uOpacity: { value: 0 },
        uSpark: { value: col3(INK.spark) }, uGraphite: { value: col3(INK.graphite) }, uClip: { value: new THREE.Vector4(0, 0, 1, -100) },
      },
      vertexShader: flatVS, fragmentShader: wireFS, transparent: true, depthTest: false,
    });
    const m = new THREE.Mesh(tg, mat);
    m.renderOrder = 6;
    conduction.add(m);
    wires.push({ path, mesh: m });
  }
  const nodeMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false });
  const saNode = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), nodeMat(0xffd35a));
  saNode.position.copy(vec3(A.conduction.sa));
  const avNode = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), nodeMat(0xffd35a));
  avNode.position.copy(vec3(A.conduction.avn));
  saNode.renderOrder = avNode.renderOrder = 7;
  conduction.add(saNode, avNode);

  // ---------- blood particles ----------
  const NP = opts.particles || 1400;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(NP * 3);
  const pCol = new Float32Array(NP * 3);
  const pSize = new Float32Array(NP);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aCol', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  const pMat = new THREE.ShaderMaterial({
    uniforms: { uPx: { value: opts.pixelRatio || 1 }, uScale: { value: 1100 }, uClip: { value: new THREE.Vector4(0, 0, 1, -100) }, uOpacity: { value: 0 } },
    vertexShader: pointsVS, fragmentShader: pointsFS, transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.renderOrder = 5;
  points.frustumCulled = false;
  specimen.add(points);
  // flatten each path into arc-length tables
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const paths = A.flowPaths.map((fp) => {
    const pts = [], drive = [], area = [];
    for (const sg of fp.segs) {
      for (let i = 0; i < sg.pts.length; i++) {
        if (pts.length && i === 0) continue;
        pts.push(sg.pts[i]); drive.push(sg.drive); area.push(sg.area);
      }
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + len(sub(pts[i], pts[i - 1])));
    return { ...fp, pts, drive, area, cum, total: cum[cum.length - 1] };
  });
  const totalW = paths.reduce((s, p) => s + p.weight, 0);
  const parts = [];
  for (let i = 0; i < NP; i++) {
    let r = rnd() * totalW, pi = 0;
    while (r > paths[pi].weight && pi < paths.length - 1) { r -= paths[pi].weight; pi++; }
    const path = paths[pi];
    parts.push({ path, s: rnd() * path.total, off: [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1] });
    const c = path.colour === 'venous' ? [0.25, 0.38, 0.78] : [0.9, 0.18, 0.16];
    const j = 0.85 + rnd() * 0.3;
    pCol.set([c[0] * j, c[1] * j, c[2] * j], i * 3);
    pSize[i] = 0.32 + rnd() * 0.22;
  }
  function pathPoint(path, s) {
    const cum = path.cum;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const t = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    return { p: lerp3(path.pts[lo], path.pts[hi], t), i: lo, dir: norm(sub(path.pts[hi], path.pts[lo])) };
  }
  function driveFlow(name, st) {
    const q = st.q;
    switch (name) {
      case 'ven': return Math.max(0, q.ven) * 0.5;
      case 'ra': return Math.max(0, q.ven * 0.5 + q.tricuspid) * 0.5;
      case 'tricuspid': return q.tricuspid;
      case 'pulmonary': return q.pulmonary;
      case 'pul': return Math.max(0, q.pul) * 0.5;
      case 'pv': return Math.max(0, q.pv) * 0.25;
      case 'la': return Math.max(0, q.pv * 0.6 + q.mitral) * 0.5;
      case 'mitral': return q.mitral;
      case 'aortic': return q.aortic;
      case 'aorta': return q.aortic * 0.75 + Math.max(0, q.sys) * 0.25;
      default: return 0;
    }
  }

  // ---------- shadow on the paper ----------
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 1 } }, vertexShader: shadowVS, fragmentShader: shadowFS, transparent: true, depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.6, -8.4, -0.8);
  shadow.scale.set(13, 9, 1);
  shadow.renderOrder = 0;
  root.add(shadow);

  // the specimen stands in anatomical position, turned a little toward the viewer
  specimen.position.set(-0.4, -0.6, 0);

  // ---------- per-frame state ----------
  const allHeartMats = [backMat, frontMat];
  const tmpS = [1, 1, 1, 1];
  const view = { cut: 0, ghost: 0, elec: 0, flow: 0, explode: 0, labels: 0 };

  function displace(pnt, info, S) {
    let d = [0, 0, 0];
    const keys = ['LV', 'RV', 'LA', 'RA'];
    for (let k = 0; k < 4; k++) d = add(d, mul(sub(pnt, C[keys[k]]), info.w[k] * (S[k] - 1)));
    return add(pnt, d);
  }

  function update(sim, vw, dt) {
    Object.assign(view, vw);
    const st = sim.state;
    const amp = 0.85;
    const S = ['LV', 'RV', 'LA', 'RA'].map((k) => 1 + amp * (Math.cbrt(Math.max(5, st.V[k]) / REF_VOL[k]) - 1));
    for (let k = 0; k < 4; k++) tmpS[k] = S[k];
    const T = sim.timing();
    const pulse = Math.max(-0.5, Math.min(1.2, (st.p.AO - 95) / 30));
    // section plane: slides in from in front of the specimen
    const off = (1 - view.cut) * 14;
    const clip = [cutN[0], cutN[1], cutN[2], cutD - off];
    const explodeOn = view.explode > 0.001;
    for (const m of allHeartMats) {
      const u = m.uniforms;
      u.uS.value.set(S[0], S[1], S[2], S[3]);
      u.uPulse.value = pulse;
      u.uClip.value.set(clip[0], clip[1], clip[2], explodeOn ? cutD : clip[3]);
      u.uGhost.value = view.ghost;
      u.uElec.value = view.elec;
      u.uCycleT.value = st.cycleT;
      u.uVStart.value = T.vStart;
      u.uQT.value = T.qt;
      u.uRunning.value = st.running ? 1 : 0;
      m.depthWrite = view.ghost < 0.5;
    }
    frontMesh.visible = explodeOn;
    for (const f of frontExtras) f.visible = explodeOn;
    // exploded: the front half swings open like a book and the valves lift out
    const e = easeInOut(view.explode);
    backHalf.position.set(2.6 * e, 0, -1.5 * e);
    backHalf.rotation.y = -0.35 * e;
    frontHalf.position.set(-7.5 * e, 0, 2.0 * e);
    frontHalf.rotation.y = Math.PI * 0.86 * e;
    // pivot the front half about the cut plane centre so it opens away from the back half
    frontHalf.updateMatrix();

    // valves
    let vi = 0;
    for (const key of Object.keys(valveObjs)) {
      const o = valveObjs[key];
      const openAmt = Math.max(0, Math.min(1, st.open[key]));
      updateValve(o, openAmt);
      const home = displace(o.home, o.info, S);
      const lifted = [-6.0 + vi * 4.0, 10.8, 2.5];
      const P = lerp3(home, lifted, e);
      o.group.position.set(P[0], P[1], P[2]);
      // turn lifted valves to face the viewer
      const q = new THREE.Quaternion().setFromUnitVectors(vec3(o.ax), new THREE.Vector3(0, 0.55, 0.83).normalize());
      o.group.quaternion.identity().slerp(q, e);
      o.group.scale.setScalar(1 + 0.35 * e);
      // with the section in place, only the valves behind the plane stay
      const side = dot(cutN, o.home) + cutD;
      const behind = side < 0.2 ? 1 : 1 - view.cut;
      const vis = Math.max(view.cut * behind, view.explode);
      o.leaflets.material.uniforms.uOpacity.value = Math.min(1, vis * 1.4) * (1 - view.elec * 0.7);
      o.ring.material.uniforms.uOpacity.value = Math.min(1, vis * 1.4) * (1 - view.elec * 0.7);
      if (o.chordae) o.chordae.material.opacity = Math.min(1, vis * 1.4) * (1 - e) * (1 - view.elec * 0.7);
      o.group.visible = vis > 0.01;
      vi++;
    }

    // conduction
    const vS = T.vStart;
    const parseT = (x) => (typeof x === 'number' ? x : vS + parseFloat(x.slice(1)));
    conduction.visible = view.elec > 0.01;
    for (const wv of wires) {
      const u = wv.mesh.material.uniforms;
      u.uCycleT.value = st.cycleT;
      u.uT0.value = parseT(wv.path.t0);
      u.uT1.value = parseT(wv.path.t1);
      u.uRunning.value = st.running ? 1 : 0;
      u.uOpacity.value = view.elec;
    }
    const saGlow = st.running ? Math.exp(-Math.pow(st.cycleT / 0.02, 2)) + Math.exp(-Math.pow((st.cycleT - T.rr) / 0.02, 2)) : 0;
    saNode.material.color.setRGB(0.55 + 0.45 * saGlow, 0.45 + 0.45 * saGlow, 0.2 + 0.3 * saGlow);
    saNode.material.opacity = view.elec;
    saNode.scale.setScalar(1 + saGlow * 0.6);
    const avGlow = st.running ? Math.exp(-Math.pow((st.cycleT - (vS - 0.04)) / 0.04, 2)) : 0;
    avNode.material.color.setRGB(0.55 + 0.45 * avGlow, 0.45 + 0.45 * avGlow, 0.2 + 0.3 * avGlow);
    avNode.material.opacity = view.elec;
    avNode.scale.setScalar(1 + avGlow * 0.5);

    // particles
    points.visible = view.flow > 0.01;
    pMat.uniforms.uOpacity.value = view.flow;
    pMat.uniforms.uClip.value.set(clip[0], clip[1], clip[2], clip[3] + 0.8);
    if (points.visible && dt > 0) {
      for (let i = 0; i < NP; i++) {
        const pt = parts[i];
        const loc = pathPoint(pt.path, pt.s);
        const Q = driveFlow(pt.path.drive[loc.i], st);
        const speed = Math.min(160, Q / pt.path.area[loc.i]) * 0.7 + 0.15;
        pt.s += speed * dt;
        if (pt.s >= pt.path.total) pt.s -= pt.path.total;
        const loc2 = pathPoint(pt.path, pt.s);
        const spread = Math.sqrt(pt.path.area[loc2.i] / Math.PI) * 0.62;
        const o = pt.off;
        const proj = dot(o, loc2.dir);
        const perp = sub(o, mul(loc2.dir, proj));
        let P = add(loc2.p, mul(perp, spread));
        P = displace(P, A.regionInfoFast ? A.regionInfoFast(P) : nearestChamberInfo(P), S);
        pPos[i * 3] = P[0]; pPos[i * 3 + 1] = P[1]; pPos[i * 3 + 2] = P[2];
      }
      pGeo.attributes.position.needsUpdate = true;
    }
    shadow.material.uniforms.uOpacity.value = 1 - 0.6 * view.explode;
  }

  function nearestChamberInfo(P) {
    const keys = ['LV', 'RV', 'LA', 'RA'];
    let best = 0, bd = 1e9;
    for (let k = 0; k < 4; k++) { const d = len(sub(P, C[keys[k]])); if (d < bd) { bd = d; best = k; } }
    const w = [0, 0, 0, 0];
    if (bd < 4.2) w[best] = 1 - Math.max(0, (bd - 2.8) / 1.4);
    return { w };
  }

  function easeInOut(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

  // label anchors in world space for the current view
  const tmpV = new THREE.Vector3();
  function anchors(keys, sim) {
    const st = sim.state;
    const S = ['LV', 'RV', 'LA', 'RA'].map((k) => 1 + 0.85 * (Math.cbrt(Math.max(5, st.V[k]) / REF_VOL[k]) - 1));
    const out = [];
    root.updateMatrixWorld(true);
    for (const k of keys) {
      const L = A.labels[k];
      if (!L) continue;
      let world;
      if (valveObjs[k]) {
        world = valveObjs[k].group.getWorldPosition(new THREE.Vector3());
      } else {
        const P = displace(L[2], A.regionInfo(L[2]), S);
        tmpV.set(P[0], P[1], P[2]);
        const inFront = dot(cutN, P) + cutD > 0;
        const holder = view.explode > 0.001 && inFront ? frontHalf : backHalf;
        world = tmpV.clone().applyMatrix4(holder.matrixWorld);
      }
      out.push({ key: k, en: L[0], la: L[1], world });
    }
    return out;
  }

  return {
    root, specimen, anatomy: A, view, update, anchors, buildMs,
    stats: { vertices: nV, triangles: mesh.indices.length / 3 },
    setPixelRatio(pr) {
      for (const m of allHeartMats) m.uniforms.uPx.value = pr;
      pMat.uniforms.uPx.value = pr;
    },
  };
}
