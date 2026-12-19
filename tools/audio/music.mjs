// VOLTLINE music — original compositions rendered with procedural synths.
// Each track is tempo-exact and rendered as a *periodic* signal: note tails
// that run past the loop end are wrapped onto the start and every effect is
// run in steady state, so the loop seam is sample-continuous.
import {
  SR, TAU, Osc, SVF, Biquad, OnePole, Reverb, PingPong, Chorus, mulberry32, secs, mtof, nm,
  adsr, perc, clamp, expLerp, smoothstep, panGains, integratedLoudness, dbToGain, limit,
} from './dsp.mjs';

// ------------------------------------------------------------- theory
const CHORD_TYPES = {
  maj: [0, 4, 7], min: [0, 3, 7], sus2: [0, 2, 7], sus4: [0, 5, 7],
  maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], dom7: [0, 4, 7, 10],
  add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], maj9: [0, 4, 7, 11, 14], min9: [0, 3, 7, 10, 14],
};
/** "Em9" -> { root: pitch class, tones: intervals } ; root names like F#, Bb */
export function chord(sym) {
  const m = /^([A-G][#b]?)(.*)$/.exec(sym);
  const pcs = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = pcs[m[1][0]] + (m[1][1] === '#' ? 1 : m[1][1] === 'b' ? -1 : 0);
  pc = (pc + 12) % 12;
  const q = {
    '': 'maj', m: 'min', sus2: 'sus2', sus4: 'sus4', maj7: 'maj7', m7: 'min7', 7: 'dom7',
    add9: 'add9', madd9: 'madd9', maj9: 'maj9', m9: 'min9',
  }[m[2]];
  if (!q) throw new Error(`chord ${sym}`);
  return { root: pc, tones: CHORD_TYPES[q], sym };
}
/** Close voicing: every chord tone placed inside [low, low+12). */
function voicing(ch, low) {
  return ch.tones
    .map((iv) => {
      let n = ch.root + iv;
      while (n < low) n += 12;
      while (n >= low + 12) n -= 12;
      return n;
    })
    .sort((a, b) => a - b)
    .filter((v, i, a) => a.indexOf(v) === i);
}
function bassRoot(ch, low = 33) {
  let n = ch.root;
  while (n < low) n += 12;
  return n;
}
/** Arp note pool: chord tones over a couple of octaves starting at `low`. */
function arpPool(ch, low, octaves = 2) {
  const base = voicing(ch, low);
  const pool = [];
  for (let o = 0; o < octaves; o++) base.forEach((n) => pool.push(n + 12 * o));
  return pool.sort((a, b) => a - b);
}

// ------------------------------------------------------------- song
class Bus {
  constructor(N) {
    this.L = new Float32Array(N);
    this.R = new Float32Array(N);
  }
}

export class Song {
  constructor({ name, s16, bars, seed, tail = 9 }) {
    this.name = name;
    this.s16 = s16; // samples per 16th note (multiple of 64 → bars are multiples of 1024)
    this.bars = bars;
    this.L = bars * 16 * s16;
    this.T = secs(tail);
    this.N = this.L + this.T;
    this.rng = mulberry32(seed);
    this.buses = {};
    this.kicks = [];
  }
  get bpm() {
    return (SR * 60) / (this.s16 * 4);
  }
  bus(name) {
    if (!this.buses[name]) this.buses[name] = new Bus(this.N);
    return this.buses[name];
  }
  at(bar, step = 0) {
    return Math.round((bar * 16 + step) * this.s16);
  }
  steps(n) {
    return Math.round(n * this.s16);
  }
}

// ------------------------------------------------------------- instruments
function write(bus, idx, l, r) {
  if (idx < bus.L.length) {
    bus.L[idx] += l;
    bus.R[idx] += r;
  }
}

/** Supersaw-ish pad note. */
function pad(song, busName, start, dur, midi, vel, o = {}) {
  const { voices = 3, detune = 14, attack = 0.5, decay = 1.2, sustain = 0.8, release = 1.4, cutoff = 1600, envCut = 0.4, q = 0.75, spread = 0.8, wave = 'saw', pan = 0 } = o;
  const bus = song.bus(busName);
  const f0 = mtof(midi);
  const vs = [];
  for (let v = 0; v < voices; v++) {
    const x = voices > 1 ? (v / (voices - 1)) * 2 - 1 : 0;
    const [gl, gr] = panGains(clamp(pan + x * spread, -1, 1));
    vs.push({ o: new Osc(song.rng()), f: f0 * Math.pow(2, (x * detune) / 1200), gl, gr });
  }
  const fl = new SVF();
  const fr = new SVF();
  const gate = dur / SR;
  const total = dur + secs(release);
  const norm = vel / Math.sqrt(voices);
  for (let i = 0; i < total; i++) {
    const t = i / SR;
    const e = adsr(t, gate, attack, decay, sustain, release);
    if ((i & 31) === 0) {
      fl.set(cutoff * (1 + envCut * e), q);
      fr.copyCoefs(fl);
    }
    let l = 0;
    let r = 0;
    for (const v of vs) {
      const s = wave === 'tri' ? v.o.tri(v.f) : wave === 'square' ? v.o.square(v.f, 0.42) : v.o.saw(v.f);
      l += s * v.gl;
      r += s * v.gr;
    }
    write(bus, start + i, fl.process(l) * e * norm, fr.process(r) * e * norm);
  }
}

/** Mono bass with filter envelope + sine body. */
function bass(song, busName, start, dur, midi, vel, o = {}) {
  const { cutoff = 260, envCut = 2200, fdecay = 0.11, q = 1.1, sub = 0.7, drive = 1.6, attack = 0.003, release = 0.05, wave = 'saw' } = o;
  const bus = song.bus(busName);
  const f = mtof(midi);
  const a = new Osc(song.rng());
  const s = new Osc();
  const lp = new SVF();
  const gate = dur / SR;
  const total = dur + secs(release);
  for (let i = 0; i < total; i++) {
    const t = i / SR;
    if ((i & 7) === 0) lp.set(cutoff + envCut * Math.exp(-t / fdecay), q);
    const osc = wave === 'square' ? a.square(f, 0.5) : a.saw(f);
    let y = lp.process(osc) + s.sine(f) * sub;
    y = Math.tanh(y * drive) / Math.tanh(drive);
    const e = adsr(t, gate, attack, 0.2, 0.85, release);
    const v = y * e * vel;
    write(bus, start + i, v * 0.7071, v * 0.7071);
  }
}

/** Plucked synth (arp / stab). */
function pluck(song, busName, start, midi, vel, o = {}) {
  const { wave = 'square', pw = 0.4, cutoff = 700, envCut = 5000, fdecay = 0.06, q = 1.0, decay = 0.18, length = 0.6, pan = 0, detune = 0, attack = 0.002 } = o;
  const bus = song.bus(busName);
  const f = mtof(midi);
  const a = new Osc(song.rng());
  const b = new Osc(song.rng());
  const lp = new SVF();
  const [gl, gr] = panGains(pan);
  const n = secs(length);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if ((i & 7) === 0) lp.set(cutoff + envCut * Math.exp(-t / fdecay), q);
    let osc;
    if (wave === 'saw') osc = detune ? (a.saw(f * (1 + detune)) + b.saw(f * (1 - detune))) * 0.5 : a.saw(f);
    else if (wave === 'tri') osc = a.tri(f);
    else osc = a.square(f, pw);
    const env = perc(t, attack, decay) * (1 - smoothstep((t - (length - 0.03)) / 0.03));
    const v = lp.process(osc) * env * vel;
    write(bus, start + i, v * gl, v * gr);
  }
}

/** FM bell / glass tone. */
function bell(song, busName, start, midi, vel, o = {}) {
  const { ratio = 3.5, index = 2, indexTau = 0.12, decay = 0.6, length = 1.6, pan = 0, attack = 0.002 } = o;
  const bus = song.bus(busName);
  const f = mtof(midi);
  const c = new Osc(0);
  const m = new Osc(song.rng());
  const [gl, gr] = panGains(pan);
  const n = secs(length);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const idx = index * Math.exp(-t / indexTau) + index * 0.06;
    const env = perc(t, attack, decay) * (1 - smoothstep((t - (length - 0.05)) / 0.05));
    const v = c.pm(f, idx * m.sine(f * ratio)) * env * vel;
    write(bus, start + i, v * gl, v * gr);
  }
}

