#!/usr/bin/env node
// VOLTLINE audio generator.
//   node tools/audio/generate.mjs            -> regenerate everything
//   node tools/audio/generate.mjs gem crash  -> only the named assets (file base names)
//
// All sounds and music are original, synthesized procedurally from seeded
// RNGs, so output is deterministic. WAVs are rendered to a temp dir and
// encoded to AAC (.m4a) with ffmpeg into assets/audio/.

import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  SR, Biquad, writeWav, maxMomentary, integratedLoudness, dbToGain, limit, peakOf, gainToDb, fadeEdges, trimTail,
} from './dsp.mjs';
import { SFX, engineLoop, windLoop } from './sfx.mjs';
import { TRACKS } from './music.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', '..', 'assets', 'audio');
mkdirSync(OUT, { recursive: true });
// --keep-wav <dir> keeps the intermediate WAV renders (useful for inspection).
const argv = process.argv.slice(2);
const keepIdx = argv.indexOf('--keep-wav');
const KEEP = keepIdx >= 0 ? argv.splice(keepIdx, 2)[1] : null;
if (KEEP) mkdirSync(KEEP, { recursive: true });
const TMP = KEEP ?? mkdtempSync(join(tmpdir(), 'voltline-audio-'));

// File name, generator, loudness target. SFX are levelled on their max
// momentary loudness (LUFS, 400 ms window) so they sit consistently.
const SFX_SPECS = [
  ['jump', 'jump', -17],
  ['flip', 'flip', -15],
  ['land', 'land', -17],
  ['land_hard', 'landHard', -14.5],
  ['perfect', 'perfect', -13],
  ['gem', 'gem', -15],
  ['boost', 'boost', -12],
  ['crash', 'crash', -12],
  ['score_tick', 'scoreTick', -20],
  ['combo', 'combo', -13.5],
  ['ui_tap', 'uiTap', -19],
  ['ui_back', 'uiBack', -18],
  ['ui_toggle', 'uiToggle', -18],
  ['reward', 'reward', -13],
  ['unlock', 'unlock', -12.5],
  ['level_complete', 'levelComplete', -13],
  ['new_best', 'newBest', -12],
  ['countdown', 'countdown', -15],
];

const LOOP_SPECS = [
  // name, generator, length in AAC frames (1024 samples), integrated LUFS target
  ['engine_loop', engineLoop, 43, -15],
  ['wind_loop', windLoop, 86, -19],
];

// ffmpeg's default AAC coder ("twoloop") can overshoot badly (+4 dB) on short
// low-frequency transients (thumps); the "fast" coder keeps decoded peaks
// under the ceiling, so it is used for SFX. Music uses the default coder.
function encode(name, channels, bitrate, coder = null) {
  const wav = join(TMP, `${name}.wav`);
  const m4a = join(OUT, `${name}.m4a`);
  writeWav(wav, channels, name.length * 7919);
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', wav,
    '-c:a', 'aac', ...(coder ? ['-aac_coder', coder] : []), '-b:a', bitrate, '-ar', String(SR),
    '-map_metadata', '-1', '-fflags', '+bitexact',
    '-movflags', '+faststart', m4a,
  ]);
  return m4a;
}

/** |x[0]-x[L-1]| relative to the RMS sample-to-sample step (≈1 means seamless). */
function seamRatio(channels) {
  let worst = 0;
  for (const c of channels) {
    const L = c.length;
    let acc = 0;
    for (let i = 1; i < L; i++) acc += (c[i] - c[i - 1]) ** 2;
    const rms = Math.sqrt(acc / (L - 1)) || 1e-9;
    worst = Math.max(worst, Math.abs(c[0] - c[L - 1]) / rms);
  }
  return worst;
}

function fmt(name, ch, extra = '') {
  const dur = ch[0].length / SR;
  const pk = gainToDb(peakOf(ch));
  return `${name.padEnd(16)} ${dur.toFixed(3).padStart(7)} s  peak ${pk.toFixed(1).padStart(5)} dBFS ${extra}`;
}

const only = new Set(argv);
const want = (n) => only.size === 0 || only.has(n);
const t0 = Date.now();

// ---------------------------------------------------------------- SFX
for (const [file, key, target] of SFX_SPECS) {
  if (!want(file)) continue;
  let x = SFX[key]();
  // phone-speaker friendly: remove sub rumble and lean out the low end so the
  // loudness normalisation brings the audible mids up instead
  const eq = [new Biquad('highpass', 55, 0.7), new Biquad('lowshelf', 120, 0.7, -4)];
  for (let i = 0; i < x.length; i++) x[i] = eq[1].process(eq[0].process(x[i]));
  x = trimTail(fadeEdges(x, 0.3, 4), -56, 30);
  const lu = maxMomentary([x]);
  let g = dbToGain(target - lu);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  const gr = Math.max(0, gainToDb(peakOf([x])) + 2);
  // soft knee above -6 dBFS, then brickwall at -2 dBFS (leaves room for AAC overshoot)
  const knee = dbToGain(-6);
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > knee) x[i] = Math.sign(x[i]) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
  }
  x = limit([x], -2, 1.5, 50)[0];
  const after = maxMomentary([x]);
  encode(file, [x], '96k', 'fast');
  console.log(fmt(file, [x], `mom.max ${after.toFixed(1)} LUFS  limiter ${gr.toFixed(1)} dB`));
}

// ---------------------------------------------------------------- loops
for (const [file, gen, frames, target] of LOOP_SPECS) {
  if (!want(file)) continue;
  const L = frames * 1024;
  const x = gen(L);
  const lu = integratedLoudness([x]);
  const g = dbToGain(target - lu);
  for (let i = 0; i < L; i++) x[i] *= g;
  // periodic limiting: three periods, keep the middle one (full look-ahead + release history)
  const three = new Float32Array(3 * L);
  for (let k = 0; k < 3; k++) three.set(x, k * L);
  const y = limit([three], -1.2, 2, 80)[0].slice(L, 2 * L);
  const seam = seamRatio([y]);
  encode(file, [y], '96k', 'fast');
  console.log(fmt(file, [y], `int ${integratedLoudness([y]).toFixed(1)} LUFS  seam ${seam.toFixed(2)}x`));
}

// ---------------------------------------------------------------- music
for (const [name, fn] of Object.entries(TRACKS)) {
  const file = `music_${name}`;
  if (!want(file)) continue;
  const ts = Date.now();
  const { channels, report } = fn();
  const seam = seamRatio(channels);
  encode(file, channels, '128k');
  console.log(fmt(file, channels, `seam ${seam.toFixed(2)}x  (${((Date.now() - ts) / 1000).toFixed(1)} s)`));
  for (const [bus, line] of Object.entries(report)) console.log(`    ${bus.padEnd(7)} ${line}`);
}

if (!KEEP) rmSync(TMP, { recursive: true, force: true });
let total = 0;
for (const f of [...SFX_SPECS.map((s) => s[0]), ...LOOP_SPECS.map((s) => s[0]), ...Object.keys(TRACKS).map((t) => `music_${t}`)]) {
  try {
    total += statSync(join(OUT, `${f}.m4a`)).size;
  } catch {
    /* not generated in this run */
  }
}
console.log(`\nassets/audio total ${(total / 1024 / 1024).toFixed(2)} MB  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
