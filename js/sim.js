// Cardiac cycle simulation. Pure module: no DOM, no three.js.
// A closed-loop lumped model of the circulation: four chambers with
// time-varying elastance, four one-way valves, and compliant systemic
// and pulmonary vessels. Units: mL, mmHg, seconds.
//
// Published reference values (adult at rest, standard physiology texts):
//   heart rate 60 to 100 bpm, stroke volume about 70 mL,
//   end-diastolic volume about 120 mL, end-systolic volume about 50 mL,
//   ejection fraction about 60 %, cardiac output about 5 L/min,
//   aortic pressure about 120/80 mmHg, pulmonary artery about 25/10 mmHg,
//   PR interval 120 to 200 ms, QRS 80 to 100 ms.
// Everything else here (elastances, compliances, resistances, timing
// laws, the effort coupling) is MODELLED and tuned to land on those values.

export const PUBLISHED = {
  restingHR: [60, 100],
  strokeVolume: 70,
  edv: 120,
  esv: 50,
  ejectionFraction: 0.6,
  cardiacOutputLmin: 5,
  aortic: [120, 80],
  pulmonary: [25, 10],
  prInterval: [0.12, 0.2],
  qrs: [0.08, 0.1],
};

const BASE = {
  // chambers: Emax, Emin (mmHg/mL), unstressed volume V0 (mL)
  LV: { emax: 2.99, emin: 0.08, v0: 10 },
  RV: { emax: 0.52, emin: 0.045, v0: 12 },
  LA: { emax: 0.22, emin: 0.15, v0: 4 },
  RA: { emax: 0.18, emin: 0.11, v0: 4 },
  // vessels: compliance (mL/mmHg), unstressed volume
  AO: { c: 1.392, v0: 600 },     // systemic arteries
  SV: { c: 62, v0: 2700 },      // systemic veins
  PA: { c: 2.92, v0: 120 },      // pulmonary arteries
  PV: { c: 18, v0: 250 },       // pulmonary veins
  // resistances (mmHg s/mL)
  rSys: 1.119, rVen: 0.028, rPul: 0.0837, rPv: 0.012,
  rMitral: 0.0045, rAortic: 0.0055, rTricuspid: 0.0035, rPulmonic: 0.005,
  totalVolume: 4752,
};

const VALVES = ['mitral', 'aortic', 'tricuspid', 'pulmonary'];

// Smooth activation curve for a chamber: rises over tp, relaxes over tr.
function activation(tau, tp, tr) {
  if (tau < 0) return 0;
  if (tau < tp) return 0.5 * (1 - Math.cos(Math.PI * tau / tp));
  if (tau < tp + tr) return 0.5 * (1 + Math.cos(Math.PI * (tau - tp) / tr));
  return 0;
}

function deepAssign(a, b) {
  for (const k in b) {
    if (b[k] && typeof b[k] === 'object') deepAssign(a[k], b[k]); else a[k] = b[k];
  }
}

function gauss(t, mu, s) {
  const x = (t - mu) / s;
  return Math.exp(-0.5 * x * x);
}