/** Lead synth: 2 detuned saws + sub square, delayed vibrato, gentle glide-in. */
function lead(song, busName, start, dur, midi, vel, o = {}) {
  const { cutoff = 2600, envCut = 1800, fdecay = 0.15, q = 0.9, detune = 0.006, vib = 0.18, vibRate = 5.4, attack = 0.012, release = 0.16, sub = 0.25, pan = 0, scoop = 0.35, wave2 = 'saw' } = o;
  const bus = song.bus(busName);
  const f = mtof(midi);
  const a = new Osc(song.rng());
  const b = new Osc(song.rng());
  const c = new Osc(song.rng());
  const lfo = new Osc(song.rng());
  const lp = new SVF();
  const [gl, gr] = panGains(pan);
  const gate = dur / SR;
  const total = dur + secs(release);
  for (let i = 0; i < total; i++) {
    const t = i / SR;
    const sc = Math.pow(2, (-scoop * Math.exp(-t / 0.025)) / 12);
    const vb = Math.pow(2, (vib * smoothstep((t - 0.16) / 0.25) * lfo.sine(vibRate)) / 12);
    const ff = f * sc * vb;
    if ((i & 15) === 0) lp.set(cutoff + envCut * Math.exp(-t / fdecay), q);
    let s = a.saw(ff * (1 + detune)) + (wave2 === 'square' ? b.square(ff * (1 - detune), 0.5) : b.saw(ff * (1 - detune)));
    s += c.square(ff * 0.5, 0.5) * sub;
    const e = adsr(t, gate, attack, 0.3, 0.8, release);
    const v = lp.process(s * 0.5) * e * vel;
    write(bus, start + i, v * gl, v * gr);
  }
}

// ------------------------------------------------------------- drums
function makeKick({ f0 = 155, f1 = 47, pTau = 0.035, aTau = 0.2, click = 0.35, drive = 2.2, len = 0.5, body = 0.3 } = {}, rng) {
  const out = new Float32Array(secs(len));
  const o = new Osc();
  const o2 = new Osc();
  const hp = new Biquad('highpass', 2500, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const f = f1 + (f0 - f1) * Math.exp(-t / pTau);
    let y = o.sine(f) + o2.sine(f * 2.0) * body * Math.exp(-t / 0.05);
    y = Math.tanh(y * drive) / Math.tanh(drive);
    y *= perc(t, 0.0015, aTau) * (1 - smoothstep((t - len + 0.04) / 0.04));
    y += hp.process(rng() * 2 - 1) * Math.exp(-t / 0.004) * click;
    out[i] = y;
  }
  return out;
}
function makeSnare({ tone = 195, tTau = 0.07, nTau = 0.15, hp = 900, lp = 9000, noise = 0.75, len = 0.45 } = {}, rng) {
  const out = new Float32Array(secs(len));
  const o = new Osc();
  const o2 = new Osc(0.3);
  const h = new Biquad('highpass', hp, 0.7);
  const l = new Biquad('lowpass', lp, 0.7);
  const pk = new Biquad('peak', 3200, 1.2, 4);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const ft = tone * (1 + 0.5 * Math.exp(-t / 0.015));
    let y = (o.sine(ft) + o2.sine(ft * 1.68) * 0.5) * perc(t, 0.001, tTau) * 0.8;
    y += pk.process(l.process(h.process(rng() * 2 - 1))) * perc(t, 0.001, nTau) * noise;
    out[i] = Math.tanh(y * 1.3) * (1 - smoothstep((t - len + 0.05) / 0.05));
  }
  return out;
}
function makeClap({ bp = 1150, q = 1.2, tau = 0.13, len = 0.45 } = {}, rng) {
  const out = new Float32Array(secs(len));
  const f = new SVF().set(bp, q);
  const h = new Biquad('highpass', 600, 0.7);
  const bursts = [0, 0.009, 0.019, 0.028];
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    let e = 0;
    for (let k = 0; k < bursts.length; k++) {
      const tt = t - bursts[k];
      if (tt >= 0) e = Math.max(e, k === bursts.length - 1 ? perc(tt, 0.0008, tau) : perc(tt, 0.0008, 0.006));
    }
    f.process(rng() * 2 - 1);
    out[i] = h.process(f.bp * 2.2) * e;
  }
  return out;
}
const HAT_RATIOS = [1, 1.342, 1.523, 1.913, 2.587, 3.011];
function makeHat({ tau = 0.035, len = 0.12, hp = 7200, base = 320, metal = 0.6 } = {}, rng) {
  const out = new Float32Array(secs(len));
  const oscs = HAT_RATIOS.map(() => new Osc(rng()));
  const h = new Biquad('highpass', hp, 0.8);
  const h2 = new Biquad('highpass', hp * 0.9, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    let m = 0;
    for (let k = 0; k < oscs.length; k++) m += oscs[k].square(base * HAT_RATIOS[k] * 2.7, 0.5);
    const y = h2.process(h.process(m / 6 * metal + (rng() * 2 - 1) * (1 - metal * 0.5)));
    out[i] = y * perc(t, 0.0008, tau) * (1 - smoothstep((t - len + 0.02) / 0.02));
  }
  return out;
}
function makeCymbal({ tau = 0.9, len = 2.6, hp = 4800 } = {}, rng) {
  const out = new Float32Array(secs(len));
  const oscs = HAT_RATIOS.map(() => new Osc(rng()));
  const h = new Biquad('highpass', hp, 0.7);
  const l = new Biquad('lowpass', 13000, 0.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    let m = 0;
    for (let k = 0; k < oscs.length; k++) m += oscs[k].square(410 * HAT_RATIOS[k] * 1.9, 0.5);
    const y = l.process(h.process(m / 6 * 0.35 + (rng() * 2 - 1) * 0.8));
    out[i] = y * perc(t, 0.004, tau) * (1 - smoothstep((t - len + 0.2) / 0.2));
  }
  return out;
}
function makeTom(f, rng, tau = 0.22) {
  const out = new Float32Array(secs(0.5));
  const o = new Osc();
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const ff = f * (1 + 0.6 * Math.exp(-t / 0.03));
    out[i] = Math.tanh(o.sine(ff) * 1.8) * perc(t, 0.001, tau) * (1 - smoothstep((t - 0.45) / 0.05)) + (rng() * 2 - 1) * Math.exp(-t / 0.006) * 0.15;
  }
  return out;
}
function makeShaker({ tau = 0.03 } = {}, rng) {
  const out = new Float32Array(secs(0.12));
  const bp = new SVF().set(6500, 1.2);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    bp.process(rng() * 2 - 1);
    out[i] = bp.bp * perc(t, 0.006, tau);
  }
  return out;
}

function place(song, busName, sample, start, vel = 1, pan = 0) {
  const bus = song.bus(busName);
  const [gl, gr] = panGains(pan);
  for (let i = 0; i < sample.length; i++) write(bus, start + i, sample[i] * vel * gl, sample[i] * vel * gr);
}

