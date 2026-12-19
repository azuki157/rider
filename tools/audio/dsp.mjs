// VOLTLINE audio toolkit — tiny, dependency-free offline DSP.
// Everything here is original procedural synthesis (no samples).

import { writeFileSync } from 'node:fs';

export const SR = 44100;
export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- utils
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const secs = (s) => Math.max(0, Math.round(s * SR));
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => 20 * Math.log10(Math.max(1e-12, g));
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const expLerp = (a, b, t) => a * Math.pow(b / a, t);
export const smoothstep = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

const NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "C#4" | "Bb3" -> MIDI number (C4 = 60). */
export function nm(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return NOTE_PC[m[1]] + acc + (parseInt(m[3], 10) + 1) * 12;
}

/** Constant-power pan, p in [-1, 1]. */
export function panGains(p) {
  const a = ((clamp(p, -1, 1) + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
}

// ---------------------------------------------------------- oscillators
function blep(t, dt) {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

/** Phase-accumulator oscillator with PolyBLEP band-limited saw/square. */
export class Osc {
  constructor(phase = 0) {
    this.p = phase - Math.floor(phase);
  }
  _adv(dt) {
    this.p += dt;
    if (this.p >= 1) this.p -= Math.floor(this.p);
  }
  sine(f) {
    const v = Math.sin(TAU * this.p);
    this._adv(f / SR);
    return v;
  }
  saw(f) {
    const dt = Math.min(0.5, f / SR);
    const t = this.p;
    const v = 2 * t - 1 - blep(t, dt);
    this._adv(dt);
    return v;
  }
  square(f, pw = 0.5) {
    const dt = Math.min(0.5, f / SR);
    const t = this.p;
    let v = t < pw ? 1 : -1;
    v += blep(t, dt);
    let t2 = t - pw;
    if (t2 < 0) t2 += 1;
    v -= blep(t2, dt);
    this._adv(dt);
    return v;
  }
  tri(f) {
    const t = this.p;
    const v = 4 * Math.abs(t - 0.5) - 1;
    this._adv(f / SR);
    return v;
  }
  /** Phase-modulated sine (FM operator). pm in radians. */
  pm(f, pm) {
    const v = Math.sin(TAU * this.p + pm);
    this._adv(f / SR);
    return v;
  }
}

// ------------------------------------------------------------ envelopes
/** ADSR. t, gate, a, d, r in seconds. Exponential-ish segments, click free. */
export function adsr(t, gate, a, d, s, r) {
  const held = (tt) => {
    if (tt < a) {
      const x = tt / a;
      return x * (2 - x);
    }
    const td = tt - a;
    return s + (1 - s) * Math.exp((-td / Math.max(d, 1e-4)) * 4.6);
  };
  if (t < 0) return 0;
  if (t < gate) return held(t);
  const l0 = held(gate);
  const tr = t - gate;
  if (tr >= r) return 0;
  const x = tr / r;
  return l0 * Math.exp(-x * 4) * (1 - x);
}

/** Percussive envelope: short linear attack then exponential decay (tau). */
export function perc(t, attack, tau) {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / tau);
}

// --------------------------------------------------------------- filters
/** Zero-delay-feedback state variable filter (Simper/Cytomic topology). */
export class SVF {
  constructor() {
    this.ic1 = 0;
    this.ic2 = 0;
    this.lp = 0;
    this.bp = 0;
    this.hp = 0;
    this.set(1000, 0.707);
  }
  set(fc, q) {
    const g = Math.tan((Math.PI * clamp(fc, 10, SR * 0.47)) / SR);
    this.k = 1 / Math.max(0.05, q);
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
    return this;
  }
  copyCoefs(o) {
    this.k = o.k;
    this.a1 = o.a1;
    this.a2 = o.a2;
    this.a3 = o.a3;
  }
  process(v0) {
    const v3 = v0 - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2;
    this.bp = v1;
    this.hp = v0 - this.k * v1 - v2;
    return v2;
  }
}

/** RBJ biquad (direct form I). */
export class Biquad {
  constructor(type, fc, q = 0.707, gainDb = 0) {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
    this.design(type, fc, q, gainDb);
  }
  design(type, fc, q = 0.707, gainDb = 0) {
    const w0 = (TAU * clamp(fc, 5, SR * 0.49)) / SR;
    const cw = Math.cos(w0);
    const sw = Math.sin(w0);
    const alpha = sw / (2 * q);
    const A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lowpass':
        b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2;
        a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
        break;
      case 'highpass':
        b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2;
        a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
        break;
      case 'bandpass':
        b0 = alpha; b1 = 0; b2 = -alpha;
        a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha;
        break;
      case 'peak':
        b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A;
        a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A;
        break;
      case 'lowshelf': {
        const s2 = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cw + s2);
        b1 = 2 * A * (A - 1 - (A + 1) * cw);
        b2 = A * (A + 1 - (A - 1) * cw - s2);
        a0 = A + 1 + (A - 1) * cw + s2;
        a1 = -2 * (A - 1 + (A + 1) * cw);
        a2 = A + 1 + (A - 1) * cw - s2;
        break;
      }
      case 'highshelf': {
        const s2 = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cw + s2);
        b1 = -2 * A * (A - 1 + (A + 1) * cw);
        b2 = A * (A + 1 + (A - 1) * cw - s2);
        a0 = A + 1 - (A - 1) * cw + s2;
        a1 = 2 * (A - 1 - (A + 1) * cw);
        a2 = A + 1 - (A - 1) * cw - s2;
        break;
      }
      default:
        throw new Error(type);
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  setRaw(b0, b1, b2, a1, a2) {
    Object.assign(this, { b0, b1, b2, a1, a2 });
    return this;
  }
  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export class OnePole {
  constructor(fc = 1000, hp = false) {
    this.y = 0;
    this.hp = hp;
    this.set(fc);
  }
  set(fc) {
    this.a = 1 - Math.exp((-TAU * fc) / SR);
    return this;
  }
  process(x) {
    this.y += this.a * (x - this.y);
    return this.hp ? x - this.y : this.y;
  }
}

// --------------------------------------------------------------- effects
class Comb {
  constructor(n) {
    this.buf = new Float32Array(n);
    this.i = 0;
    this.store = 0;
  }
  process(x, fb, damp) {
    const out = this.buf[this.i];
    this.store = out * (1 - damp) + this.store * damp;
    this.buf[this.i] = x + this.store * fb;
    if (++this.i >= this.buf.length) this.i = 0;
    return out;
  }
}
class Allpass {
  constructor(n) {
    this.buf = new Float32Array(n);
    this.i = 0;
  }
  process(x) {
    const b = this.buf[this.i];
    const out = -x + b;
    this.buf[this.i] = x + b * 0.5;
    if (++this.i >= this.buf.length) this.i = 0;
    return out;
  }
}

const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];

/** Stereo Schroeder/Moorer style reverb (8 damped combs + 4 allpasses per side). */
export class Reverb {
  constructor({ room = 0.8, damp = 0.4, width = 1, scale = 1, preDelay = 0.012, lowCut = 180, highCut = 9000 } = {}) {
    const sp = 23;
    this.cl = COMBS.map((n) => new Comb(Math.round(n * scale)));
    this.cr = COMBS.map((n) => new Comb(Math.round((n + sp) * scale)));
    this.al = ALLPASSES.map((n) => new Allpass(Math.round(n * scale)));
    this.ar = ALLPASSES.map((n) => new Allpass(Math.round((n + sp) * scale)));
    this.fb = room * 0.28 + 0.7;
    this.damp = damp * 0.4;
    this.w1 = width / 2 + 0.5;
    this.w2 = (1 - width) / 2;
    this.pre = new Float32Array(Math.max(1, secs(preDelay)));
    this.pi = 0;
    this.hpf = new Biquad('highpass', lowCut, 0.6);
    this.lpf = new Biquad('lowpass', highCut, 0.6);
    this.l = 0;
    this.r = 0;
  }
  process(inL, inR) {
    let x = (inL + inR) * 0.5;
    x = this.lpf.process(this.hpf.process(x));
    const d = this.pre[this.pi];
    this.pre[this.pi] = x;
    if (++this.pi >= this.pre.length) this.pi = 0;
    const inp = d * 0.03;
    let ol = 0;
    let or = 0;
    for (let k = 0; k < 8; k++) {
      ol += this.cl[k].process(inp, this.fb, this.damp);
      or += this.cr[k].process(inp, this.fb, this.damp);
    }
    for (let k = 0; k < 4; k++) {
      ol = this.al[k].process(ol);
      or = this.ar[k].process(or);
    }
    this.l = ol * this.w1 + or * this.w2;
    this.r = or * this.w1 + ol * this.w2;
  }
}

/** Stereo ping-pong delay with damped feedback. */
export class PingPong {
  constructor(delaySamples, feedback = 0.4, damp = 4500, lowCut = 250) {
    this.n = Math.max(1, Math.round(delaySamples));
    this.bl = new Float32Array(this.n);
    this.br = new Float32Array(this.n);
    this.i = 0;
    this.fb = feedback;
    this.lpL = new OnePole(damp);
    this.lpR = new OnePole(damp);
    this.hp = new OnePole(lowCut, true);
    this.l = 0;
    this.r = 0;
  }
  process(inL, inR) {
    const dl = this.bl[this.i];
    const dr = this.br[this.i];
    const x = this.hp.process((inL + inR) * 0.5);
    this.bl[this.i] = x + this.lpR.process(dr) * this.fb;
    this.br[this.i] = this.lpL.process(dl) * this.fb;
    if (++this.i >= this.n) this.i = 0;
    this.l = dl;
    this.r = dr;
  }
}

/** Simple mono delay with feedback (for SFX echoes). */
export function echo(x, delaySec, fb, mix, damp = 5000) {
  const d = secs(delaySec);
  const out = new Float32Array(x.length);
  const line = new Float32Array(d);
  const lp = new OnePole(damp);
  let i = 0;
  for (let n = 0; n < x.length; n++) {
    const y = line[i];
    line[i] = x[n] + lp.process(y) * fb;
    if (++i >= d) i = 0;
    out[n] = x[n] + y * mix;
  }
  return out;
}

/** Stereo chorus. lfoCycles is the number of LFO cycles over `period` samples (keeps loops periodic). */
export class Chorus {
  constructor({ baseMs = 14, depthMs = 4, period, lfoCycles = 1, mix = 0.5 }) {
    this.size = secs((baseMs + depthMs) / 1000) + 4;
    this.bl = new Float32Array(this.size);
    this.br = new Float32Array(this.size);
    this.i = 0;
    this.base = (baseMs / 1000) * SR;
    this.depth = (depthMs / 1000) * SR;
    this.period = period;
    this.cycles = lfoCycles;
    this.mix = mix;
    this.l = 0;
    this.r = 0;
  }
  _read(buf, delay) {
    let pos = this.i - delay;
    while (pos < 0) pos += this.size;
    const i0 = Math.floor(pos);
    const fr = pos - i0;
    const a = buf[i0 % this.size];
    const b = buf[(i0 + 1) % this.size];
    return a + (b - a) * fr;
  }
  process(inL, inR, n) {
    this.bl[this.i] = inL;
    this.br[this.i] = inR;
    const ph = (TAU * this.cycles * n) / this.period;
    const dl = this.base + this.depth * (0.5 + 0.5 * Math.sin(ph));
    const dr = this.base + this.depth * (0.5 + 0.5 * Math.sin(ph + Math.PI / 2));
    const wl = this._read(this.bl, dl);
    const wr = this._read(this.br, dr);
    if (++this.i >= this.size) this.i = 0;
    this.l = inL * (1 - this.mix * 0.5) + wr * this.mix;
    this.r = inR * (1 - this.mix * 0.5) + wl * this.mix;
  }
}

export const softClip = (x) => Math.tanh(x);

// ----------------------------------------------------------- loudness
/** BS.1770 K-weighting coefficients for SR (high-shelf + RLB high-pass). */
function kFilters() {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / SR);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const s1 = new Biquad('peak', 1000).setRaw(
    (Vh + (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - Vh)) / a0,
    (Vh - (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / Q + K * K) / a0,
  );
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / SR);
  a0 = 1 + K / Q + K * K;
  const s2 = new Biquad('peak', 1000).setRaw(1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  return [s1, s2];
}

function kWeightedPower(channels) {
  const n = channels[0].length;
  const pw = new Float64Array(n);
  for (const ch of channels) {
    const [a, b] = kFilters();
    for (let i = 0; i < n; i++) {
      const y = b.process(a.process(ch[i]));
      pw[i] += y * y;
    }
  }
  return pw;
}

function blockLoudness(pw, start, len) {
  let s = 0;
  const end = Math.min(pw.length, start + len);
  for (let i = start; i < end; i++) s += pw[i];
  const ms = s / len;
  return -0.691 + 10 * Math.log10(Math.max(1e-20, ms));
}

/** Integrated loudness (LUFS) with absolute and relative gating. */
export function integratedLoudness(channels) {
  const pw = kWeightedPower(channels);
  const bl = secs(0.4);
  const hop = secs(0.1);
  const blocks = [];
  for (let s = 0; s + bl <= pw.length; s += hop) blocks.push(blockLoudness(pw, s, bl));
  if (!blocks.length) return blockLoudness(pw, 0, Math.max(1, pw.length));
  const abs = blocks.filter((l) => l > -70);
  if (!abs.length) return -70;
  const mean = (arr) => {
    const e = arr.reduce((acc, l) => acc + Math.pow(10, (l + 0.691) / 10), 0) / arr.length;
    return -0.691 + 10 * Math.log10(e);
  };
  const rel = mean(abs) - 10;
  const gated = abs.filter((l) => l > rel);
  return mean(gated.length ? gated : abs);
}

/** Max momentary (400 ms window) loudness — used to level short SFX. */
export function maxMomentary(channels) {
  const padded = channels.map((c) => {
    const p = new Float32Array(c.length + secs(0.4));
    p.set(c, 0);
    return p;
  });
  const pw = kWeightedPower(padded);
  const bl = secs(0.4);
  const hop = secs(0.01);
  let best = -120;
  for (let s = 0; s + bl <= pw.length; s += hop) best = Math.max(best, blockLoudness(pw, s, bl));
  return best;
}

export function peakOf(channels) {
  let p = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) p = Math.max(p, Math.abs(c[i]));
  return p;
}

