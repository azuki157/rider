// VOLTLINE sound effects — original procedural designs.
import {
  SR, TAU, Osc, SVF, Biquad, OnePole, Reverb, mulberry32, secs, mtof, nm, perc, adsr,
  clamp, expLerp, smoothstep, echo, mix, fadeEdges,
} from './dsp.mjs';

const buf = (sec) => new Float32Array(secs(sec));

/** Mono reverb send helper: returns x + reverb(x)*wet, extended by `tail` seconds. */
function withReverb(x, wet, opts = {}, tail = 0.6) {
  const out = new Float32Array(x.length + secs(tail));
  const rv = new Reverb({ room: 0.6, damp: 0.5, scale: 0.7, preDelay: 0.008, ...opts });
  for (let i = 0; i < out.length; i++) {
    const v = i < x.length ? x[i] : 0;
    rv.process(v, v);
    out[i] = v + (rv.l + rv.r) * 0.5 * wet;
  }
  return out;
}

/** FM bell partial: carrier f, modulator ratio, index decays. */
function bell(out, start, f, amp, { ratio = 3.5, index = 2, indexTau = 0.08, tau = 0.3, attack = 0.002, dur = 1.2 } = {}) {
  const c = new Osc(0);
  const m = new Osc(0.25);
  const n = secs(dur);
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SR;
    const idx = index * Math.exp(-t / indexTau) + index * 0.08;
    const mv = m.sine(f * ratio);
    out[start + i] += c.pm(f, idx * mv) * perc(t, attack, tau) * amp;
  }
}

function sparkleGrains(out, rng, { count = 10, from = 0, to = 0.4, fLo = 3500, fHi = 8000, amp = 0.15, tau = 0.02, decay = 0.5 }) {
  for (let g = 0; g < count; g++) {
    const t0 = from + (to - from) * (g / count + rng() / count);
    const f = fLo + (fHi - fLo) * rng();
    const a = amp * (0.5 + 0.5 * rng()) * Math.exp(-(t0 - from) / Math.max(1e-3, decay));
    bell(out, secs(t0), f, a, { ratio: 1.5 + rng(), index: 0.6, indexTau: 0.01, tau: tau * (0.7 + rng() * 0.6), dur: tau * 8 });
  }
}

function noiseBurst(out, start, rng, { dur = 0.05, hp = 2000, lp = 12000, amp = 0.5, tau = 0.01, attack = 0.0005 }) {
  const h = new Biquad('highpass', hp, 0.7);
  const l = new Biquad('lowpass', lp, 0.7);
  const n = secs(dur);
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SR;
    out[start + i] += l.process(h.process(rng() * 2 - 1)) * perc(t, attack, tau) * amp;
  }
}

/** Modal "clank": inharmonic decaying partials (metal hit). */
function clank(out, start, rng, { base = 420, amp = 0.4, tau = 0.12, partials = [1, 2.76, 4.07, 5.93, 8.21] } = {}) {
  const n = secs(tau * 6);
  const ph = partials.map(() => rng());
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SR;
    let v = 0;
    for (let k = 0; k < partials.length; k++) {
      v += Math.sin(TAU * (base * partials[k] * t + ph[k])) * Math.exp(-t / (tau / (1 + k * 0.45))) / (1 + k * 0.6);
    }
    out[start + i] += v * amp * Math.min(1, t / 0.0008);
  }
}