/** Noise riser / swell spanning `len` samples, ending at `end`. */
function riser(song, busName, end, len, vel, { from = 400, to = 7000, q = 1.4 } = {}) {
  const bus = song.bus(busName);
  const bp = new SVF();
  const start = end - len;
  const rng = song.rng;
  for (let i = 0; i < len; i++) {
    const x = i / len;
    if ((i & 7) === 0) bp.set(expLerp(from, to, x), q);
    bp.process(rng() * 2 - 1);
    const e = Math.pow(x, 2.2) * (1 - smoothstep((x - 0.97) / 0.03));
    const p = Math.sin(TAU * x * 3) * 0.6;
    const [gl, gr] = panGains(p);
    write(bus, start + i, bp.bp * e * vel * gl, bp.bp * e * vel * gr);
  }
}

/** Downward "space laser" zap. */
function laser(song, busName, start, vel, { f0 = 2400, f1 = 180, len = 0.35, pan = 0 } = {}) {
  const bus = song.bus(busName);
  const c = new Osc();
  const m = new Osc(0.2);
  const [gl, gr] = panGains(pan);
  const n = secs(len);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = expLerp(f0, f1, Math.pow(t / len, 0.6));
    const v = c.pm(f, 2.2 * Math.exp(-t / 0.1) * m.sine(f * 1.5)) * perc(t, 0.002, len * 0.35) * vel;
    write(bus, start + i, v * gl, v * gr);
  }
}

// ------------------------------------------------------------- mixdown
/** Periodic stereo processing: returns steady-state output for one period. */
function periodic(L, T, inL, inR, proc) {
  const outL = new Float32Array(L);
  const outR = new Float32Array(L);
  for (let k = 0; k < L + T; k++) {
    const n = k % L;
    proc.process(inL[n], inR[n], n);
    if (k >= L) {
      outL[n] = proc.l;
      outR[n] = proc.r;
    } else if (k >= T) {
      outL[k] = proc.l;
      outR[k] = proc.r;
    }
  }
  return [outL, outR];
}

function wrapBus(song, bus) {
  const { L, T } = song;
  const l = bus.L.slice(0, L);
  const r = bus.R.slice(0, L);
  for (let i = 0; i < T; i++) {
    l[i % L] += bus.L[L + i];
    r[i % L] += bus.R[L + i];
  }
  return [l, r];
}

/** Kick-triggered sidechain gain curve (periodic). */
function duckCurve(song, depth, tau = 0.16, atk = 0.004) {
  const env = new Float32Array(song.L).fill(1);
  const len = secs(tau * 5);
  const a = secs(atk);
  for (const p of song.kicks) {
    for (let j = 0; j < len; j++) {
      const t = j / SR;
      const d = j < a ? (j / a) : Math.exp(-(t - atk) / tau);
      const g = 1 - depth * d;
      const idx = (p + j) % song.L;
      if (g < env[idx]) env[idx] = g;
    }
  }
  return env;
}

class EQChain {
  constructor(specs) {
    this.fl = specs.map(([type, f, q, g]) => new Biquad(type, f, q, g));
    this.fr = specs.map(([type, f, q, g]) => new Biquad(type, f, q, g));
    this.l = 0;
    this.r = 0;
  }
  process(l, r) {
    for (const f of this.fl) l = f.process(l);
    for (const f of this.fr) r = f.process(r);
    this.l = l;
    this.r = r;
  }
}

/**
 * Mix a song. busCfg: { name: { level (LU rel), duck, rev, dly, chorus, eq } }.
 * Each bus is auto-levelled to its relative loudness target so the balance
 * is deterministic regardless of the raw synth levels.
 */
export function mixdown(song, busCfg, fx, targetLufs = -16) {
  const { L, T } = song;
  const master = [new Float32Array(L), new Float32Array(L)];
  const revIn = [new Float32Array(L), new Float32Array(L)];
  const dlyIn = [new Float32Array(L), new Float32Array(L)];
  const report = {};
  for (const [name, cfg] of Object.entries(busCfg)) {
    const bus = song.buses[name];
    if (!bus) continue;
    let [l, r] = wrapBus(song, bus);
    if (cfg.eq) [l, r] = periodic(L, T, l, r, new EQChain(cfg.eq));
    if (cfg.chorus) [l, r] = periodic(L, T, l, r, new Chorus({ ...cfg.chorus, period: L }));
    if (cfg.duck) {
      const d = duckCurve(song, cfg.duck, cfg.duckTau ?? 0.16);
      for (let i = 0; i < L; i++) {
        l[i] *= d[i];
        r[i] *= d[i];
      }
    }
    const lu = integratedLoudness([l, r]);
    const g = dbToGain(-20 + (cfg.level ?? 0) - lu);
    report[name] = `${lu.toFixed(1)} LUFS raw -> ${(-20 + (cfg.level ?? 0)).toFixed(1)}`;
    for (let i = 0; i < L; i++) {
      const vl = l[i] * g;
      const vr = r[i] * g;
      master[0][i] += vl;
      master[1][i] += vr;
      if (cfg.rev) {
        revIn[0][i] += vl * cfg.rev;
        revIn[1][i] += vr * cfg.rev;
      }
      if (cfg.dly) {
        dlyIn[0][i] += vl * cfg.dly;
        dlyIn[1][i] += vr * cfg.dly;
      }
    }
  }
  // send effects (steady state)
  const [dl, dr] = periodic(L, T, dlyIn[0], dlyIn[1], new PingPong(fx.delaySamples, fx.delayFb ?? 0.42, fx.delayDamp ?? 4200));
  for (let i = 0; i < L; i++) {
    revIn[0][i] += dl[i] * (fx.delayToRev ?? 0.3);
    revIn[1][i] += dr[i] * (fx.delayToRev ?? 0.3);
  }
  const [rl, rr] = periodic(L, T, revIn[0], revIn[1], new Reverb(fx.reverb ?? {}));
  const dg = fx.delayReturn ?? 1;
  const rg = fx.reverbReturn ?? 1;
  for (let i = 0; i < L; i++) {
    master[0][i] += dl[i] * dg + rl[i] * rg;
    master[1][i] += dr[i] * dg + rr[i] * rg;
  }
  // master EQ: sub rumble high-pass + a touch of air; steady state
  let [ml, mr] = periodic(L, T, master[0], master[1], new EQChain([
    ['highpass', 32, 0.7, 0],
    ['lowshelf', 90, 0.7, -1.5],
    ['highshelf', 9000, 0.7, 1.5],
  ]));
  // gentle glue: soft knee saturation on peaks
  const lu = integratedLoudness([ml, mr]);
  const g = dbToGain(targetLufs - lu);
  for (let i = 0; i < L; i++) {
    ml[i] *= g;
    mr[i] *= g;
  }
  // periodic look-ahead limiting: limit three concatenated periods and keep the middle one
  const three = [new Float32Array(3 * L), new Float32Array(3 * L)];
  for (let k = 0; k < 3; k++) {
    three[0].set(ml, k * L);
    three[1].set(mr, k * L);
  }
  const lim = limit(three, -1.5, 3, 120);
  ml = lim[0].slice(L, 2 * L);
  mr = lim[1].slice(L, 2 * L);
  report.master = `pre ${lu.toFixed(1)} LUFS -> ${integratedLoudness([ml, mr]).toFixed(1)} LUFS`;
  return { channels: [ml, mr], report };
}