export function scale(channels, g) {
  for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= g;
}

// ------------------------------------------------------------ limiter
/**
 * Look-ahead brickwall limiter (stereo linked). Gain never exceeds what is
 * needed for the ceiling, with smooth attack (box filter over the look-ahead
 * window) and exponential release. Returns new arrays.
 */
export function limit(channels, ceilingDb = -1, lookMs = 4, releaseMs = 90) {
  const n = channels[0].length;
  const ceil = dbToGain(ceilingDb);
  const W = Math.max(1, secs(lookMs / 1000));
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let p = 0;
    for (const c of channels) p = Math.max(p, Math.abs(c[i]));
    req[i] = p > ceil ? ceil / p : 1;
  }
  // forward sliding min over [i, i+W]
  const m = new Float32Array(n);
  const dq = new Int32Array(n + W + 1);
  let h = 0;
  let t = 0;
  let j = 0;
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + W);
    while (j <= hi) {
      while (t > h && req[dq[t - 1]] >= req[j]) t--;
      dq[t++] = j++;
    }
    while (dq[h] < i) h++;
    m[i] = req[dq[h]];
  }
  // release smoothing (never above m)
  const rc = 1 - Math.exp(-1 / Math.max(1, secs(releaseMs / 1000)));
  let g = 1;
  for (let i = 0; i < n; i++) {
    g = g + (1 - g) * rc;
    if (m[i] < g) g = m[i];
    m[i] = g;
  }
  // backward box average over [i-W, i] => smooth attack, still <= required
  const out = channels.map(() => new Float32Array(n));
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += m[i];
    if (i - W - 1 >= 0) acc -= m[i - W - 1];
    const cnt = Math.min(i + 1, W + 1);
    // pad the start with gain 1 conceptually
    const gi = Math.min(req[i], (acc + (W + 1 - cnt)) / (W + 1));
    for (let c = 0; c < channels.length; c++) out[c][i] = channels[c][i] * gi;
  }
  return out;
}

