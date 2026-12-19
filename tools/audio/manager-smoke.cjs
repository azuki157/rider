// Behavioural smoke test for src/audio/AudioManager.ts with mocked expo-audio / expo-asset.
// Run: node --require tsx/cjs tools/audio/manager-smoke.cjs
const Module = require('module');
const path = require('path');

Module._extensions['.m4a'] = (m, filename) => {
  m.exports = path.basename(filename);
};

const stats = { created: 0, removed: 0, volSets: 0, rateSets: 0, plays: 0, pauses: 0, seeks: 0, intervalsLive: 0, audioMode: [] };
const players = [];
const DUR = { 'gem.m4a': 0.37, 'flip.m4a': 0.26, 'engine_loop.m4a': 1, 'wind_loop.m4a': 2 };
let failVolume = false;

class MockPlayer {
  constructor(src) {
    this.src = src;
    this._vol = 1;
    this.loop = false;
    this.shouldCorrectPitch = true;
    this.playing = false;
    this.isLoaded = false;
    this.currentTime = 0;
    this.duration = 0;
    this._end = null;
    this.removed = false;
    this.rate = 1;
    stats.created++;
    players.push(this);
    setTimeout(() => {
      this.isLoaded = true;
      this.duration = DUR[src] ?? (src.startsWith('music_') ? 40 : 0.5);
    }, 20);
  }
  get volume() { return this._vol; }
  set volume(v) {
    if (failVolume) throw new Error('native boom');
    if (v < 0 || v > 1 || Number.isNaN(v)) throw new Error('bad volume ' + v);
    stats.volSets++;
    this._vol = v;
  }
  setPlaybackRate(r) {
    if (this.shouldCorrectPitch) throw new Error('pitch correction still on');
    stats.rateSets++;
    this.rate = r;
  }
  play() {
    if (this.removed) throw new Error('play after remove');
    stats.plays++;
    if (!this.loop && this.duration && this.currentTime >= this.duration) return; // finished: native would not restart
    this.playing = true;
    clearTimeout(this._end);
    if (!this.loop) {
      const remain = ((this.duration || 0.5) - this.currentTime) / this.rate;
      this._end = setTimeout(() => { this.playing = false; this.currentTime = this.duration || 0.5; }, remain * 1000);
    }
  }
  pause() { stats.pauses++; this.playing = false; clearTimeout(this._end); }
  seekTo(s) { stats.seeks++; return new Promise((r) => setTimeout(() => { this.currentTime = s; r(); }, 3)); }
  remove() { stats.removed++; this.removed = true; this.playing = false; clearTimeout(this._end); }
}

const mockAudio = {
  createAudioPlayer: (src) => new MockPlayer(src),
  setAudioModeAsync: async (m) => { stats.audioMode.push(m.interruptionMode); },
};
const mockAsset = { Asset: { fromModule: (m) => ({ downloadAsync: async () => ({ localUri: 'file://' + m }) }) } };

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req === 'expo-audio') return '/mock/expo-audio';
  if (req === 'expo-asset') return '/mock/expo-asset';
  return origResolve.call(this, req, ...rest);
};
for (const [id, exp] of [['/mock/expo-audio', mockAudio], ['/mock/expo-asset', mockAsset]]) {
  const m = new Module(id);
  m.filename = id;
  m.loaded = true;
  m.exports = exp;
  require.cache[id] = m;
}

// track live intervals
const si = global.setInterval;
const ci = global.clearInterval;
const live = new Set();
global.setInterval = (fn, ms) => { const h = si(fn, ms); live.add(h); return h; };
global.clearInterval = (h) => { live.delete(h); ci(h); };
global.__DEV__ = true;