// ------------------------------------------------------------- helpers for arrangement
function kit(song, opts = {}) {
  const r = song.rng;
  return {
    kick: makeKick(opts.kick, r),
    snare: makeSnare(opts.snare, r),
    clap: makeClap(opts.clap, r),
    hat: makeHat(opts.hat, r),
    ohat: makeHat({ tau: 0.2, len: 0.5, ...(opts.ohat || {}) }, r),
    crash: makeCymbal(opts.crash, r),
    shaker: makeShaker(opts.shaker, r),
    tomHi: makeTom(opts.tomHi ?? 185, r),
    tomLo: makeTom(opts.tomLo ?? 120, r, 0.28),
  };
}
function kickAt(song, k, pos, vel = 1) {
  place(song, 'kick', k.kick, pos, vel);
  song.kicks.push(pos % song.L);
}
/** Lead notes: [bar, step, lenSteps, note, vel?] */
function playLead(song, busName, notes, opts, transpose = 0) {
  for (const [bar, step, len, note, vel = 1] of notes) {
    lead(song, busName, song.at(bar, step), song.steps(len) - secs(0.02), nm(note) + transpose, 0.5 * vel, opts);
  }
}
/** Phrase helper: rows of [step, len, note] for consecutive bars starting at `bar0`. */
function phrase(bar0, rows) {
  const out = [];
  rows.forEach((row, bi) => row.forEach(([s, l, n, v]) => out.push([bar0 + bi, s, l, n, v])));
  return out;
}
function humanVel(song, base, spread = 0.12) {
  return base * (1 - spread / 2 + song.rng() * spread);
}

// ======================================================================
// TRACKS (all original)
// ======================================================================

/** Menu — calm, atmospheric, inviting. D major, ~100 BPM, 16 bars. */
function menu() {
  const song = new Song({ name: 'menu', s16: 6592, bars: 16, seed: 1001 });
  const prog = ['Dmaj9', 'Dmaj9', 'Bm9', 'Bm9', 'Gmaj9', 'Gmaj9', 'Asus4', 'A', 'Dmaj9', 'Dmaj9', 'F#m7', 'F#m7', 'Gmaj7', 'Gmaj7', 'Em9', 'Asus4'].map(chord);
  const k = kit(song, { kick: { f0: 120, f1: 45, aTau: 0.18, click: 0.1, drive: 1.4 }, hat: { tau: 0.02 }, shaker: { tau: 0.028 } });
  for (let b = 0; b < 16; b++) {
    const ch = prog[b];
    const changes = b === 0 || ch.sym !== prog[b - 1].sym;
    if (changes) {
      let len = 1;
      while (b + len < 16 && prog[b + len].sym === ch.sym) len++;
      const dur = song.steps(16 * len) - secs(0.05);
      voicing(ch, 57).forEach((n, i) => pad(song, 'pad', song.at(b), dur, n, 0.28, { attack: 1.1, release: 2.2, cutoff: b >= 8 ? 1700 : 1150, envCut: 0.5, detune: 11, spread: 0.85, pan: (i % 2 ? 0.15 : -0.15) }));
      pad(song, 'pad', song.at(b), dur, bassRoot(ch, 45) , 0.2, { attack: 1.0, release: 2, cutoff: 700, voices: 2, detune: 6, wave: 'tri' });
      bass(song, 'bass', song.at(b), dur, bassRoot(ch, 38), 0.45, { cutoff: 180, envCut: 300, fdecay: 0.3, sub: 1, drive: 1.1, attack: 0.05, release: 0.6 });
    }
    // soft arpeggio from bar 3
    if (b >= 2) {
      const pool = arpPool(ch, 62, 2);
      const pat = [0, 2, 1, 3, 2, 4, 3, 5];
      for (let s = 0; s < 8; s++) {
        const n = pool[pat[s] % pool.length];
        pluck(song, 'arp', song.at(b, s * 2), n, humanVel(song, b < 4 ? 0.2 : 0.28), { wave: 'tri', cutoff: 900, envCut: 2200, fdecay: 0.08, decay: 0.28, length: 0.9, pan: s % 2 ? 0.35 : -0.35 });
      }
    }
    // gentle drums from bar 5
    if (b >= 4) {
      kickAt(song, k, song.at(b, 0), 0.6);
      kickAt(song, k, song.at(b, 10), 0.38);
      for (let s = 0; s < 16; s++) place(song, 'perc', k.shaker, song.at(b, s), (s % 4 === 2 ? 0.5 : s % 2 ? 0.22 : 0.32) * (b < 8 ? 0.7 : 1), 0.3);
      if (b >= 8) place(song, 'perc', k.clap, song.at(b, 8), 0.28, -0.1);
    }
  }
  // bell melody, bars 9-16 (original)
  const mel = phrase(8, [
    [[0, 8, 'F#5'], [8, 8, 'A5']],
    [[0, 12, 'E5'], [12, 4, 'D5']],
    [[0, 8, 'C#5'], [8, 8, 'E5']],
    [[0, 16, 'F#5']],
    [[0, 8, 'G5'], [8, 4, 'F#5'], [12, 4, 'E5']],
    [[0, 16, 'D5']],
    [[0, 8, 'E5'], [8, 8, 'B4']],
    [[0, 8, 'C#5'], [8, 8, 'E5']],
  ]);
  for (const [bar, step, , note] of mel) {
    bell(song, 'bell', song.at(bar, step), nm(note), 0.3, { ratio: 2.0, index: 1.3, indexTau: 0.2, decay: 0.9, length: 2.2, pan: 0.1 });
    bell(song, 'bell', song.at(bar, step), nm(note) + 12, 0.07, { ratio: 3.5, index: 1, indexTau: 0.05, decay: 0.35, length: 1, pan: -0.2 });
  }
  return mixdown(song, {
    pad: { level: -3, rev: 0.45, chorus: { baseMs: 16, depthMs: 5, lfoCycles: 13, mix: 0.45 }, duck: 0.12 },
    bass: { level: -4, duck: 0.15 },
    arp: { level: -7, dly: 0.45, rev: 0.3 },
    bell: { level: -5, dly: 0.3, rev: 0.5 },
    kick: { level: -6 },
    perc: { level: -10, rev: 0.15 },
  }, { delaySamples: song.steps(3), delayFb: 0.45, reverb: { room: 0.9, damp: 0.5, scale: 1.25, preDelay: 0.03 }, reverbReturn: 1.1 }, -17.5);
}