export function createHeartSim(opts = {}) {
  const P = JSON.parse(JSON.stringify(BASE));
  if (opts.params) deepAssign(P, opts.params);
  const dtMax = opts.dt || 0.0002;

  const s = {
    t: 0,            // simulated seconds since creation
    running: false,
    effort: opts.effort ?? 0.1,     // 0 rest .. 1 sprint (lever)
    hr: 72,
    hrTarget: 72,
    drive: 0.1,      // smoothed sympathetic drive
    cycleT: 0,       // time since last SA node discharge
    rr: 60 / 72,
    beat: 0,         // beat counter
    sinceStart: 0,   // beats since the last start
    timing: null,
    V: { LA: 0, LV: 0, RA: 0, RV: 0, AO: 0, SV: 0, PA: 0, PV: 0 },
    p: { LA: 0, LV: 0, RA: 0, RV: 0, AO: 0, SV: 0, PA: 0, PV: 0 },
    q: { mitral: 0, aortic: 0, tricuspid: 0, pulmonary: 0, sys: 0, ven: 0, pul: 0, pv: 0 },
    open: { mitral: 0, aortic: 0, tricuspid: 0, pulmonary: 0 }, // 0..1 smoothed leaflet opening
    isOpen: { mitral: false, aortic: false, tricuspid: false, pulmonary: false },
    act: { LA: 0, LV: 0, RA: 0, RV: 0 },
    ecg: 0,
    // per-beat measurements (last complete beat)
    meas: { edv: 120, esv: 50, sv: 70, ef: 0.58, co: 5, aoSys: 120, aoDia: 80, paSys: 25, paDia: 10, lvMax: 120, rvMax: 25, edp: 8 },
    work: { lvMax: 0, lvMinV: 1e9, lvMaxV: 0, aoMax: 0, aoMin: 1e9, paMax: 0, paMin: 1e9, rvMax: 0, edv: 0, edp: 0 },
    flowSV: 0, // mL ejected this beat
    heat: 0,
  };

  // Initial fill: distribute total volume at a common filling pressure.
  (function initFill() {
    const pMean = 7;
    s.V.LV = P.LV.v0 + pMean / P.LV.emin;
    s.V.RV = P.RV.v0 + pMean / P.RV.emin;
    s.V.LA = P.LA.v0 + pMean / P.LA.emin;
    s.V.RA = P.RA.v0 + pMean / P.RA.emin;
    s.V.AO = P.AO.v0 + pMean * P.AO.c;
    s.V.PA = P.PA.v0 + pMean * P.PA.c;
    s.V.PV = P.PV.v0 + pMean * P.PV.c;
    const rest = P.totalVolume - (s.V.LV + s.V.RV + s.V.LA + s.V.RA + s.V.AO + s.V.PA + s.V.PV);
    s.V.SV = rest;
  })();

  const listeners = [];
  const events = [];
  function emit(type, extra) {
    const e = { type, t: s.t, beat: s.beat, ...extra };
    events.push(e);
    for (const fn of listeners) fn(e);
  }

  function timingFor(hr, drive) {
    const rr = 60 / hr;
    const pr = 0.165 - 0.045 * drive;                 // modelled, inside the published 120 to 200 ms
    const qt = 0.39 * Math.sqrt(rr);                  // Bazett relation, QTc 390 ms (modelled)
    return {
      rr, pr, qt,
      aStart: 0.035, aTp: 0.09, aTr: 0.10,             // atrial systole
      vStart: pr,                                       // ventricular depolarisation
      vTp: 0.68 * qt, vTr: 0.42 * qt,                   // ventricular contraction
      pPeak: 0.055, qrs: pr + 0.045, tPeak: pr + qt - 0.085,
    };
  }

  function effortParams(drive) {
    // the lever's resting notch (0.1, 72 bpm) is the calibrated resting state
    const d = (drive - 0.1) / 0.9;
    return {
      emaxL: P.LV.emax * (1 + 2.0 * d),
      emaxR: P.RV.emax * (1 + 1.3 * d),
      rSys: P.rSys / (1 + 2.4 * d),
      rPul: P.rPul * (1 - 0.3 * d),
      svV0: P.SV.v0 - 1000 * d,     // venoconstriction and the muscle pump
    };
  }

  function computePressures(ep) {
    const T = s.timing;
    const tc = s.cycleT;
    const aA = s.running ? activation(tc - T.aStart, T.aTp, T.aTr) : 0;
    const aV = s.running ? activation(tc - T.vStart, T.vTp, T.vTr) : 0;
    // A beat that started before a fast change can still be relaxing: keep last cycle tail.
    s.act.LA = s.act.RA = aA;
    s.act.LV = s.act.RV = aV;
    const eLV = P.LV.emin + (ep.emaxL - P.LV.emin) * aV;
    const eRV = P.RV.emin + (ep.emaxR - P.RV.emin) * aV;
    const eLA = P.LA.emin + (P.LA.emax - P.LA.emin) * aA;
    const eRA = P.RA.emin + (P.RA.emax - P.RA.emin) * aA;
    s.p.LV = eLV * (s.V.LV - P.LV.v0);
    s.p.RV = eRV * (s.V.RV - P.RV.v0);
    s.p.LA = eLA * (s.V.LA - P.LA.v0);
    s.p.RA = eRA * (s.V.RA - P.RA.v0);
    s.p.AO = (s.V.AO - P.AO.v0) / P.AO.c;
    s.p.PA = (s.V.PA - P.PA.v0) / P.PA.c;
    s.p.PV = (s.V.PV - P.PV.v0) / P.PV.c;
    s.p.SV = (s.V.SV - ep.svV0) / P.SV.c;
  }

  function ecgAt(tc, T) {
    if (!s.running) return 0;
    let v = 0;
    v += 0.16 * gauss(tc, T.pPeak, 0.022);
    v += -0.12 * gauss(tc, T.qrs - 0.022, 0.008);
    v += 1.25 * gauss(tc, T.qrs, 0.0085);
    v += -0.28 * gauss(tc, T.qrs + 0.021, 0.009);
    // asymmetric T wave
    const sT = tc < T.tPeak ? 0.05 : 0.035;
    v += 0.32 * gauss(tc, T.tPeak, sT);
    return v;
  }

  function step(dt) {
    const ep = effortParams(s.drive);
    s.t += dt;
    // sympathetic drive and heart rate follow the lever with lag (modelled)
    const k = 1 - Math.exp(-dt / 1.6);
    s.drive += (s.effort - s.drive) * k;
    s.hrTarget = 60 + 120 * s.effort;
    s.hr += (60 + 120 * s.drive - s.hr) * (1 - Math.exp(-dt / 1.2));

    if (s.running) {
      s.cycleT += dt;
      const T = s.timing;
      const prev = s.cycleT - dt;
      if (prev < T.qrs && s.cycleT >= T.qrs) emit('qrs');
      if (prev < T.pPeak && s.cycleT >= T.pPeak) emit('p');
      if (s.cycleT >= T.rr) {
        finishBeat();
        s.cycleT -= T.rr;
        s.timing = timingFor(s.hr, s.drive);
        s.beat++;
        s.sinceStart++;
        emit('sa');
      }
    }

    computePressures(ep);
    const p = s.p;
    // flows
    const q = s.q;
    q.sys = (p.AO - p.SV) / ep.rSys;
    q.ven = (p.SV - p.RA) / P.rVen;
    q.pul = (p.PA - p.PV) / ep.rPul;
    q.pv = (p.PV - p.LA) / P.rPv;
    q.mitral = Math.max(0, (p.LA - p.LV) / P.rMitral);
    q.aortic = Math.max(0, (p.LV - p.AO) / P.rAortic);
    q.tricuspid = Math.max(0, (p.RA - p.RV) / P.rTricuspid);
    q.pulmonary = Math.max(0, (p.RV - p.PA) / P.rPulmonic);
    // stop backflow into veins being unphysical at very low pressure
    if (q.ven < 0) q.ven *= 0.3;
    if (q.pv < 0) q.pv *= 0.3;

    const V = s.V;
    V.LA += (q.pv - q.mitral) * dt;
    V.LV += (q.mitral - q.aortic) * dt;
    V.AO += (q.aortic - q.sys) * dt;
    V.SV += (q.sys - q.ven) * dt;
    V.RA += (q.ven - q.tricuspid) * dt;
    V.RV += (q.tricuspid - q.pulmonary) * dt;
    V.PA += (q.pulmonary - q.pul) * dt;
    V.PV += (q.pul - q.pv) * dt;

    // valve state and events
    for (const name of VALVES) {
      const flowing = q[name] > 0.5;
      if (flowing !== s.isOpen[name]) {
        s.isOpen[name] = flowing;
        emit(name + (flowing ? 'Open' : 'Close'));
      }
      const target = flowing ? Math.min(1, 0.35 + q[name] / 250) : 0;
      const tau = flowing ? 0.018 : 0.03;
      s.open[name] += (target - s.open[name]) * (1 - Math.exp(-dt / tau));
    }

    // per-beat bookkeeping
    const w = s.work;
    w.lvMax = Math.max(w.lvMax, p.LV);
    w.rvMax = Math.max(w.rvMax, p.RV);
    w.lvMinV = Math.min(w.lvMinV, V.LV);
    if (V.LV > w.lvMaxV) { w.lvMaxV = V.LV; w.edp = p.LV; }
    w.aoMax = Math.max(w.aoMax, p.AO); w.aoMin = Math.min(w.aoMin, p.AO);
    w.paMax = Math.max(w.paMax, p.PA); w.paMin = Math.min(w.paMin, p.PA);
    s.flowSV += q.aortic * dt;

    s.ecg = ecgAt(s.cycleT, s.timing || timingFor(s.hr, s.drive));
  }

  function finishBeat() {
    const w = s.work, m = s.meas;
    m.edv = w.lvMaxV; m.esv = w.lvMinV;
    m.sv = s.flowSV;
    m.ef = m.sv / Math.max(1, m.edv);
    m.co = m.sv * (60 / s.timing.rr) / 1000;
    m.aoSys = w.aoMax; m.aoDia = w.aoMin;
    m.paSys = w.paMax; m.paDia = w.paMin;
    m.lvMax = w.lvMax; m.rvMax = w.rvMax; m.edp = w.edp;
    s.work = { lvMax: 0, lvMinV: 1e9, lvMaxV: 0, aoMax: 0, aoMin: 1e9, paMax: 0, paMin: 1e9, rvMax: 0, edv: 0, edp: 0 };
    s.flowSV = 0;
    emit('beat', { meas: { ...m } });
  }

  s.timing = timingFor(s.hr, s.drive);

  const api = {
    state: s,
    params: P,
    events,
    on(fn) { listeners.push(fn); },
    start() {
      if (s.running) return;
      s.running = true;
      s.timing = timingFor(s.hr, s.drive);
      s.cycleT = 0;
      s.beat++;
      s.sinceStart = 0;
      s.work = { lvMax: 0, lvMinV: 1e9, lvMaxV: 0, aoMax: 0, aoMin: 1e9, paMax: 0, paMin: 1e9, rvMax: 0, edv: 0, edp: 0 };
      s.flowSV = 0;
      emit('start');
      emit('sa');
    },
    stop() {
      if (!s.running) return;
      s.running = false;
      emit('stop');
    },
    toggle() { s.running ? api.stop() : api.start(); },
    setEffort(x) { s.effort = Math.max(0, Math.min(1, x)); },
    // advance by dt seconds using fixed sub-steps; events between steps are never lost
    advance(dt) {
      let left = dt;
      while (left > 1e-9) {
        const h = Math.min(dtMax, left);
        step(h);
        left -= h;
      }
    },
    drainEvents() { return events.splice(0, events.length); },
    // phase label for narration and the cycle wheel
    phase() {
      if (!s.running) return 'stopped';
      const o = s.isOpen;
      if (o.aortic) return 'ejection';
      if (o.mitral) return s.act.LA > 0.2 ? 'atrial kick' : 'filling';
      if (s.act.LV > 0.05 && s.p.LV > s.p.LA) return s.p.LV > (s.p.AO * 0.5) && s.act.LV < 0.6 && s.cycleT > s.timing.vStart + s.timing.vTp ? 'relaxation' : 'contraction';
      return 'relaxation';
    },
    timing() { return s.timing; },
    ecgAt(tc) { return ecgAt(tc, s.timing); },
  };
  return api;
}