// ======================================================================
export const SFX = {
  // ---------------------------------------------------------- jump
  jump() {
    const rng = mulberry32(101);
    const out = buf(0.4);
    const bp = new SVF();
    const sub = new Osc();
    const tone = new Osc();
    const tone2 = new Osc(0.3);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      // air whoosh, band-pass sweeping upward
      if ((i & 7) === 0) bp.set(expLerp(450, 4200, smoothstep(t / 0.26)), 1.6);
      bp.process(rng() * 2 - 1);
      const wEnv = perc(t, 0.018, 0.09) * (t < 0.34 ? 1 : 0);
      let v = bp.bp * wEnv * 1.1;
      // springy electric "pew" rising
      const f = expLerp(240, 760, smoothstep(t / 0.13));
      const tEnv = perc(t, 0.004, 0.075);
      v += (tone.tri(f) * 0.55 + tone2.sine(f * 2.01) * 0.25) * tEnv * 0.55;
      // short suspension push
      v += sub.sine(expLerp(150, 90, clamp(t / 0.06, 0, 1))) * perc(t, 0.004, 0.035) * 0.4;
      out[i] = v;
    }
    noiseBurst(out, 0, rng, { dur: 0.03, hp: 3000, amp: 0.18, tau: 0.006, attack: 0.002 });
    return out;
  },

  // ---------------------------------------------------------- flip
  flip() {
    const rng = mulberry32(102);
    const dry = buf(0.24);
    const c = new Osc();
    const m = new Osc(0.1);
    const s = new Osc(0.6);
    for (let i = 0; i < dry.length; i++) {
      const t = i / SR;
      const f = expLerp(1250, 2500, smoothstep(t / 0.07));
      const idx = 2.6 * Math.exp(-t / 0.03) + 0.35;
      let v = c.pm(f, idx * m.sine(f * 2)) * perc(t, 0.0015, 0.055);
      v += s.sine(f * 1.5) * perc(t, 0.003, 0.035) * 0.35;
      dry[i] = v * 0.6;
    }
    noiseBurst(dry, 0, rng, { dur: 0.012, hp: 4500, amp: 0.55, tau: 0.0025 });
    return fadeEdges(echo(dry, 0.052, 0.25, 0.28, 6000), 0.3, 20);
  },

  // ---------------------------------------------------------- land
  land() {
    const rng = mulberry32(103);
    const out = buf(0.36);
    const th = new Osc();
    const lp = new Biquad('lowpass', 1100, 0.7);
    const chirpBp = new SVF().set(2300, 3.5);
    const sq = new Osc(0.2);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      const f = expLerp(190, 80, clamp(t / 0.09, 0, 1));
      let v = Math.tanh(th.sine(f) * 2.2) * perc(t, 0.002, 0.07) * 0.7;
      v += lp.process(rng() * 2 - 1) * perc(t, 0.001, 0.045) * 0.7;
      // tire chirp
      const tc = t - 0.012;
      if (tc > 0) {
        chirpBp.process(rng() * 2 - 1);
        const ce = perc(tc, 0.006, 0.045);
        v += chirpBp.bp * ce * 0.5 + sq.sine(expLerp(1950, 1550, clamp(tc / 0.08, 0, 1))) * ce * 0.08;
      }
      out[i] = v;
    }
    return out;
  },

  // ---------------------------------------------------------- land hard
  landHard() {
    const rng = mulberry32(104);
    const out = buf(0.7);
    const th = new Osc();
    const th2 = new Osc(0.4);
    const lp = new SVF();
    const chirpBp = new SVF().set(2100, 3);
    const sq = new Osc(0.2);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      const f = expLerp(170, 62, clamp(t / 0.14, 0, 1));
      let v = Math.tanh((th.sine(f) + th2.sine(f * 2.02) * 0.45) * 3) * perc(t, 0.002, 0.12) * 0.75;
      if ((i & 7) === 0) lp.set(expLerp(2400, 300, clamp(t / 0.25, 0, 1)), 0.8);
      v += lp.process(rng() * 2 - 1) * perc(t, 0.001, 0.09) * 0.75;
      const tc = t - 0.015;
      if (tc > 0) {
        chirpBp.process(rng() * 2 - 1);
        const ce = perc(tc, 0.008, 0.08);
        v += chirpBp.bp * ce * 0.55 + sq.sine(expLerp(1800, 1300, clamp(tc / 0.14, 0, 1))) * ce * 0.08;
      }
      out[i] = v;
    }
    clank(out, secs(0.006), rng, { base: 380, amp: 0.22, tau: 0.09 });
    clank(out, secs(0.16), rng, { base: 520, amp: 0.07, tau: 0.06 });
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.5) / 1.1;
    return out;
  },

  // ---------------------------------------------------------- perfect
  perfect() {
    const rng = mulberry32(105);
    const out = buf(0.75);
    bell(out, 0, mtof(nm('E6')), 0.42, { ratio: 3.0, index: 2.2, tau: 0.22, dur: 0.75 });
    bell(out, 0, mtof(nm('E7')), 0.1, { ratio: 2.0, index: 1, tau: 0.12, dur: 0.5 });
    bell(out, secs(0.085), mtof(nm('B6')), 0.42, { ratio: 3.0, index: 2.2, tau: 0.3, dur: 0.66 });
    bell(out, secs(0.085), mtof(nm('B7')) * 0.5, 0.12, { ratio: 2.0, index: 0.8, tau: 0.2, dur: 0.6 });
    sparkleGrains(out, rng, { count: 14, from: 0.02, to: 0.45, fLo: 4000, fHi: 9000, amp: 0.12, tau: 0.018, decay: 0.35 });
    return withReverb(out, 0.35, { room: 0.55, scale: 0.6 }, 0.4);
  },

  // ---------------------------------------------------------- gem
  gem() {
    const rng = mulberry32(106);
    const out = buf(0.3);
    const f = mtof(nm('D7'));
    bell(out, 0, f, 0.5, { ratio: 1.41, index: 1.6, indexTau: 0.02, tau: 0.075, dur: 0.3 });
    bell(out, secs(0.035), f * 1.5, 0.28, { ratio: 2.0, index: 0.7, indexTau: 0.02, tau: 0.06, dur: 0.25 });
    noiseBurst(out, 0, rng, { dur: 0.01, hp: 6000, amp: 0.3, tau: 0.002 });
    return withReverb(out, 0.25, { room: 0.4, scale: 0.5 }, 0.25);
  },

  // ---------------------------------------------------------- boost
  boost() {
    const rng = mulberry32(107);
    const out = buf(0.7);
    const saws = [new Osc(0), new Osc(0.33), new Osc(0.71)];
    const det = [1, 1.007, 0.993];
    const lp = new SVF();
    const bp = new SVF();
    const hp = new Biquad('highpass', 3000, 0.7);
    const sub = new Osc();
    let crackle = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      const prog = clamp(t / 0.48, 0, 1);
      const f = expLerp(85, 380, Math.pow(prog, 0.8));
      if ((i & 7) === 0) {
        lp.set(expLerp(350, 5200, prog), 2.2);
        bp.set(expLerp(700, 6500, prog), 1.3);
      }
      let s = 0;
      for (let k = 0; k < 3; k++) s += saws[k].saw(f * det[k]);
      const env = clamp(t / 0.03, 0, 1) * (t < 0.5 ? 1 : Math.exp(-(t - 0.5) / 0.05));
      let v = lp.process(s / 3) * env * 0.75;
      bp.process(rng() * 2 - 1);
      v += bp.bp * env * 0.6;
      // electric arcs
      if (rng() < 140 / SR) crackle = 1;
      crackle *= 0.9965;
      v += hp.process((rng() * 2 - 1) * crackle) * 0.35 * env;
      v += sub.sine(expLerp(110, 55, clamp(t / 0.1, 0, 1))) * perc(t, 0.002, 0.06) * 0.6;
      out[i] = Math.tanh(v * 1.4);
    }
    return withReverb(out, 0.18, { room: 0.5, scale: 0.6 }, 0.3);
  },

  // ---------------------------------------------------------- crash
  crash() {
    const rng = mulberry32(108);
    const out = buf(1.3);
    const lp = new SVF();
    const boom = new Osc();
    const zap = new Osc();
    const zapM = new Osc(0.2);
    let zf = 900;
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      if ((i & 7) === 0) lp.set(expLerp(5000, 260, clamp(t / 0.85, 0, 1)), 0.9);
      let v = lp.process(rng() * 2 - 1) * perc(t, 0.002, 0.32) * 0.9;
      v += Math.tanh(boom.sine(expLerp(130, 48, clamp(t / 0.3, 0, 1))) * 3) * perc(t, 0.002, 0.2) * 0.6;
      if (i % secs(0.014) === 0) zf = 300 + rng() * 1900;
      if (t < 0.32) v += zap.pm(zf, 3 * zapM.sine(zf * 1.37)) * Math.exp(-t / 0.09) * 0.32;
      out[i] = v;
    }
    // glass debris
    for (let g = 0; g < 26; g++) {
      const t0 = 0.04 + Math.pow(rng(), 1.6) * 0.95;
      const a = 0.16 * (0.4 + 0.6 * rng()) * Math.exp(-t0 / 0.45);
      const f = 2600 + rng() * 5200;
      bell(out, secs(t0), f, a, { ratio: 1.3 + rng() * 1.7, index: 0.9, indexTau: 0.01, tau: 0.018 + rng() * 0.04, dur: 0.3 });
    }
    // bouncing metal parts
    [[0.07, 0.24, 360], [0.27, 0.14, 470], [0.46, 0.09, 410], [0.72, 0.05, 520]].forEach(([t0, a, f]) =>
      clank(out, secs(t0), rng, { base: f, amp: a, tau: 0.08 }),
    );
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * 1.6) / 1.2;
    return withReverb(out, 0.22, { room: 0.65, scale: 0.8 }, 0.5);
  },

  // ---------------------------------------------------------- score tick
  scoreTick() {
    const out = buf(0.08);
    const o = new Osc();
    const o2 = new Osc(0.25);
    const f = mtof(nm('G6'));
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      out[i] = (o.sine(f) * 0.8 + o2.sine(f * 2) * 0.12) * perc(t, 0.0012, 0.018) * 0.6;
    }
    return out;
  },

  // ---------------------------------------------------------- combo
  combo() {
    const out = buf(0.75);
    const notes = ['C6', 'E6', 'G6', 'B6', 'D7'].map((x) => mtof(nm(x)));
    notes.forEach((f, k) => {
      const start = secs(k * 0.048);
      const last = k === notes.length - 1;
      const sq = new Osc(0);
      const si = new Osc(0.3);
      const lp = new SVF();
      const n = secs(last ? 0.5 : 0.2);
      for (let i = 0; i < n && start + i < out.length; i++) {
        const t = i / SR;
        if ((i & 7) === 0) lp.set(1200 + 7000 * Math.exp(-t / 0.04), 0.9);
        const env = perc(t, 0.002, last ? 0.16 : 0.07);
        out[start + i] += (lp.process(sq.square(f, 0.35)) * 0.4 + si.sine(f) * 0.5) * env * 0.42;
      }
    });
    return withReverb(echo(out, 0.09, 0.3, 0.3, 5000), 0.2, { room: 0.5, scale: 0.6 }, 0.25);
  },

  // ---------------------------------------------------------- UI
  uiTap() {
    const rng = mulberry32(110);
    const out = buf(0.09);
    const o = new Osc();
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      out[i] = o.sine(expLerp(1050, 1500, clamp(t / 0.02, 0, 1))) * perc(t, 0.001, 0.022) * 0.55;
    }
    noiseBurst(out, 0, rng, { dur: 0.008, hp: 2500, lp: 9000, amp: 0.22, tau: 0.0015, attack: 0.0008 });
    return out;
  },

  uiBack() {
    const out = buf(0.16);
    [[0, 'A5'], [0.05, 'E5']].forEach(([t0, nn]) => {
      const o = new Osc();
      const o2 = new Osc(0.5);
      const f = mtof(nm(nn));
      const s = secs(t0);
      for (let i = 0; i < secs(0.1) && s + i < out.length; i++) {
        const t = i / SR;
        out[s + i] += (o.sine(f) + o2.tri(f * 2) * 0.12) * perc(t, 0.0015, 0.028) * 0.5;
      }
    });
    return out;
  },

  uiToggle() {
    const rng = mulberry32(111);
    const out = buf(0.12);
    noiseBurst(out, 0, rng, { dur: 0.012, hp: 1800, lp: 7000, amp: 0.35, tau: 0.0025, attack: 0.0008 });
    noiseBurst(out, secs(0.032), rng, { dur: 0.012, hp: 2600, lp: 9000, amp: 0.25, tau: 0.002, attack: 0.0008 });
    const o = new Osc();
    const f = mtof(nm('E6'));
    const s = secs(0.03);
    for (let i = 0; s + i < out.length; i++) {
      const t = i / SR;
      out[s + i] += o.sine(f) * perc(t, 0.001, 0.025) * 0.45;
    }
    return out;
  },

  // ---------------------------------------------------------- reward
  reward() {
    const rng = mulberry32(112);
    const out = buf(0.95);
    ['G5', 'B5', 'D6', 'G6', 'B6'].forEach((nn, k) => {
      bell(out, secs(k * 0.065), mtof(nm(nn)), 0.3, { ratio: 2.0, index: 1.4, indexTau: 0.05, tau: 0.18 + k * 0.04, dur: 0.85 });
      bell(out, secs(k * 0.065), mtof(nm(nn)) * 2, 0.08, { ratio: 3.5, index: 1, indexTau: 0.02, tau: 0.08, dur: 0.4 });
    });
    // shimmer swell
    const bp = new SVF().set(7000, 0.9);
    for (let i = 0; i < secs(0.6); i++) {
      const t = i / SR;
      bp.process(rng() * 2 - 1);
      out[i] += bp.bp * Math.sin(Math.PI * clamp(t / 0.6, 0, 1)) * 0.12;
    }
    sparkleGrains(out, rng, { count: 16, from: 0.1, to: 0.7, fLo: 4500, fHi: 9500, amp: 0.1, tau: 0.02, decay: 0.5 });
    return withReverb(out, 0.3, { room: 0.6, scale: 0.7 }, 0.5);
  },

  // ---------------------------------------------------------- unlock fanfare
  unlock() {
    const rng = mulberry32(113);
    const out = buf(1.5);
    const stabs = [
      [0.0, 0.13, ['Ab3', 'C4', 'Eb4', 'Ab4']],
      [0.17, 0.13, ['Bb3', 'D4', 'F4', 'Bb4']],
      [0.36, 0.95, ['C4', 'E4', 'G4', 'C5', 'E5']],
    ];
    stabs.forEach(([t0, dur, chord], si) => {
      const start = secs(t0);
      chord.forEach((nn, ci) => {
        const f = mtof(nm(nn));
        const o1 = new Osc(rng());
        const o2 = new Osc(rng());
        const lp = new SVF();
        const rel = 0.25;
        const n = secs(dur + rel);
        for (let i = 0; i < n && start + i < out.length; i++) {
          const t = i / SR;
          const env = adsr(t, dur, 0.012, 0.25, 0.7, rel);
          if ((i & 15) === 0) lp.set(900 + 4200 * Math.exp(-t / 0.12) + (si === 2 ? 1500 * smoothstep(t / 0.6) : 0), 1.1);
          const s = o1.saw(f * 1.004) + o2.saw(f * 0.996);
          out[start + i] += lp.process(s) * env * 0.11 * (ci === 0 ? 1.2 : 1);
        }
      });
      // tom hit under each stab
      const tom = new Osc();
      for (let i = 0; i < secs(0.3); i++) {
        const t = i / SR;
        out[start + i] += Math.tanh(tom.sine(expLerp(si === 2 ? 160 : 190, 80, clamp(t / 0.12, 0, 1))) * 2) * perc(t, 0.002, 0.08) * 0.45;
      }
    });
    bell(out, secs(0.36), mtof(nm('C7')), 0.18, { ratio: 3.0, index: 1.5, tau: 0.35, dur: 1.1 });
    sparkleGrains(out, rng, { count: 18, from: 0.38, to: 1.1, fLo: 4000, fHi: 9000, amp: 0.1, tau: 0.025, decay: 0.6 });
    // riser into the final chord
    const bp = new SVF();
    for (let i = 0; i < secs(0.36); i++) {
      const t = i / SR;
      if ((i & 7) === 0) bp.set(expLerp(1200, 7000, t / 0.36), 1.2);
      bp.process(rng() * 2 - 1);
      out[i] += bp.bp * (t / 0.36) * 0.25;
    }
    return withReverb(out, 0.3, { room: 0.7, scale: 0.85 }, 0.6);
  },

  // ---------------------------------------------------------- level complete
  levelComplete() {
    const rng = mulberry32(114);
    const out = buf(2.25);
    // original 2 s victory phrase (C major)
    const melody = [
      [0.0, 0.09, 'G4'], [0.1, 0.09, 'C5'], [0.2, 0.09, 'E5'], [0.3, 0.18, 'G5'],
      [0.5, 0.09, 'E5'], [0.6, 0.09, 'G5'], [0.7, 0.09, 'A5'], [0.8, 0.11, 'B5'], [0.92, 1.0, 'C6'],
    ];
    const chords = [
      [0.0, 0.48, ['C4', 'E4', 'G4']],
      [0.5, 0.2, ['A3', 'C4', 'F4']],
      [0.7, 0.2, ['B3', 'D4', 'G4']],
      [0.92, 1.0, ['C4', 'E4', 'G4', 'C5']],
    ];
    melody.forEach(([t0, dur, nn]) => {
      const f = mtof(nm(nn));
      const a = new Osc(rng());
      const b = new Osc(rng());
      const vib = new Osc();
      const lp = new SVF();
      const start = secs(t0);
      const rel = 0.18;
      for (let i = 0; i < secs(dur + rel) && start + i < out.length; i++) {
        const t = i / SR;
        const vv = 1 + 0.006 * smoothstep((t - 0.25) / 0.3) * vib.sine(5.8);
        if ((i & 15) === 0) lp.set(1800 + 3500 * Math.exp(-t / 0.08), 0.9);
        const s = a.square(f * vv, 0.3) * 0.5 + b.saw(f * vv * 1.003) * 0.5;
        out[start + i] += lp.process(s) * adsr(t, dur, 0.006, 0.12, 0.75, rel) * 0.26;
      }
      bell(out, start, f * 2, 0.06, { ratio: 2, index: 0.8, tau: 0.08, dur: 0.3 });
    });
    chords.forEach(([t0, dur, ch]) => {
      const start = secs(t0);
      ch.forEach((nn) => {
        const f = mtof(nm(nn));
        const o1 = new Osc(rng());
        const o2 = new Osc(rng());
        const lp = new SVF().set(1400, 0.7);
        const rel = 0.3;
        for (let i = 0; i < secs(dur + rel) && start + i < out.length; i++) {
          const t = i / SR;
          out[start + i] += lp.process(o1.saw(f * 1.005) + o2.saw(f * 0.995)) * adsr(t, dur, 0.01, 0.3, 0.6, rel) * 0.06;
        }
      });
    });
    // kick + cymbal on the final chord, light hats before
    const kStart = secs(0.92);
    const k = new Osc();
    for (let i = 0; i < secs(0.4); i++) {
      const t = i / SR;
      out[kStart + i] += Math.tanh(k.sine(expLerp(140, 48, clamp(t / 0.08, 0, 1))) * 2.5) * perc(t, 0.002, 0.16) * 0.55;
    }
    const cym = new Biquad('highpass', 5500, 0.7);
    for (let i = 0; kStart + i < out.length; i++) {
      const t = i / SR;
      out[kStart + i] += cym.process(rng() * 2 - 1) * perc(t, 0.003, 0.45) * 0.16;
    }
    [0, 0.2, 0.4, 0.6, 0.8].forEach((t0) => noiseBurst(out, secs(t0), rng, { dur: 0.05, hp: 7500, amp: 0.12, tau: 0.012 }));
    sparkleGrains(out, rng, { count: 20, from: 0.95, to: 1.8, fLo: 4000, fHi: 9500, amp: 0.07, tau: 0.03, decay: 0.7 });
    return withReverb(out, 0.28, { room: 0.7, scale: 0.85 }, 0.5);
  },

  // ---------------------------------------------------------- new best
  newBest() {
    const rng = mulberry32(115);
    const out = buf(1.05);
    // upward swoosh
    const o = new Osc();
    const o2 = new Osc(0.5);
    const lp = new SVF();
    for (let i = 0; i < secs(0.2); i++) {
      const t = i / SR;
      const f = expLerp(330, 1320, smoothstep(t / 0.18));
      if ((i & 7) === 0) lp.set(1500 + 6000 * (t / 0.2), 1.2);
      out[i] += lp.process(o.saw(f) + o2.saw(f * 1.01)) * clamp(t / 0.02, 0, 1) * (1 - t / 0.2) * 0.25;
    }
    const s = secs(0.17);
    ['E5', 'G#5', 'B5', 'E6'].forEach((nn, ci) => {
      const f = mtof(nm(nn));
      const a = new Osc(rng());
      const b = new Osc(rng());
      const fl = new SVF();
      const dur = 0.5;
      const rel = 0.3;
      for (let i = 0; i < secs(dur + rel) && s + i < out.length; i++) {
        const t = i / SR;
        if ((i & 15) === 0) fl.set(1500 + 5000 * Math.exp(-t / 0.15), 1);
        out[s + i] += fl.process(a.saw(f * 1.004) + b.square(f * 0.997, 0.4) * 0.6) * adsr(t, dur, 0.008, 0.2, 0.6, rel) * 0.085 * (ci === 3 ? 1.2 : 1);
      }
      bell(out, s + secs(ci * 0.025), f * 2, 0.08, { ratio: 3, index: 1.2, tau: 0.25, dur: 0.8 });
    });
    const k = new Osc();
    for (let i = 0; i < secs(0.35); i++) {
      const t = i / SR;
      out[s + i] += Math.tanh(k.sine(expLerp(150, 50, clamp(t / 0.08, 0, 1))) * 2.5) * perc(t, 0.002, 0.13) * 0.5;
    }
    sparkleGrains(out, rng, { count: 14, from: 0.2, to: 0.8, fLo: 4500, fHi: 9500, amp: 0.08, tau: 0.025, decay: 0.5 });
    return withReverb(out, 0.25, { room: 0.65, scale: 0.8 }, 0.45);
  },

  // ---------------------------------------------------------- countdown
  countdown() {
    const out = buf(0.2);
    const o = new Osc();
    const q = new Osc();
    const lp = new SVF().set(3500, 0.7);
    const f = 880;
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      const env = adsr(t, 0.11, 0.003, 0.05, 0.8, 0.06);
      out[i] = (o.sine(f) * 0.7 + lp.process(q.square(f, 0.5)) * 0.18) * env * 0.6;
    }
    return out;
  },
};