/** Aurora Fjord — icy, shimmering, uplifting. E minor, ~112 BPM, 16 bars. */
function aurora() {
  const song = new Song({ name: 'aurora', s16: 5888, bars: 16, seed: 2002 });
  const prog = [
    'Em9', 'Cmaj7', 'G', 'D', 'Em9', 'Cmaj7', 'G', 'D',
    'Am7', 'Em', 'Cmaj7', 'Dsus4', 'Em9', 'Cmaj7', 'G', 'D',
  ].map(chord);
  const k = kit(song, { kick: { f0: 160, f1: 48, aTau: 0.21 }, hat: { tau: 0.028, base: 360 }, clap: { bp: 1250 } });
  for (let b = 0; b < 16; b++) {
    const ch = prog[b];
    const sec = b < 4 ? 'A' : b < 8 ? 'B' : b < 12 ? 'C' : 'D';
    const bd = song.steps(16) - secs(0.03);
    // pads
    voicing(ch, 59).forEach((n, i) => pad(song, 'pad', song.at(b), bd, n, 0.26, { attack: sec === 'C' ? 0.7 : 0.25, release: 1.2, cutoff: sec === 'C' ? 2600 : 1900, envCut: 0.6, detune: 16, voices: 3, spread: 0.9, pan: i % 2 ? 0.2 : -0.2 }));
    // shimmering FM bell arp (16ths)
    const pool = arpPool(ch, 71, 2);
    const pat = [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 5, 4, 2, 1, 3];
    const arpOn = sec !== 'C' || b >= 10;
    if (arpOn) {
      for (let s = 0; s < 16; s++) {
        const n = pool[pat[s] % pool.length];
        bell(song, 'arp', song.at(b, s), n, humanVel(song, s % 4 === 0 ? 0.32 : 0.22), { ratio: 2.0, index: 1.1, indexTau: 0.04, decay: 0.16, length: 0.5, pan: Math.sin(s * 0.9) * 0.6 });
      }
    }
    // bass
    const root = bassRoot(ch, 35);
    if (sec === 'C' && b < 10) {
      bass(song, 'bass', song.at(b), bd, root, 0.55, { cutoff: 200, envCut: 600, fdecay: 0.25, attack: 0.02, release: 0.3 });
    } else if (b >= 2) {
      const pat8 = sec === 'A' ? [0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 12, 0, 0, 12, 0, 7];
      for (let s = 0; s < 8; s++) bass(song, 'bass', song.at(b, s * 2), song.steps(2) - secs(0.03), root + pat8[s], humanVel(song, s % 2 ? 0.45 : 0.55, 0.08), { cutoff: 240, envCut: 1800, fdecay: 0.09 });
    }
    // drums
    const kickOn = !(sec === 'C' && b < 10);
    if (kickOn) for (let s = 0; s < 16; s += 4) kickAt(song, k, song.at(b, s), 1);
    if (sec !== 'A' && kickOn) {
      place(song, 'drums', k.clap, song.at(b, 4), 0.8, 0.05);
      place(song, 'drums', k.clap, song.at(b, 12), 0.8, 0.05);
    }
    for (let s = 0; s < 16; s++) {
      const off = s % 4 === 2;
      if (sec === 'A' && !off) continue;
      if (sec === 'C' && b < 10 && !off) continue;
      place(song, 'hats', k.hat, song.at(b, s), off ? 0.7 : humanVel(song, s % 2 ? 0.3 : 0.45), off ? 0.15 : -0.2);
      if (off && (sec === 'B' || sec === 'D')) place(song, 'hats', k.ohat, song.at(b, s), 0.32, 0.25);
    }
    if (b === 0 || b === 4 || b === 12) place(song, 'cym', k.crash, song.at(b), 0.6, -0.3);
    if (b === 11) {
      riser(song, 'fx', song.at(12), song.steps(16), 0.5);
      for (let s = 8; s < 16; s++) place(song, 'drums', k.snare, song.at(b, s), 0.3 + (s - 8) * 0.07, 0);
    }
  }
  // lead motifs (original)
  const leadA = phrase(4, [
    [[0, 3, 'B4'], [3, 3, 'E5'], [6, 2, 'F#5'], [8, 6, 'G5'], [14, 2, 'F#5']],
    [[0, 3, 'E5'], [3, 3, 'G5'], [6, 2, 'E5'], [8, 4, 'C5'], [12, 4, 'D5']],
    [[0, 3, 'D5'], [3, 3, 'G5'], [6, 2, 'A5'], [8, 6, 'B5'], [14, 2, 'A5']],
    [[0, 4, 'F#5'], [4, 2, 'A5'], [6, 2, 'F#5'], [8, 8, 'D5']],
  ]);
  const leadB = phrase(12, [
    [[0, 2, 'E5'], [2, 2, 'G5'], [4, 2, 'B5'], [6, 4, 'D6'], [10, 2, 'B5'], [12, 4, 'G5']],
    [[0, 3, 'C6'], [3, 3, 'B5'], [6, 2, 'G5'], [8, 6, 'E5'], [14, 2, 'G5']],
    [[0, 3, 'B5'], [3, 3, 'D6'], [6, 2, 'B5'], [8, 4, 'A5'], [12, 4, 'G5']],
    [[0, 6, 'F#5'], [6, 2, 'E5'], [8, 8, 'D5']],
  ]);
  const leadOpts = { cutoff: 2400, envCut: 2600, fdecay: 0.12, vib: 0.16, detune: 0.005, sub: 0.15 };
  playLead(song, 'lead', leadA, leadOpts);
  playLead(song, 'lead', leadB, leadOpts);
  // glassy doubling an octave up, quiet
  for (const [bar, step, , note] of [...leadA, ...leadB]) bell(song, 'glass', song.at(bar, step), nm(note) + 12, 0.12, { ratio: 3.0, index: 0.9, indexTau: 0.05, decay: 0.25, length: 0.8, pan: 0.3 });
  // breakdown bells (bars 9-12)
  const bells = phrase(8, [
    [[0, 8, 'E5'], [8, 8, 'G5']],
    [[0, 8, 'B5'], [8, 8, 'G5']],
    [[0, 8, 'G5'], [8, 8, 'E5']],
    [[0, 8, 'F#5'], [8, 8, 'A5']],
  ]);
  for (const [bar, step, , note] of bells) bell(song, 'glass', song.at(bar, step), nm(note), 0.4, { ratio: 2.0, index: 1.5, indexTau: 0.2, decay: 0.8, length: 2.0, pan: -0.15 });
  return mixdown(song, {
    kick: { level: 0 },
    drums: { level: -5, rev: 0.18 },
    hats: { level: -9, eq: [['highpass', 400, 0.7, 0]] },
    cym: { level: -12 },
    bass: { level: -3, duck: 0.45 },
    pad: { level: -6, duck: 0.5, rev: 0.35, chorus: { baseMs: 13, depthMs: 4, lfoCycles: 11, mix: 0.5 } },
    arp: { level: -9, dly: 0.35, rev: 0.25, duck: 0.25 },
    lead: { level: -3, dly: 0.28, rev: 0.25, chorus: { baseMs: 9, depthMs: 2, lfoCycles: 17, mix: 0.3 } },
    glass: { level: -9, dly: 0.4, rev: 0.45 },
    fx: { level: -10, rev: 0.4 },
  }, { delaySamples: song.steps(3), delayFb: 0.38, reverb: { room: 0.85, damp: 0.35, scale: 1.15 }, reverbReturn: 0.9 }, -16);
}

