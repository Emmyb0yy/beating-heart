// Procedural heart anatomy: signed distance field, surface nets mesher,
// and the paths blood and the electrical impulse follow.
// Pure maths, no three.js. Units are centimetres.
// +x is the body's left, +y is up, +z is toward the viewer (anterior).

// ---------- small vector helpers ----------
export const v3 = (x, y, z) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function basis(axis) {
  const y = norm(axis);
  const ref = Math.abs(y[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = norm(cross(y, ref));
  const z = cross(x, y);
  return [x, y, z];
}

// ---------- primitives ----------
function ellipsoid(c, axis, r) {
  // r = [rx, ry(along axis), rz]
  const [bx, by, bz] = basis(axis);
  return { kind: 'ell', c, bx, by, bz, r, rmin: Math.min(...r) };
}
function sdEll(e, p) {
  const dx = p[0] - e.c[0], dy = p[1] - e.c[1], dz = p[2] - e.c[2];
  const bx = e.bx, by = e.by, bz = e.bz, r = e.r;
  const x = (dx * bx[0] + dy * bx[1] + dz * bx[2]) / r[0];
  const y = (dx * by[0] + dy * by[1] + dz * by[2]) / r[1];
  const z = (dx * bz[0] + dy * bz[1] + dz * bz[2]) / r[2];
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const ax = x / r[0], ay = y / r[1], az = z / r[2];
  const k1 = Math.sqrt(ax * ax + ay * ay + az * az);
  return k1 < 1e-6 ? -e.rmin : k0 * (k0 - 1) / k1;
}
function sdSeg(p, a, b, ra, rb) {
  const pax = p[0] - a[0], pay = p[1] - a[1], paz = p[2] - a[2];
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const x = pax - bax * h, y = pay - bay * h, z = paz - baz * h;
  return Math.sqrt(x * x + y * y + z * z) - (ra + (rb - ra) * h);
}
// lower bound on the distance from p to a box
function boxDist(p, bb) {
  const dx = Math.max(bb[0] - p[0], 0, p[0] - bb[3]);
  const dy = Math.max(bb[1] - p[1], 0, p[1] - bb[4]);
  const dz = Math.max(bb[2] - p[2], 0, p[2] - bb[5]);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

// Catmull-Rom through control points, returns a dense polyline
export function spline(pts, n = 10) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const f = (k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------- the specimen ----------
// Proportions follow an adult heart: about 12 cm base to apex, 8 to 9 cm wide.
// Exact shapes are modelled.
export function buildAnatomy() {
  const A = {};
  const apex = [3.1, -5.6, 2.1];
  const baseC = [-0.4, 2.0, -1.0];
  const lvAxis = norm(sub(baseC, apex));
  A.apex = apex;
  A.lvAxis = lvAxis;

  const lvC = [1.45, -1.55, 0.05];
  const lvOut = ellipsoid(lvC, lvAxis, [3.25, 4.75, 3.3]);
  const lvInC = add(lvC, mul(lvAxis, 0.45));
  const lvIn = ellipsoid(lvInC, lvAxis, [2.05, 3.85, 2.1]);

  const rvAxis = norm([-0.35, 0.92, -0.2]);
  const rvC = [-0.55, -0.9, 1.75];
  const rvOut = ellipsoid(rvC, rvAxis, [3.15, 3.75, 2.35]);
  const rvInC = add(rvC, [-0.15, 0.25, 0.15]);
  const rvIn = ellipsoid(rvInC, rvAxis, [2.62, 3.12, 1.8]);

  const laC = [0.9, 1.95, -2.75];
  const laOut = ellipsoid(laC, [0, 1, 0.1], [2.75, 1.85, 1.95]);
  const laIn = ellipsoid(laC, [0, 1, 0.1], [2.35, 1.48, 1.58]);

  const raC = [-2.85, 1.15, -0.55];
  const raOut = ellipsoid(raC, [0.15, 1, 0.1], [2.15, 2.55, 2.15]);
  const raIn = ellipsoid(raC, [0.15, 1, 0.1], [1.78, 2.15, 1.77]);

  const raAur = ellipsoid([-2.2, 2.95, 1.55], [0.6, 0.6, 0.5], [1.25, 0.85, 0.75]);
  const laAur = ellipsoid([2.85, 2.55, -0.15], [0.3, 0.4, 0.86], [0.95, 0.65, 0.95]);

  // valves: centre, flow axis (upstream to downstream), radius
  const mitral = { name: 'mitral', c: [0.95, 0.55, -1.35], axis: norm(sub(lvInC, [0.95, 1.6, -2.4])), r: 1.45, leaflets: 2 };
  const tricuspid = { name: 'tricuspid', c: [-1.7, 0.2, 0.55], axis: norm(sub(rvInC, [-2.6, 0.9, -0.2])), r: 1.55, leaflets: 3 };
  const aortic = { name: 'aortic', c: [-0.05, 1.55, -0.2], axis: norm([-0.2, 1, 0.25]), r: 1.15, leaflets: 3 };
  const pulmonary = { name: 'pulmonary', c: [0.95, 3.0, 2.0], axis: norm([0.05, 1, -0.45]), r: 1.1, leaflets: 3 };
  A.valves = { mitral, tricuspid, aortic, pulmonary };

  // vessels as dense polylines with a lumen radius
  const aortaPts = spline([aortic.c, [-0.45, 3.6, 0.35], [-0.35, 5.6, 0.45], [0.6, 7.05, -0.6], [2.4, 7.0, -2.3], [3.05, 5.2, -3.9], [3.0, 2.2, -4.5], [2.9, -0.8, -4.6]], 8);
  const ptPts = spline([pulmonary.c, [1.1, 4.4, 1.0], [1.15, 5.1, -0.9]], 8);
  const lpaPts = spline([[1.15, 5.1, -0.9], [2.6, 5.35, -1.5], [4.4, 5.0, -2.0]], 8);
  const rpaPts = spline([[1.15, 5.1, -0.9], [-0.6, 4.85, -2.45], [-2.6, 4.6, -2.9]], 8);
  const svcPts = spline([[-3.0, 3.1, -0.6], [-3.05, 5.2, -0.75], [-3.0, 7.3, -0.8]], 6);
  const ivcPts = spline([[-2.8, -0.9, -0.95], [-2.75, -2.6, -1.1], [-2.7, -4.2, -1.2]], 6);
  const pvs = [
    spline([[2.6, 2.6, -3.3], [4.0, 2.95, -3.7], [5.3, 3.15, -3.9]], 5),
    spline([[2.6, 1.35, -3.35], [4.0, 1.1, -3.8], [5.35, 0.9, -4.0]], 5),
    spline([[-0.7, 2.6, -3.5], [-1.9, 3.0, -4.2], [-2.9, 3.25, -4.7]], 5),
    spline([[-0.7, 1.35, -3.55], [-1.9, 1.0, -4.3], [-2.9, 0.75, -4.8]], 5),
  ];
  const branches = [
    spline([[0.25, 7.1, -0.35], [0.05, 8.2, -0.2], [-0.25, 9.0, -0.1]], 4),
    spline([[1.15, 7.3, -1.0], [1.25, 8.3, -1.1], [1.3, 9.0, -1.15]], 4),
    spline([[2.05, 7.15, -1.85], [2.5, 8.1, -2.05], [2.8, 8.9, -2.15]], 4),
  ];
  const vessels = [
    { name: 'aorta', pts: aortaPts, r: 1.3, r1: 1.05, kind: 'artery', wall: 0.28 },
    { name: 'pulmonaryTrunk', pts: ptPts, r: 1.25, r1: 1.2, kind: 'pulmArtery', wall: 0.25 },
    { name: 'lpa', pts: lpaPts, r: 1.0, r1: 0.85, kind: 'pulmArtery', wall: 0.22 },
    { name: 'rpa', pts: rpaPts, r: 1.0, r1: 0.85, kind: 'pulmArtery', wall: 0.22 },
    { name: 'svc', pts: svcPts, r: 0.95, r1: 0.95, kind: 'vein', wall: 0.2 },
    { name: 'ivc', pts: ivcPts, r: 1.05, r1: 1.05, kind: 'vein', wall: 0.2 },
    ...pvs.map((pts, i) => ({ name: 'pv' + i, pts, r: 0.62, r1: 0.6, kind: 'pulmVein', wall: 0.18 })),
    ...branches.map((pts, i) => ({ name: 'br' + i, pts, r: [0.62, 0.45, 0.5][i], r1: [0.55, 0.42, 0.46][i], kind: 'artery', wall: 0.18 })),
  ];
  for (const v of vessels) {
    v.segs = [];
    const n = v.pts.length;
    for (let i = 0; i < n - 1; i++) {
      const t0 = i / (n - 1), t1 = (i + 1) / (n - 1);
      v.segs.push([v.pts[i], v.pts[i + 1], v.r + (v.r1 - v.r) * t0, v.r + (v.r1 - v.r) * t1]);
    }
    // lumen pokes out past the wall so the cut ends read as open rings
    const last = v.pts[n - 1], prev = v.pts[n - 2];
    v.endDir = norm(sub(last, prev));
    v.endPt = last;
    v.lumenEnd = add(last, mul(v.endDir, 0.6));
    v.wall = Math.max(v.wall, 0.3);
    const bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (const q of [...v.pts, v.lumenEnd]) for (let k = 0; k < 3; k++) { bb[k] = Math.min(bb[k], q[k]); bb[k + 3] = Math.max(bb[k + 3], q[k]); }
    v.bb = bb;
    v.rmax = Math.max(v.r, v.r1) + v.wall;
  }
  A.vessels = vessels;

  // channels from chamber cavities through each valve
  const channels = [
    [[0.95, 1.6, -2.4], add(mitral.c, mul(mitral.axis, 1.4)), mitral.r],
    [[-2.6, 0.9, -0.2], add(tricuspid.c, mul(tricuspid.axis, 1.4)), tricuspid.r],
    [add(lvInC, mul(lvAxis, 1.0)), add(aortic.c, mul(aortic.axis, 0.6)), aortic.r],
    [add(rvInC, [0.8, 1.2, 0.0]), add(pulmonary.c, mul(pulmonary.axis, 0.6)), pulmonary.r],
  ];

  const chambersOut = { LV: lvOut, RV: rvOut, LA: laOut, RA: raOut };
  const chambersIn = { LV: lvIn, RV: rvIn, LA: laIn, RA: raIn };
  A.chamberCentre = { LV: add(lvInC, mul(lvAxis, -0.6)), RV: rvInC, LA: laC, RA: raC };

  function outer(p) {
    let d = sdEll(lvOut, p);
    d = smin(d, sdEll(rvOut, p), 0.9);
    d = smin(d, sdEll(laOut, p), 1.0);
    d = smin(d, sdEll(raOut, p), 1.0);
    d = smin(d, sdEll(raAur, p), 0.6);
    d = smin(d, sdEll(laAur, p), 0.5);
    for (const ch of channels) d = smin(d, sdSeg(p, ch[0], ch[1], ch[2] + 0.35, ch[2] + 0.35), 0.6);
    for (const v of vessels) {
      if (boxDist(p, v.bb) - v.rmax > d + 0.5) continue;
      let dv = 1e9;
      for (const s of v.segs) dv = Math.min(dv, sdSeg(p, s[0], s[1], s[2] + v.wall, s[3] + v.wall));
      // cut square at the end, like a dissected specimen
      dv = Math.max(dv, (p[0] - v.endPt[0]) * v.endDir[0] + (p[1] - v.endPt[1]) * v.endDir[1] + (p[2] - v.endPt[2]) * v.endDir[2]);
      d = smin(d, dv, 0.45);
    }
    return d;
  }
  function cavity(p) {
    const dLVo = sdEll(lvOut, p);
    let c = sdEll(lvIn, p);
    c = Math.min(c, Math.max(sdEll(rvIn, p), -(dLVo + 0.05)));
    c = Math.min(c, sdEll(laIn, p));
    c = Math.min(c, Math.max(sdEll(raIn, p), -(sdEll(laOut, p) + 0.0)));
    c = Math.min(c, Math.max(sdEll(raAur, p) + 0.35, -dLVo));
    for (const ch of channels) c = Math.min(c, sdSeg(p, ch[0], ch[1], ch[2], ch[2]));
    for (const v of vessels) {
      if (boxDist(p, v.bb) - v.rmax > c) continue;
      for (let i = 0; i < v.segs.length; i++) {
        const s = v.segs[i];
        const b = i === v.segs.length - 1 ? v.lumenEnd : s[1];
        c = Math.min(c, sdSeg(p, s[0], b, s[2], s[3]));
      }
    }
    return c;
  }
  A.outer = outer;
  A.cavity = cavity;
  A.sdf = (p) => Math.max(outer(p), -cavity(p));

  // region weights for the beat: chamber membership (LV, RV, LA, RA) and vessel kind
  A.regionInfo = (p) => {
    const d = { LV: sdEll(lvOut, p), RV: sdEll(rvOut, p), LA: sdEll(laOut, p), RA: Math.min(sdEll(raOut, p), sdEll(raAur, p)) };
    d.LA = Math.min(d.LA, sdEll(laAur, p));
    let dv = 1e9, kind = null, vname = null;
    for (const v of vessels) {
      for (const s of v.segs) {
        const x = sdSeg(p, s[0], s[1], s[2] + v.wall, s[3] + v.wall);
        if (x < dv) { dv = x; kind = v.kind; vname = v.name; }
      }
    }
    const r = {};
    let sum = 0;
    for (const k of ['LV', 'RV', 'LA', 'RA']) { r[k] = Math.exp(-Math.max(0, d[k]) / 0.45); sum += r[k]; }
    const rv = Math.exp(-Math.max(0, dv) / 0.45) * 1.3;
    sum += rv;
    return {
      w: [r.LV / sum, r.RV / sum, r.LA / sum, r.RA / sum],
      vessel: rv / sum, kind, vname, d, dv,
    };
  };

  // bounds of the specimen
  A.bounds = { min: [-5.6, -6.9, -6.2], max: [6.3, 9.6, 4.6] };

  // ---------- electrical system (modelled positions) ----------
  const sa = [-2.75, 3.15, 0.15];
  const avn = [-1.2, 0.95, -0.75];
  const his = [-0.55, 0.35, -0.2];
  const septTop = [-0.15, -0.25, 0.2];
  const septMid = lerp3(septTop, apex, 0.45);
  const apexIn = lerp3(septTop, apex, 0.86);
  A.conduction = {
    sa, avn, his,
    paths: [
      { name: 'internodal', pts: spline([sa, [-2.4, 2.2, 0.0], [-1.8, 1.5, -0.4], avn], 6), t0: 0.0, t1: 0.045 },
      { name: 'bachmann', pts: spline([sa, [-1.3, 2.85, -1.1], [0.6, 2.7, -2.0], [2.2, 2.3, -2.6]], 6), t0: 0.0, t1: 0.05 },
      { name: 'his', pts: spline([avn, his, septTop], 5), t0: 'v-0.03', t1: 'v+0.0' },
      { name: 'leftBundle', pts: spline([septTop, add(septMid, [0.55, 0.15, -0.45]), add(apexIn, [0.35, 0.1, -0.35])], 8), t0: 'v+0.0', t1: 'v+0.025' },
      { name: 'rightBundle', pts: spline([septTop, add(septMid, [-0.5, 0.0, 0.55]), add(apexIn, [-0.45, -0.05, 0.3])], 8), t0: 'v+0.0', t1: 'v+0.027' },
    ],
  };
  // Purkinje fibres fan out from the apex up the ventricular walls
  const pk = [];
  const ab = basis(lvAxis);
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const dir = norm(add(mul(ab[0], Math.cos(ang)), mul(ab[2], Math.sin(ang))));
    const start = add(apexIn, mul(dir, 0.5));
    const mid = add(add(apexIn, mul(lvAxis, 2.2)), mul(dir, 1.9));
    const end = add(add(apexIn, mul(lvAxis, 4.4)), mul(dir, 2.1));
    pk.push({ name: 'purkinje', pts: spline([start, mid, end], 6), t0: 'v+0.025', t1: 'v+0.06' });
  }
  A.conduction.paths.push(...pk);

  // activation delay map for a surface point: atria from the SA node,
  // ventricles from apex to base after the AV delay (modelled)
  A.activation = (p, info) => {
    const atrial = info.w[2] + info.w[3];
    const vent = info.w[0] + info.w[1];
    const dSA = len(sub(p, sa));
    const tA = Math.min(0.095, dSA / 95);                 // ~ 95 cm/s across the atria
    const h = dot(sub(p, apex), lvAxis);                   // height above the apex along the long axis
    const tV = 0.012 + Math.max(0, h) / 10.5 * 0.055 + (info.d.RV < info.d.LV ? 0.004 : 0);
    const isV = vent / Math.max(1e-6, atrial + vent);
    return { isV, delay: isV > 0.5 ? tV : tA, tissue: 1 - info.vessel };
  };

  // ---------- blood paths ----------
  const lvApexIn = add(apex, mul(lvAxis, 2.3));
  const rvApexIn = add(rvInC, [0.4, -2.0, -0.1]);
  const seg = (pts, drive, area) => ({ pts, drive, area });
  A.flowPaths = [
    { colour: 'venous', weight: 0.5, segs: [
      seg(svcPts.slice().reverse(), 'ven', 2.8),
      seg(spline([svcPts[0], raC, tricuspid.c], 6), 'ra', 10),
      seg(spline([tricuspid.c, add(tricuspid.c, mul(tricuspid.axis, 1.8)), rvApexIn], 6), 'tricuspid', 9),
      seg(spline([rvApexIn, add(rvInC, [0.5, 0.6, 0.2]), pulmonary.c], 6), 'pulmonary', 7),
      seg(ptPts, 'pulmonary', 5),
      seg(lpaPts, 'pul', 3.2),
    ] },
    { colour: 'venous', weight: 0.5, segs: [
      seg(ivcPts.slice().reverse(), 'ven', 3.4),
      seg(spline([ivcPts[0], raC, tricuspid.c], 6), 'ra', 10),
      seg(spline([tricuspid.c, add(tricuspid.c, mul(tricuspid.axis, 1.8)), rvApexIn], 6), 'tricuspid', 9),
      seg(spline([rvApexIn, add(rvInC, [0.5, 0.6, 0.2]), pulmonary.c], 6), 'pulmonary', 7),
      seg(ptPts, 'pulmonary', 5),
      seg(rpaPts, 'pul', 3.2),
    ] },
    ...pvs.map((pts) => ({ colour: 'arterial', weight: 0.25, segs: [
      seg(pts.slice().reverse(), 'pv', 1.4),
      seg(spline([pts[0], laC, mitral.c], 6), 'la', 9),
      seg(spline([mitral.c, add(mitral.c, mul(mitral.axis, 2.0)), lvApexIn], 6), 'mitral', 8),
      seg(spline([lvApexIn, add(lvInC, [-0.7, 0.4, 0.5]), aortic.c], 6), 'aortic', 6),
      seg(aortaPts, 'aorta', 5.2),
    ] })),
  ];
  // unique RPA/LPA split for the first path
  A.flowPaths[0].segs[5] = seg(lpaPts, 'pul', 3.2);

  // labels: [key, English, Latin, anchor]
  A.labels = {
    RA: ['Right atrium', 'atrium dextrum', add(raC, [-1.4, 0.2, 0.4])],
    LA: ['Left atrium', 'atrium sinistrum', add(laC, [1.2, 0.1, 0.2])],
    RV: ['Right ventricle', 'ventriculus dexter', add(rvC, [-0.6, -0.8, 0.6])],
    LV: ['Left ventricle', 'ventriculus sinister', add(lvC, [1.4, -0.6, 0.4])],
    aorta: ['Aorta', 'aorta', aortaPts[Math.floor(aortaPts.length * 0.36)]],
    pt: ['Pulmonary trunk', 'truncus pulmonalis', ptPts[Math.floor(ptPts.length * 0.6)]],
    svc: ['Superior vena cava', 'vena cava superior', svcPts[Math.floor(svcPts.length * 0.7)]],
    ivc: ['Inferior vena cava', 'vena cava inferior', ivcPts[Math.floor(ivcPts.length * 0.6)]],
    pv: ['Pulmonary veins', 'venae pulmonales', pvs[0][3]],
    apex: ['Apex', 'apex cordis', apex],
    septum: ['Septum', 'septum interventriculare', lerp3(septTop, apex, 0.4)],
    mitral: ['Mitral valve', 'valva mitralis', mitral.c],
    tricuspid: ['Tricuspid valve', 'valva tricuspidalis', tricuspid.c],
    aortic: ['Aortic valve', 'valva aortae', aortic.c],
    pulmonary: ['Pulmonary valve', 'valva trunci pulmonalis', pulmonary.c],
    sa: ['Sinoatrial node', 'nodus sinuatrialis', sa],
    avn: ['AV node', 'nodus atrioventricularis', avn],
    his: ['Bundle of His', 'fasciculus atrioventricularis', his],
    purkinje: ['Purkinje fibres', 'rami subendocardiales', lerp3(apexIn, add(apexIn, mul(lvAxis, 3)), 0.6)],
  };
  return A;
}

// ---------- surface nets mesher ----------
export function surfaceNets(f, bmin, bmax, step) {
  const nx = Math.ceil((bmax[0] - bmin[0]) / step) + 1;
  const ny = Math.ceil((bmax[1] - bmin[1]) / step) + 1;
  const nz = Math.ceil((bmax[2] - bmin[2]) / step) + 1;
  const vals = new Float32Array(nx * ny * nz);
  const idx = (x, y, z) => x + nx * (y + ny * z);
  const p = [0, 0, 0];
  // coarse pass, then exact values only near the surface
  const K = 4;
  const cx = Math.ceil((nx - 1) / K) + 2, cy = Math.ceil((ny - 1) / K) + 2, cz = Math.ceil((nz - 1) / K) + 2;
  const coarse = new Float32Array(cx * cy * cz);
  for (let z = 0; z < cz; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
    p[0] = bmin[0] + x * K * step; p[1] = bmin[1] + y * K * step; p[2] = bmin[2] + z * K * step;
    coarse[x + cx * (y + cy * z)] = f(p);
  }
  const band = K * step * 2.2;
  for (let z = 0; z < nz; z++) {
    const gz = z / K, z0 = Math.floor(gz), fz = gz - z0;
    p[2] = bmin[2] + z * step;
    for (let y = 0; y < ny; y++) {
      const gy = y / K, y0 = Math.floor(gy), fy = gy - y0;
      p[1] = bmin[1] + y * step;
      for (let x = 0; x < nx; x++) {
        const gx = x / K, x0 = Math.floor(gx), fx = gx - x0;
        const o = x0 + cx * (y0 + cy * z0);
        const c000 = coarse[o], c100 = coarse[o + 1], c010 = coarse[o + cx], c110 = coarse[o + cx + 1];
        const o2 = o + cx * cy;
        const c001 = coarse[o2], c101 = coarse[o2 + 1], c011 = coarse[o2 + cx], c111 = coarse[o2 + cx + 1];
        const minAbs = Math.min(Math.abs(c000), Math.abs(c100), Math.abs(c010), Math.abs(c110), Math.abs(c001), Math.abs(c101), Math.abs(c011), Math.abs(c111));
        if (minAbs > band) {
          const a0 = c000 * (1 - fx) + c100 * fx, a1 = c010 * (1 - fx) + c110 * fx;
          const b0 = c001 * (1 - fx) + c101 * fx, b1 = c011 * (1 - fx) + c111 * fx;
          vals[idx(x, y, z)] = (a0 * (1 - fy) + a1 * fy) * (1 - fz) + (b0 * (1 - fy) + b1 * fy) * fz;
        } else {
          p[0] = bmin[0] + x * step;
          vals[idx(x, y, z)] = f(p);
        }
      }
    }
  }
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (x, y, z) => x + (nx - 1) * (y + (ny - 1) * z);
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let inside = 0;
    for (let i = 0; i < 8; i++) {
      const c = corners[i];
      cv[i] = vals[idx(x + c[0], y + c[1], z + c[2])];
      if (cv[i] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      const va = cv[a], vb = cv[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      const ca = corners[a], cb = corners[b];
      sx += ca[0] + (cb[0] - ca[0]) * t;
      sy += ca[1] + (cb[1] - ca[1]) * t;
      sz += ca[2] + (cb[2] - ca[2]) * t;
      n++;
    }
    cellVert[cidx(x, y, z)] = pos.length / 3;
    pos.push(bmin[0] + (x + sx / n) * step, bmin[1] + (y + sy / n) * step, bmin[2] + (z + sz / n) * step);
  }
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d);
  };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const v0 = vals[idx(x, y, z)];
    // edge along +x
    const vx = vals[idx(x + 1, y, z)];
    if ((v0 < 0) !== (vx < 0)) quad(cellVert[cidx(x, y - 1, z - 1)], cellVert[cidx(x, y, z - 1)], cellVert[cidx(x, y, z)], cellVert[cidx(x, y - 1, z)], v0 >= 0);
    const vy = vals[idx(x, y + 1, z)];
    if ((v0 < 0) !== (vy < 0)) quad(cellVert[cidx(x - 1, y, z - 1)], cellVert[cidx(x - 1, y, z)], cellVert[cidx(x, y, z)], cellVert[cidx(x, y, z - 1)], v0 >= 0);
    const vz = vals[idx(x, y, z + 1)];
    if ((v0 < 0) !== (vz < 0)) quad(cellVert[cidx(x - 1, y - 1, z)], cellVert[cidx(x, y - 1, z)], cellVert[cidx(x, y, z)], cellVert[cidx(x - 1, y, z)], v0 >= 0);
  }
  // gradient from the sampled grid, for smooth normals and consistent winding
  const positions = new Float32Array(pos);
  const normals = new Float32Array(pos.length);
  const val = (x, y, z) => vals[idx(Math.max(0, Math.min(nx - 1, x)), Math.max(0, Math.min(ny - 1, y)), Math.max(0, Math.min(nz - 1, z)))];
  for (let i = 0; i < positions.length; i += 3) {
    const gx = (positions[i] - bmin[0]) / step, gy = (positions[i + 1] - bmin[1]) / step, gz = (positions[i + 2] - bmin[2]) / step;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
    const fx = gx - x0, fy = gy - y0, fz = gz - z0;
    let nxv = 0, nyv = 0, nzv = 0;
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let ii = 0; ii < 2; ii++) {
      const w = (ii ? fx : 1 - fx) * (j ? fy : 1 - fy) * (k ? fz : 1 - fz);
      const X = x0 + ii, Y = y0 + j, Z = z0 + k;
      nxv += w * (val(X + 1, Y, Z) - val(X - 1, Y, Z));
      nyv += w * (val(X, Y + 1, Z) - val(X, Y - 1, Z));
      nzv += w * (val(X, Y, Z + 1) - val(X, Y, Z - 1));
    }
    const l = Math.hypot(nxv, nyv, nzv) || 1;
    normals[i] = nxv / l; normals[i + 1] = nyv / l; normals[i + 2] = nzv / l;
  }
  const indices = new Uint32Array(tris);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const cx_ = uy * vz - uz * vy, cy_ = uz * vx - ux * vz, cz_ = ux * vy - uy * vx;
    const g = cx_ * (normals[a] + normals[b] + normals[c]) + cy_ * (normals[a + 1] + normals[b + 1] + normals[c + 1]) + cz_ * (normals[a + 2] + normals[b + 2] + normals[c + 2]);
    if (g < 0) { const tmp = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = tmp; }
  }
  return { positions, normals, indices };
}

export function gradient(f, p, h = 0.03) {
  const g = [
    f([p[0] + h, p[1], p[2]]) - f([p[0] - h, p[1], p[2]]),
    f([p[0], p[1] + h, p[2]]) - f([p[0], p[1] - h, p[2]]),
    f([p[0], p[1], p[2] + h]) - f([p[0], p[1], p[2] - h]),
  ];
  return norm(g);
}
