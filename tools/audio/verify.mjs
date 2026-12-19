#!/usr/bin/env node
// Decodes every assets/audio/*.m4a with ffmpeg and sanity-checks it:
// duration, decoded sample count (gapless edit list), true peak, loudness,
// spectral balance (share of energy below 120 Hz / 120 Hz-2 kHz / above 2 kHz)
// and loop-seam continuity for *_loop and music_* files.
//   node tools/audio/verify.mjs
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { SR, Biquad, integratedLoudness, maxMomentary, gainToDb } from './dsp.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DIR = join(here, '..', '..', 'assets', 'audio');

function decode(file) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString());
  const st = probe.streams[0];
  const ch = st.channels;
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', String(ch), '-ar', String(SR), '-'], { maxBuffer: 1 << 30 });
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const n = all.length / ch;
  const chans = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) chans[c][i] = all[i * ch + c];
  return { chans, codec: st.codec_name, bitrate: +probe.format.bit_rate, duration: +probe.format.duration };
}

function bands(chans) {
  const mono = chans[0].map((v, i) => (chans.length > 1 ? (v + chans[1][i]) / 2 : v));
  const lo = new Biquad('lowpass', 120, 0.7);
  const hi = new Biquad('highpass', 2000, 0.7);
  let eAll = 0, eLo = 0, eHi = 0;
  for (let i = 0; i < mono.length; i++) {
    const x = mono[i];
    const l = lo.process(x);
    const h = hi.process(x);
    eAll += x * x; eLo += l * l; eHi += h * h;
  }
  const pct = (e) => Math.round((100 * e) / (eAll || 1));
  return `${pct(eLo)}/${Math.max(0, 100 - pct(eLo) - pct(eHi))}/${pct(eHi)}%`;
}

function seam(chans) {
  let worst = 0;
  for (const c of chans) {
    const L = c.length;
    let acc = 0;
    for (let i = 1; i < L; i++) acc += (c[i] - c[i - 1]) ** 2;
    const rms = Math.sqrt(acc / (L - 1));
    worst = Math.max(worst, Math.abs(c[0] - c[L - 1]) / rms);
  }
  return worst;
}

let total = 0;
let ok = true;
console.log('file                    dur(s)  samples   kB  peak dBFS  loudness        lo/mid/hi   seam');
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.m4a')).sort()) {
  const p = join(DIR, f);
  const size = statSync(p).size;
  total += size;
  const { chans, codec } = decode(p);
  const n = chans[0].length;
  let pk = 0;
  for (const c of chans) for (const v of c) pk = Math.max(pk, Math.abs(v));
  const loop = f.startsWith('music_') || f.endsWith('_loop.m4a');
  const loud = loop ? `${integratedLoudness(chans).toFixed(1)} LUFS-I` : `${maxMomentary(chans).toFixed(1)} LUFS-M`;
  const s = loop ? seam(chans).toFixed(2) + 'x' : '-';
  const frames = n / 1024;
  if (loop && !Number.isInteger(frames)) {
    ok = false;
    console.log(`  !! ${f}: decoded length ${n} is not a multiple of 1024`);
  }
  if (gainToDb(pk) > -0.3) {
    ok = false;
    console.log(`  !! ${f}: peak too hot`);
  }
  if (codec !== 'aac') ok = false;
  console.log(
    `${f.padEnd(22)} ${(n / SR).toFixed(3).padStart(7)} ${String(n).padStart(8)} ${String(Math.round(size / 1024)).padStart(5)} ${gainToDb(pk).toFixed(1).padStart(8)}  ${loud.padEnd(15)} ${bands(chans).padStart(10)}  ${s}`,
  );
}
console.log(`\ntotal ${(total / 1024 / 1024).toFixed(2)} MB  ${ok ? 'OK' : 'ISSUES FOUND'}`);
process.exit(ok ? 0 : 1);