/** Solar Dunes — warm sunset synthwave, driving bass. D minor, ~117 BPM, 20 bars. */
function dunes() {
  const song = new Song({ name: 'dunes', s16: 5632, bars: 20, seed: 3003 });
  const main = ['Dm', 'Bb', 'F', 'C'];
  const prog = [...main, ...main, ...main, 'Gm', 'Bb', 'Dm', 'A', ...main].map(chord);
  const k = kit(song, { kick: { f0: 150, f1: 46, aTau: 0.24, drive: 2.6 }, snare: { tone: 180, nTau: 0.2, noise: 0.85 }, hat: { tau: 0.03, base: 300 } });
  for (let b = 0; b < 20; b++) {
    const ch = prog[b];
    const sec = b < 4 ? 'A' : b < 12 ? 'B' : b < 16 ? 'C' : 'D';
    const bd = song.steps(16) - secs(0.03);
    // warm brass pad
    voicing(ch, 57).forEach((n, i) => pad(song, 'pad', song.at(b), bd, n, 0.26, { attack: 0.12, decay: 0.8, sustain: 0.7, release: 0.7, cutoff: sec === 'C' ? 1300 : 1050, envCut: 1.2, detune: 18, spread: 0.75, pan: i % 2 ? 0.25 : -0.25 }));
    // driving bass: 16th "pump" with octave accents
    const root = bassRoot(ch, 33);
    if (sec === 'C') {
      for (let s = 0; s < 16; s += 4) bass(song, 'bass', song.at(b, s), song.steps(3), root, 0.5, { cutoff: 220, envCut: 900, fdecay: 0.12 });
    } else {
      const oct = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 0, 12];
      for (let s = 0; s < 16; s++) bass(song, 'bass', song.at(b, s), song.steps(1) - secs(0.012), root + oct[s], humanVel(song, s % 4 === 0 ? 0.6 : 0.45, 0.06), { cutoff: 230, envCut: 2400, fdecay: 0.06, q: 1.3 });
    }
    // arp in B/C/D
    if (sec !== 'A') {
      const pool = arpPool(ch, 62, 2);
      const pat = [0, 2, 4, 2, 1, 3, 5, 3];
      for (let s = 0; s < 16; s++) pluck(song, 'arp', song.at(b, s), pool[pat[s % 8] % pool.length] + (s >= 8 && sec === 'D' ? 12 : 0), humanVel(song, 0.25), { wave: 'saw', detune: 0.004, cutoff: 600, envCut: 3800, fdecay: 0.05, decay: 0.12, length: 0.35, pan: s % 2 ? 0.45 : -0.45 });
    }
    // drums
    if (sec !== 'C' || b === 15) {
      for (let s = 0; s < 16; s += 4) kickAt(song, k, song.at(b, s), 1);
    } else {
      kickAt(song, k, song.at(b, 0), 0.8);
    }
    place(song, 'snare', k.snare, song.at(b, 4), 0.9);
    place(song, 'snare', k.snare, song.at(b, 12), 0.9);
    if (sec !== 'A' && sec !== 'C') place(song, 'snare', k.clap, song.at(b, 12), 0.4, 0.1);
    for (let s = 0; s < 16; s += 2) place(song, 'hats', k.hat, song.at(b, s), s % 4 === 2 ? 0.75 : 0.4, 0.2);
    if (sec === 'B' || sec === 'D') for (let s = 1; s < 16; s += 2) place(song, 'hats', k.hat, song.at(b, s), humanVel(song, 0.22), -0.2);
    if (b === 0 || b === 4 || b === 16) place(song, 'cym', k.crash, song.at(b), 0.6, 0.3);
    if (b === 15) {
      // tom fill + riser into the final section
      [[8, 'tomHi', 0.7, 0.3], [10, 'tomHi', 0.7, 0.2], [12, 'tomLo', 0.8, -0.1], [13, 'tomLo', 0.7, -0.2], [14, 'tomLo', 0.9, -0.3]].forEach(([s, t, v, p]) => place(song, 'drums', k[t], song.at(b, s), v, p));
      riser(song, 'fx', song.at(16), song.steps(16), 0.45, { from: 300, to: 6000 });
    }
    if (b === 11 || b === 19) [[12, 0.4], [13, 0.5], [14, 0.6], [15, 0.7]].forEach(([s, v]) => place(song, 'snare', k.snare, song.at(b, s), v));
  }
  const leadOpts = { cutoff: 1900, envCut: 2200, fdecay: 0.18, vib: 0.22, vibRate: 5.2, detune: 0.007, sub: 0.3, scoop: 0.5 };
  const p1 = phrase(4, [
    [[0, 2, 'A4'], [2, 2, 'D5'], [4, 4, 'F5'], [8, 2, 'E5'], [10, 2, 'D5'], [12, 4, 'C5']],
    [[0, 6, 'D5'], [6, 2, 'C5'], [8, 8, 'Bb4']],
    [[0, 2, 'C5'], [2, 2, 'F5'], [4, 4, 'A5'], [8, 2, 'G5'], [10, 2, 'F5'], [12, 4, 'E5']],
    [[0, 8, 'G5'], [8, 4, 'E5'], [12, 4, 'C5']],
  ]);
  const p2 = phrase(8, [
    [[0, 2, 'A4'], [2, 2, 'D5'], [4, 4, 'F5'], [8, 2, 'G5'], [10, 2, 'A5'], [12, 4, 'C6']],
    [[0, 6, 'Bb5'], [6, 2, 'A5'], [8, 4, 'F5'], [12, 4, 'D5']],
    [[0, 2, 'C5'], [2, 2, 'F5'], [4, 4, 'A5'], [8, 4, 'C6'], [12, 4, 'A5']],
    [[0, 6, 'G5'], [6, 2, 'F5'], [8, 8, 'E5']],
  ]);
  const p3 = phrase(16, [
    [[0, 2, 'D5'], [2, 2, 'F5'], [4, 4, 'A5'], [8, 2, 'G5'], [10, 2, 'F5'], [12, 4, 'A5']],
    [[0, 6, 'D6'], [6, 2, 'C6'], [8, 8, 'Bb5']],
    [[0, 2, 'A5'], [2, 2, 'C6'], [4, 4, 'F6'], [8, 4, 'E6'], [12, 4, 'C6']],
    [[0, 8, 'G5'], [8, 8, 'E5']],
  ]);
  playLead(song, 'lead', [...p1, ...p2, ...p3], leadOpts);
  // breakdown: soft lead echoes as bells
  const bc = phrase(12, [
    [[0, 8, 'D5'], [8, 8, 'Bb4']],
    [[0, 8, 'F5'], [8, 8, 'D5']],
    [[0, 8, 'A5'], [8, 8, 'F5']],
    [[0, 8, 'E5'], [8, 8, 'C#5']],
  ]);
  for (const [bar, step, , note] of bc) bell(song, 'bell', song.at(bar, step), nm(note), 0.35, { ratio: 1.0, index: 2.2, indexTau: 0.15, decay: 0.7, length: 1.8 });
  return mixdown(song, {
    kick: { level: 0 },
    snare: { level: -3, rev: 0.5 },
    drums: { level: -5, rev: 0.25 },
    hats: { level: -10 },
    cym: { level: -12 },
    bass: { level: -2, duck: 0.4 },
    pad: { level: -7, duck: 0.45, rev: 0.25, chorus: { baseMs: 12, depthMs: 5, lfoCycles: 9, mix: 0.5 } },
    arp: { level: -10, dly: 0.3, duck: 0.3 },
    lead: { level: -2.5, dly: 0.32, rev: 0.22, chorus: { baseMs: 8, depthMs: 2.5, lfoCycles: 15, mix: 0.35 } },
    bell: { level: -7, dly: 0.35, rev: 0.4 },
    fx: { level: -11, rev: 0.4 },
  }, { delaySamples: song.steps(3), delayFb: 0.36, reverb: { room: 0.82, damp: 0.45, scale: 1.1 }, reverbReturn: 0.85 }, -16);
}