const { audio } = require(path.join(__dirname, '..', '..', 'src', 'audio', 'AudioManager.ts'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, msg) => { if (!c) { console.error('FAIL:', msg); process.exitCode = 1; } else console.log('ok  ', msg); };
const music = () => players.filter((p) => p.src.startsWith('music_') && !p.removed);

(async () => {
  // calls before init must not throw and should be honoured after init
  audio.play('gem');
  audio.playMusic('menu');
  const p1 = audio.init();
  const p2 = audio.init();
  assert(p1 === p2, 'init is idempotent (same promise)');
  await p1;
  assert(stats.created === 18 + 2 + 1, `players after init: ${stats.created} (18 sfx + engine + wind + menu music)`);
  assert(players.every((p) => p.shouldCorrectPitch === false), 'pitch correction disabled on every player');
  assert(stats.audioMode[0] === 'doNotMix', 'audio mode doNotMix while music is on');

  await sleep(700);
  const m0 = music();
  assert(m0.length === 1 && m0[0].src === 'music_menu.m4a' && m0[0].playing, 'menu music playing after init');
  assert(Math.abs(m0[0].volume - 0.7) < 0.01, `menu music faded in to 0.7 (got ${m0[0].volume.toFixed(3)})`);
  assert(live.size === 0, 'ramp interval stopped when idle');

  // rapid gem triggers: gap dedupe + pool growth + stealing
  const before = stats.plays;
  for (let i = 0; i < 12; i++) { audio.play('gem', { rate: 1 + i * 0.05 }); await sleep(12); }
  const gems = players.filter((p) => p.src === 'gem.m4a');
  assert(gems.length === 3, `gem pool grew to 3 (got ${gems.length})`);
  await sleep(20);
  const gemPlays = stats.plays - before;
  assert(gemPlays >= 4 && gemPlays <= 8, `gem triggers deduped by 25 ms gap (${gemPlays} plays for 12 calls in ~150 ms)`);
  assert(gems.some((p) => Math.abs(p.rate - 1) > 0.01), 'rate forwarded to setPlaybackRate');
  await sleep(900);
  // voices re-armed: next play is a direct play() without a seek
  const seeksBefore = stats.seeks;
  audio.play('gem');
  assert(stats.seeks === seeksBefore, 're-armed voice plays without seeking');
  await sleep(10);
  assert(gems.some((p) => p.playing), 're-armed gem actually plays from start');

  // flip retrigger of a finished, not-yet-rearmed voice must still produce sound
  audio.play('flip');
  await sleep(40);
  audio.play('flip', { rate: 1.3 });
  audio.play('flip', { rate: 1.6 });
  await sleep(30);
  const flips = players.filter((p) => p.src === 'flip.m4a');
  assert(flips.filter((p) => p.playing).length >= 2, `overlapping flips (${flips.filter((p) => p.playing).length} playing)`);

  // crossfade
  audio.playMusic('menu');
  assert(music().length === 1, 'playMusic same track is a no-op');
  audio.playMusic('aurora');
  await sleep(300);
  assert(music().length === 2, 'crossfade: both tracks alive mid-fade');
  await sleep(800);
  const m1 = music();
  assert(m1.length === 1 && m1[0].src === 'music_aurora.m4a', 'old track released after crossfade');
  assert(Math.abs(m1[0].volume - 0.7) < 0.01, 'new track at full music volume');

  // ducking
  audio.setMusicDucked(true);
  await sleep(400);
  assert(Math.abs(m1[0].volume - 0.7 * 0.35) < 0.01, `ducked to 35% (${m1[0].volume.toFixed(3)})`);
  audio.setMusicDucked(false);
  await sleep(400);
  assert(Math.abs(m1[0].volume - 0.7) < 0.01, 'unducked');

  // engine: 60 Hz updates for 2 s, check native call budget
  audio.engineStart();
  const eng = players.find((p) => p.src === 'engine_loop.m4a');
  const wind = players.find((p) => p.src === 'wind_loop.m4a');
  assert(eng.playing && eng.loop, 'engine loop playing');
  const v0 = stats.volSets, r0 = stats.rateSets;
  const t0 = Date.now();
  let frame = 0;
  while (Date.now() - t0 < 2000) {
    const s = Math.min(1, frame / 90);
    const air = frame > 60 && frame < 100;
    audio.engineUpdate(s, frame % 40 < 30, air);
    frame++;
    await sleep(16);
  }
  const vps = (stats.volSets - v0) / 2, rps = (stats.rateSets - r0) / 2;
  for (let i = 0; i < 45; i++) { audio.engineUpdate(1, true, false); await sleep(16); }
  assert(vps <= 45 && rps <= 45, `native updates throttled: ${vps.toFixed(1)} vol/s, ${rps.toFixed(1)} rate/s over ${frame} frames (engine+wind, <=20/s each)`);
  assert(eng.rate > 1.5 && eng.rate <= 1.8, `engine rate follows speed (${eng.rate.toFixed(2)})`);
  assert(!wind.playing || wind.volume < 0.02, 'wind faded/paused after landing');

  // pause / resume
  audio.pauseAll();
  assert(!eng.playing && !m1[0].playing, 'pauseAll pauses engine and music');
  assert(live.size === 0, 'no ramp interval while paused');
  audio.engineUpdate(1, true, false); // ignored while paused
  assert(!eng.playing, 'engineUpdate ignored while paused');
  audio.resumeAll();
  await sleep(500);
  assert(eng.playing && m1[0].playing && Math.abs(m1[0].volume - 0.7) < 0.01, 'resumeAll restores engine + music');

  audio.engineStop();
  await sleep(300);
  assert(!eng.playing, 'engineStop fades and pauses');

  // music toggle
  audio.setMusicEnabled(false);
  await sleep(500);
  assert(music().length === 0, 'music off releases the player');
  assert(stats.audioMode.at(-1) === 'mixWithOthers', 'audio mode mixes with other apps while music is off');
  audio.playMusic('dunes');
  await sleep(50);
  assert(music().length === 0, 'playMusic while disabled only records the request');
  audio.setMusicEnabled(true);
  await sleep(800);
  assert(music().length === 1 && music()[0].src === 'music_dunes.m4a', 'music on resumes last requested track');
  audio.stopMusic();
  await sleep(800);
  assert(music().length === 0, 'stopMusic fades out and releases');

  // sfx toggle
  audio.setSfxEnabled(false);
  const p0 = stats.plays;
  audio.play('crash');
  audio.engineStart();
  assert(stats.plays === p0, 'sfx disabled: play/engine silent');
  audio.setSfxEnabled(true);
  await sleep(50);
  assert(eng.playing, 'sfx re-enabled while engine running -> engine resumes');
  audio.engineStop();

  // resilience: native errors never propagate
  failVolume = true;
  let threw = false;
  try {
    audio.play('boost', { volume: 0.3 });
    audio.playMusic('nebula');
    audio.setMusicDucked(true);
    audio.engineStart();
    for (let i = 0; i < 10; i++) audio.engineUpdate(Math.random(), true, i % 2 === 0);
    audio.play('nope', {});
    audio.engineUpdate(NaN, true, false);
    audio.pauseAll();
    audio.resumeAll();
  } catch (e) {
    threw = true;
    console.error(e);
  }
  await sleep(800);
  failVolume = false;
  assert(!threw, 'no exceptions escape when native calls throw / bad input');
  audio.engineStop();
  audio.stopMusic();
  await sleep(900);
  assert(live.size === 0, 'all ramp timers cleared at the end');
  console.log('stats', { ...stats, audioMode: stats.audioMode.join(',') });
  setTimeout(() => process.exit(process.exitCode || 0), 50);
})();