// ======================================================================
// Seamless loops. Every periodic component completes an integer number of
// cycles over the loop length; noise is made periodic by construction and
// filters are run for several periods so their state is periodic too.

/** Engine hum. L should be a multiple of 1024 (AAC frame) for gapless looping. */
export function engineLoop(L) {
  const rng = mulberry32(201);
  const unit = SR / L; // Hz per cycle-per-loop
  const fq = (k) => k * unit;
  const noise = new Float32Array(L);
  for (let i = 0; i < L; i++) noise[i] = rng() * 2 - 1;
  const saws = [[110, 0.45], [111, 0.35], [109, 0.3], [220, 0.18], [221, 0.12]].map(([k, a]) => ({ o: new Osc(rng()), f: fq(k), a }));
  const sub = new Osc();
  const whine = new Osc();
  const whine2 = new Osc(0.3);
  const lfoW = new Osc();
  const lpL = new SVF().set(1500, 1.1);
  const bpN = new SVF().set(2600, 0.8);
  const hpOut = new Biquad('highpass', 45, 0.7);
  const periods = 4;
  const out = new Float32Array(L);
  for (let k = 0; k < L * periods; k++) {
    const n = k % L;
    const ph = n / L;
    // rhythmic motor pulse: 12 per loop
    const pulse = 0.5 + 0.5 * Math.cos(TAU * 12 * ph);
    const throb = 0.72 + 0.28 * pulse * pulse;
    let s = 0;
    for (const v of saws) s += v.o.saw(v.f) * v.a;
    let y = lpL.process(s) * throb;
    y += sub.tri(fq(55)) * 0.35;
    const wv = 1 + 0.004 * lfoW.sine(fq(6));
    y += (whine.sine(fq(880) * wv) * 0.06 + whine2.sine(fq(1321) * wv) * 0.025) * (0.8 + 0.2 * pulse);
    bpN.process(noise[n]);
    y += bpN.bp * 0.16 * (0.6 + 0.4 * pulse);
    y = Math.tanh(y * 1.3) * 0.8;
    y = hpOut.process(y);
    if (k >= L * (periods - 1)) out[n] = y;
  }
  return out;
}