/** Neon Metro — punchy, darker city groove. F minor, ~122 BPM, 20 bars. */
function metro() {
  const song = new Song({ name: 'metro', s16: 5440, bars: 20, seed: 4004 });
  const main = ['Fm', 'Db', 'Eb', 'C'];
  const prog = [...main, ...main, ...main, 'Bbm', 'Fm', 'Db', 'C', ...main].map(chord);
  const k = kit(song, { kick: { f0: 175, f1: 50, aTau: 0.17, drive: 3.2, click: 0.5, body: 0.4 }, snare: { tone: 210, nTau: 0.12, hp: 1400 }, clap: { bp: 1400, tau: 0.1 }, hat: { tau: 0.025, base: 380, metal: 0.75 }, ohat: { tau: 0.14, base: 380, metal: 0.75 } });
  const swing = 0.16; // shuffle on even 16ths
  const sw = (s) => s + (s % 2 ? swing : 0);
  const bassPat = [[0, 2, 0], [3, 1, 0], [4, 1, 12], [6, 2, 0], [10, 1, 0], [11, 1, 7], [12, 2, 0], [14, 1, 12], [15, 1, 10]];
  for (let b = 0; b < 20; b++) {
    const ch = prog[b];
    const sec = b < 4 ? 'A' : b < 12 ? 'B' : b < 16 ? 'C' : 'D';
    const root = bassRoot(ch, 29);
    // syncopated bass
    for (const [s, l, iv] of bassPat) bass(song, 'bass', song.at(b, sw(s)), song.steps(l) - secs(0.015), root + iv, humanVel(song, s % 4 === 0 ? 0.6 : 0.48, 0.08), { wave: 'square', cutoff: 200, envCut: 1600, fdecay: 0.05, q: 1.6, drive: 2.2, sub: 0.8 });
    // offbeat chord stabs (dark, filtered)
    if (sec !== 'C') {
      const v = voicing(ch, 56);
      for (const s of [2, 7, 10]) v.forEach((n, i) => pluck(song, 'stab', song.at(b, sw(s)), n, 0.2, { wave: 'saw', detune: 0.006, cutoff: 500, envCut: 2400, fdecay: 0.05, decay: 0.09, length: 0.25, pan: i % 2 ? 0.3 : -0.3 }));
    }
    // dark pad in breakdown / under lead
    if (sec === 'C' || sec === 'D') voicing(ch, 53).forEach((n, i) => pad(song, 'pad', song.at(b), song.steps(16) - secs(0.03), n, 0.24, { attack: 0.4, release: 1, cutoff: 900, envCut: 0.8, detune: 20, spread: 0.9, pan: i % 2 ? 0.2 : -0.2 }));
    // glitchy pluck arp in C and D
    if (sec === 'C' || sec === 'D') {
      const pool = arpPool(ch, 65, 2);
      const pat = [0, 3, 1, 4, 2, 5, 3, 1];
      for (let s = 0; s < 16; s++) {
        if (s % 8 === 5) continue;
        pluck(song, 'arp', song.at(b, sw(s)), pool[pat[s % 8] % pool.length], humanVel(song, 0.22), { wave: 'square', pw: 0.25, cutoff: 900, envCut: 3000, fdecay: 0.03, decay: 0.08, length: 0.22, pan: Math.sin(s * 1.3) * 0.6 });
      }
    }
    // drums
    const kicks = sec === 'C' && b < 15 ? [0, 10] : b % 2 ? [0, 4, 8, 12, 14] : [0, 4, 7, 8, 12];
    for (const s of kicks) kickAt(song, k, song.at(b, s), s % 4 === 0 ? 1 : 0.7);
    if (sec !== 'A') {
      place(song, 'snare', k.snare, song.at(b, 4), 0.85);
      place(song, 'snare', k.snare, song.at(b, 12), 0.85);
      place(song, 'snare', k.clap, song.at(b, 4), 0.45, -0.1);
      place(song, 'snare', k.clap, song.at(b, 12), 0.45, -0.1);
      place(song, 'snare', k.snare, song.at(b, sw(b % 2 ? 15 : 7)), 0.22);
    } else {
      place(song, 'snare', k.clap, song.at(b, 12), 0.55, -0.1);
    }
    for (let s = 0; s < 16; s++) {
      const acc = s % 4 === 2;
      place(song, 'hats', k.hat, song.at(b, sw(s)), acc ? 0.6 : humanVel(song, s % 2 ? 0.25 : 0.4), 0.25);
      if (acc && (sec === 'B' || sec === 'D') && (s === 6 || s === 14)) place(song, 'hats', k.ohat, song.at(b, s), 0.3, -0.25);
    }
    // metallic perc
    if (sec !== 'A') place(song, 'perc', k.tomHi, song.at(b, sw(b % 2 ? 11 : 3)), 0.25, 0.5);
    if (b === 0 || b === 4 || b === 16) place(song, 'cym', k.crash, song.at(b), 0.55, -0.3);
    if (b === 15) riser(song, 'fx', song.at(16), song.steps(16), 0.45, { from: 250, to: 5000, q: 2 });
  }
  const leadOpts = { cutoff: 1500, envCut: 2400, fdecay: 0.08, vib: 0.14, detune: 0.004, sub: 0.35, scoop: 0.25, wave2: 'square', release: 0.1 };
  const p1 = phrase(4, [
    [[0, 3, 'C5'], [3, 1, 'Eb5'], [4, 4, 'F5'], [10, 2, 'Ab5'], [12, 4, 'G5']],
    [[0, 6, 'F5'], [6, 2, 'Eb5'], [8, 4, 'Db5'], [12, 4, 'C5']],
    [[0, 3, 'Bb4'], [3, 1, 'Eb5'], [4, 4, 'G5'], [10, 2, 'Bb5'], [12, 4, 'Ab5']],
    [[0, 6, 'G5'], [6, 2, 'F5'], [8, 8, 'E5']],
  ]);
  const p2 = phrase(8, [
    [[0, 3, 'C6'], [3, 1, 'Bb5'], [4, 4, 'Ab5'], [10, 2, 'G5'], [12, 4, 'F5']],
    [[0, 6, 'Ab5'], [6, 2, 'G5'], [8, 4, 'F5'], [12, 4, 'Db5']],
    [[0, 3, 'Eb5'], [3, 1, 'F5'], [4, 4, 'G5'], [10, 2, 'Bb5'], [12, 4, 'C6']],
    [[0, 6, 'C6'], [6, 2, 'Bb5'], [8, 8, 'G5']],
  ]);
  const p3 = phrase(16, [
    [[0, 3, 'F5'], [3, 1, 'Ab5'], [4, 4, 'C6'], [10, 2, 'Eb6'], [12, 4, 'Db6']],
    [[0, 6, 'C6'], [6, 2, 'Bb5'], [8, 4, 'Ab5'], [12, 4, 'F5']],
    [[0, 3, 'G5'], [3, 1, 'Bb5'], [4, 4, 'Eb6'], [10, 2, 'Db6'], [12, 4, 'C6']],
    [[0, 6, 'B5'], [6, 2, 'C6'], [8, 8, 'G5']],
  ]);
  playLead(song, 'lead', [...p1, ...p2, ...p3], leadOpts);
  return mixdown(song, {
    kick: { level: 0 },
    snare: { level: -3, rev: 0.25 },
    hats: { level: -9 },
    perc: { level: -12, dly: 0.3 },
    cym: { level: -13 },
    bass: { level: -1.5, duck: 0.35, duckTau: 0.12 },
    stab: { level: -8, dly: 0.25, rev: 0.15, duck: 0.3 },
    pad: { level: -9, duck: 0.4, rev: 0.3, chorus: { baseMs: 12, depthMs: 4, lfoCycles: 9, mix: 0.4 } },
    arp: { level: -11, dly: 0.35 },
    lead: { level: -3, dly: 0.25, rev: 0.18 },
    fx: { level: -11, rev: 0.35 },
  }, { delaySamples: song.steps(3), delayFb: 0.33, delayDamp: 3500, reverb: { room: 0.7, damp: 0.55, scale: 0.95 }, reverbReturn: 0.8 }, -16);
}