// ------------------------------------------------------------ helpers
export function fadeEdges(x, inMs = 1, outMs = 10) {
  const a = secs(inMs / 1000);
  const b = secs(outMs / 1000);
  for (let i = 0; i < a && i < x.length; i++) x[i] *= i / a;
  for (let i = 0; i < b && i < x.length; i++) {
    const k = x.length - 1 - i;
    const v = i / b;
    x[k] *= v * v;
  }
  return x;
}

/** Remove trailing near-silence (below -70 dBFS) keeping a short fade. */
export function trimTail(x, thrDb = -66, keepMs = 15) {
  const thr = dbToGain(thrDb);
  let end = x.length;
  while (end > 1 && Math.abs(x[end - 1]) < thr) end--;
  end = Math.min(x.length, end + secs(keepMs / 1000));
  return fadeEdges(x.slice(0, end), 0.5, keepMs);
}

export function mix(into, src, offset = 0, gain = 1) {
  const n = Math.min(src.length, into.length - offset);
  for (let i = 0; i < n; i++) into[offset + i] += src[i] * gain;
  return into;
}

// ------------------------------------------------------------ WAV I/O
/** Write 16-bit PCM WAV with TPDF dither. channels: Float32Array[]. */
export function writeWav(path, channels, seed = 1) {
  const rng = mulberry32(seed);
  const nch = channels.length;
  const n = channels[0].length;
  const data = Buffer.alloc(n * nch * 2);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const d = (rng() - rng()) / 32768;
      let v = Math.round(clamp(channels[c][i] + d, -1, 1) * 32767);
      v = clamp(v, -32768, 32767);
      data.writeInt16LE(v, o);
      o += 2;
    }
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0);
  hdr.writeUInt32LE(36 + data.length, 4);
  hdr.write('WAVE', 8);
  hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(nch, 22);
  hdr.writeUInt32LE(SR, 24);
  hdr.writeUInt32LE(SR * nch * 2, 28);
  hdr.writeUInt16LE(nch * 2, 32);
  hdr.writeUInt16LE(16, 34);
  hdr.write('data', 36);
  hdr.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([hdr, data]));
}