/** Airy wind loop with periodic gusts. */
export function windLoop(L) {
  const rng = mulberry32(202);
  const noise = new Float32Array(L);
  for (let i = 0; i < L; i++) noise[i] = rng() * 2 - 1;
  const bp1 = new SVF();
  const bp2 = new SVF();
  const hp = new Biquad('highpass', 2500, 0.7);
  const periods = 4;
  const out = new Float32Array(L);
  for (let k = 0; k < L * periods; k++) {
    const n = k % L;
    const ph = n / L;
    const m1 = Math.sin(TAU * ph) * 0.7 + Math.sin(TAU * 3 * ph + 1.3) * 0.3;
    const m2 = Math.sin(TAU * 2 * ph + 0.7);
    if ((k & 7) === 0) {
      bp1.set(650 * Math.pow(2, 0.9 * m1), 1.4);
      bp2.set(1900 * Math.pow(2, 0.6 * m2), 2.2);
    }
    const x = noise[n];
    bp1.process(x);
    bp2.process(x);
    const gust = 0.75 + 0.25 * Math.sin(TAU * 2 * ph + 2.1);
    const y = (bp1.bp * 0.9 + bp2.bp * 0.45 * (0.6 + 0.4 * m2) + hp.process(x) * 0.05) * gust;
    if (k >= L * (periods - 1)) out[n] = y;
  }
  return out;
}

export { mix };