/** Void Nebula — spacey, energetic, faster. B minor, ~128 BPM, 24 bars. */
function nebula() {
  const song = new Song({ name: 'nebula', s16: 5184, bars: 24, seed: 5005 });
  const main = ['Bm', 'G', 'D', 'A'];
  const prog = [...main, ...main, ...main, 'Em9', 'Gmaj7', 'Bm', 'F#', ...main, ...main].map(chord);
  const k = kit(song, { kick: { f0: 165, f1: 50, aTau: 0.18, drive: 2.8, click: 0.45 }, clap: { bp: 1300, tau: 0.14 }, hat: { tau: 0.022, base: 420 }, ohat: { tau: 0.12, base: 420 } });
  for (let b = 0; b < 24; b++) {
    const ch = prog[b];
    const sec = b < 4 ? 'A' : b < 12 ? 'B' : b < 16 ? 'C' : 'D';
    const root = bassRoot(ch, 35);
    // spacey pad
    voicing(ch, 59).forEach((n, i) => pad(song, 'pad', song.at(b), song.steps(16) - secs(0.03), n, 0.25, { attack: sec === 'C' ? 0.9 : 0.2, release: 1.0, cutoff: sec === 'C' ? 2800 : 1600, envCut: 0.7, detune: 22, voices: 4, spread: 1, pan: i % 2 ? 0.2 : -0.2 }));
    // offbeat rolling bass (16th pairs on the offbeats)
    if (sec === 'C') {
      bass(song, 'bass', song.at(b), song.steps(16) - secs(0.03), root, 0.5, { cutoff: 180, envCut: 500, fdecay: 0.3, attack: 0.05, release: 0.3 });
    } else {
      for (let beat = 0; beat < 4; beat++) {
        bass(song, 'bass', song.at(b, beat * 4 + 2), song.steps(1) - secs(0.01), root, 0.6, { cutoff: 260, envCut: 2600, fdecay: 0.05, q: 1.4 });
        bass(song, 'bass', song.at(b, beat * 4 + 3), song.steps(1) - secs(0.01), root + (beat === 3 ? 12 : 0), 0.5, { cutoff: 260, envCut: 2200, fdecay: 0.05, q: 1.4 });
      }
    }
    // fast FM arp (16ths), two octaves, up/down
    const pool = arpPool(ch, 66, 3);
    const pat = [0, 2, 4, 6, 8, 6, 4, 2, 1, 3, 5, 7, 5, 3, 1, 3];
    for (let s = 0; s < 16; s++) {
      if (sec === 'A' && b < 2 && s % 2) continue;
      bell(song, 'arp', song.at(b, s), pool[pat[s] % pool.length], humanVel(song, s % 4 === 0 ? 0.3 : 0.2), { ratio: 1.0, index: 2.4, indexTau: 0.03, decay: 0.09, length: 0.3, pan: Math.sin(s * 0.7 + b) * 0.7 });
    }
    // drums
    if (sec !== 'C') {
      for (let s = 0; s < 16; s += 4) kickAt(song, k, song.at(b, s), 1);
      if (sec !== 'A' || b >= 2) {
        place(song, 'drums', k.clap, song.at(b, 4), 0.75);
        place(song, 'drums', k.clap, song.at(b, 12), 0.75);
      }
      for (let s = 0; s < 16; s++) {
        const off = s % 4 === 2;
        place(song, 'hats', k.hat, song.at(b, s), off ? 0.7 : humanVel(song, 0.35), s % 2 ? -0.3 : 0.3);
        if (off && sec !== 'A') place(song, 'hats', k.ohat, song.at(b, s), 0.32, 0.1);
      }
    } else {
      // breakdown: lasers + building snare
      if (b % 2 === 0) laser(song, 'fx', song.at(b, 0), 0.25, { pan: -0.5 });
      if (b % 2 === 1) laser(song, 'fx', song.at(b, 8), 0.2, { f0: 3200, f1: 300, pan: 0.5 });
      if (b === 15) {
        for (let s = 0; s < 16; s += s < 8 ? 2 : 1) place(song, 'drums', k.snare, song.at(b, s), 0.25 + s * 0.035);
        riser(song, 'fx', song.at(16), song.steps(32), 0.5, { from: 300, to: 8000 });
      }
    }
    if (b === 0 || b === 4 || b === 16 || b === 20) place(song, 'cym', k.crash, song.at(b), 0.6, 0.2);
    if (b === 3 || b === 11 || b === 23) [[13, 0.35], [14, 0.45], [15, 0.55]].forEach(([s, v]) => place(song, 'drums', k.snare, song.at(b, s), v));
  }
  const leadOpts = { cutoff: 2600, envCut: 3200, fdecay: 0.1, vib: 0.12, vibRate: 6, detune: 0.009, sub: 0.2, scoop: 0.2 };
  const pB = phrase(4, [
    [[0, 3, 'B5'], [3, 3, 'A5'], [6, 2, 'F#5'], [8, 2, 'D5'], [10, 4, 'F#5'], [14, 2, 'A5']],
    [[0, 3, 'B5'], [3, 3, 'A5'], [6, 2, 'G5'], [8, 2, 'D5'], [10, 4, 'G5'], [14, 2, 'F#5']],
    [[0, 3, 'F#5'], [3, 3, 'E5'], [6, 2, 'D5'], [8, 2, 'A4'], [10, 4, 'D5'], [14, 2, 'E5']],
    [[0, 6, 'E5'], [6, 2, 'F#5'], [8, 6, 'C#5'], [14, 2, 'E5']],
    [[0, 3, 'D6'], [3, 3, 'C#6'], [6, 2, 'B5'], [8, 2, 'F#5'], [10, 4, 'B5'], [14, 2, 'C#6']],
    [[0, 3, 'D6'], [3, 3, 'B5'], [6, 2, 'G5'], [8, 2, 'B5'], [10, 4, 'D6'], [14, 2, 'E6']],
    [[0, 3, 'F#6'], [3, 3, 'E6'], [6, 2, 'D6'], [8, 2, 'A5'], [10, 4, 'D6'], [14, 2, 'C#6']],
    [[0, 8, 'C#6'], [8, 4, 'E6'], [12, 4, 'A5']],
  ]);
  playLead(song, 'lead', pB, leadOpts);
  // climax: same melody one bar-set later, with a diatonic third below as harmony
  const scale = [11, 1, 2, 4, 6, 7, 9]; // B natural minor pitch classes
  const thirdBelow = (m) => {
    const pc = ((m % 12) + 12) % 12;
    let idx = scale.indexOf(pc);
    if (idx < 0) return m - 3;
    const target = scale[(idx + 5) % 7];
    let d = pc - target;
    if (d <= 0) d += 12;
    return m - d;
  };
  const pD = pB.map(([bar, s, l, n, v]) => [bar + 12, s, l, n, v]);
  playLead(song, 'lead', pD, leadOpts);
  for (const [bar, s, l, n] of pD) lead(song, 'lead2', song.at(bar, s), song.steps(l) - secs(0.02), thirdBelow(nm(n)), 0.35, { ...leadOpts, pan: 0 });
  return mixdown(song, {
    kick: { level: 0 },
    drums: { level: -5, rev: 0.25 },
    hats: { level: -9.5 },
    cym: { level: -12 },
    bass: { level: -2.5, duck: 0.45 },
    pad: { level: -7, duck: 0.55, rev: 0.35, chorus: { baseMs: 15, depthMs: 6, lfoCycles: 13, mix: 0.5 } },
    arp: { level: -8.5, dly: 0.4, rev: 0.2, duck: 0.3 },
    lead: { level: -3, dly: 0.3, rev: 0.25, chorus: { baseMs: 9, depthMs: 2, lfoCycles: 19, mix: 0.35 } },
    lead2: { level: -9, dly: 0.3, rev: 0.3, chorus: { baseMs: 11, depthMs: 3, lfoCycles: 21, mix: 0.5 } },
    fx: { level: -9, dly: 0.3, rev: 0.45 },
  }, { delaySamples: song.steps(3), delayFb: 0.42, reverb: { room: 0.88, damp: 0.3, scale: 1.2 }, reverbReturn: 0.95 }, -16);
}

export const TRACKS = { menu, aurora, dunes, metro, nebula };
