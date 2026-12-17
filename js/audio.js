// Heart sounds, made from code. The same synthesis feeds Web Audio on the page
// and the offline mix for the video, so both sound the same.
//   S1 ("lub"): the mitral and tricuspid valves closing, low and longer.
//   S2 ("dub"): the aortic and pulmonary valves closing, higher and shorter.
//   Beep: an optional bedside-monitor tone on each QRS.

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function synth(kind, sampleRate = 48000, intensity = 1) {
  if (kind === 'click') {
    // a soft mechanical tick, for the video's pointer
    const n = Math.floor(sampleRate * 0.018);
    const out = new Float32Array(n);
    const r = rng(3);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      lp += ((r() * 2 - 1) - lp) * 0.35;
      out[i] = 0.12 * intensity * Math.exp(-t / 0.004) * lp + 0.05 * intensity * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * 1800 * t);
    }
    return out;
  }
  if (kind === 'beep') {
    const n = Math.floor(sampleRate * 0.09);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.004) * Math.min(1, (0.09 - t) / 0.02);
      out[i] = 0.16 * env * Math.sin(2 * Math.PI * 1046.5 * t);
    }
    return out;
  }
  const s1 = kind === 's1';
  const dur = s1 ? 0.16 : 0.11;
  const n = Math.floor(sampleRate * dur);
  const out = new Float32Array(n);
  const r = rng(s1 ? 7 : 11);
  const f0 = s1 ? 46 : 68, f1 = s1 ? 34 : 52;    // pitch falls a little through the sound
  const decay = s1 ? 0.045 : 0.03;
  let lp = 0, phase = 0, phase2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const f = f0 + (f1 - f0) * (t / dur);
    phase += 2 * Math.PI * f / sampleRate;
    phase2 += 2 * Math.PI * f * 2.02 / sampleRate;
    const env = Math.min(1, t / 0.006) * Math.exp(-t / decay);
    // a soft thud: low tone, its octave, and low-passed noise for the valve snap
    const noise = r() * 2 - 1;
    lp += (noise - lp) * (s1 ? 0.05 : 0.08);
    const v = Math.sin(phase) * 0.8 + Math.sin(phase2) * 0.22 + lp * 1.6;
    out[i] = 0.55 * intensity * env * v;
  }
  // a split second sound, as heard when the two sides close a moment apart
  if (!s1) {
    const lag = Math.floor(sampleRate * 0.022);
    for (let i = n - 1; i >= lag; i--) out[i] += out[i - lag] * 0.45;
  }
  return out;
}

// Build a soundtrack from a list of { t, kind, intensity } events.
export function mixEvents(events, seconds, sampleRate = 48000, gain = 1) {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  const cache = {};
  for (const e of events) {
    const key = e.kind + ':' + (e.intensity || 1).toFixed(2);
    const buf = cache[key] || (cache[key] = synth(e.kind, sampleRate, e.intensity || 1));
    const start = Math.floor(e.t * sampleRate);
    for (let i = 0; i < buf.length && start + i < out.length; i++) if (start + i >= 0) out[start + i] += buf[i] * gain;
  }
  // gentle limiter
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.2) / Math.tanh(1.2);
  return out;
}

export function wavBytes(samples, sampleRate = 48000) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Uint8Array(buf);
}

// Live player for the page. Sound starts only after the visitor turns it on.
export function createPlayer() {
  let ctx = null, master = null, beep = false, on = false;
  const buffers = {};
  function ensure() {
    if (ctx) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    for (const k of ['s1', 's2', 'beep']) {
      const data = synth(k, ctx.sampleRate);
      const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data, 0);
      buffers[k] = b;
    }
  }
  return {
    get on() { return on; },
    get beep() { return beep; },
    setOn(v) { on = v; if (v) { ensure(); ctx && ctx.resume(); } },
    setBeep(v) { beep = v; },
    play(kind, intensity = 1, rate = 1) {
      if (!on || !ctx) return;
      if (kind === 'beep' && !beep) return;
      const src = ctx.createBufferSource();
      src.buffer = buffers[kind];
      src.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = intensity;
      src.connect(g); g.connect(master);
      src.start();
    },
  };
}
