/**
 * VOLTLINE runtime audio.
 *
 * Imperative wrapper around expo-audio (`createAudioPlayer`) that lives
 * outside React. All assets are original and generated offline by
 * `node tools/audio/generate.mjs`.
 *
 * Design notes
 * - Never throws into callers; every native call is guarded.
 * - SFX voices are small pools of players. After a voice finishes it is
 *   "re-armed" (pause + seek to 0) so the next trigger is a single `play()`
 *   with no seek latency. Busy voices are retriggered with pause -> seek -> play
 *   (awaiting the seek, because on iOS `seekTo` is async while `play` is sync).
 * - Pitch correction is turned OFF on every player so `rate` shifts pitch
 *   (iOS/Android default to pitch-corrected time stretching).
 * - Volume ramps run on a single 30 ms interval that only exists while a
 *   ramp is active.
 * - `engineUpdate` is called every frame; it only smooths numbers in JS and
 *   pushes rate/volume to native at most ~20x per second when they changed.
 */
import { Asset } from 'expo-asset';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import type { AudioPlayer } from 'expo-audio';

export type Sfx =
  | 'jump'
  | 'flip'
  | 'land'
  | 'landHard'
  | 'perfect'
  | 'gem'
  | 'boost'
  | 'crash'
  | 'scoreTick'
  | 'combo'
  | 'uiTap'
  | 'uiBack'
  | 'uiToggle'
  | 'reward'
  | 'unlock'
  | 'levelComplete'
  | 'newBest'
  | 'countdown';

export type MusicTrack = 'menu' | 'aurora' | 'dunes' | 'metro' | 'nebula';

export interface AudioApi {
  init(): Promise<void>;
  setSfxEnabled(on: boolean): void;
  setMusicEnabled(on: boolean): void;
  play(sfx: Sfx, opts?: { volume?: number; rate?: number }): void;
  playMusic(track: MusicTrack): void;
  stopMusic(): void;
  setMusicDucked(ducked: boolean): void;
  engineStart(): void;
  engineUpdate(speed01: number, throttle: boolean, airborne: boolean): void;
  engineStop(): void;
  /** per-vehicle engine voice: multiplies the playback rate (deep chopper vs. hover whine) */
  setEnginePitch(pitch: number): void;
  pauseAll(): void;
  resumeAll(): void;
}

// ------------------------------------------------------------------ assets
const SFX_FILES: Record<Sfx, number> = {
  jump: require('../../assets/audio/jump.m4a'),
  flip: require('../../assets/audio/flip.m4a'),
  land: require('../../assets/audio/land.m4a'),
  landHard: require('../../assets/audio/land_hard.m4a'),
  perfect: require('../../assets/audio/perfect.m4a'),
  gem: require('../../assets/audio/gem.m4a'),
  boost: require('../../assets/audio/boost.m4a'),
  crash: require('../../assets/audio/crash.m4a'),
  scoreTick: require('../../assets/audio/score_tick.m4a'),
  combo: require('../../assets/audio/combo.m4a'),
  uiTap: require('../../assets/audio/ui_tap.m4a'),
  uiBack: require('../../assets/audio/ui_back.m4a'),
  uiToggle: require('../../assets/audio/ui_toggle.m4a'),
  reward: require('../../assets/audio/reward.m4a'),
  unlock: require('../../assets/audio/unlock.m4a'),
  levelComplete: require('../../assets/audio/level_complete.m4a'),
  newBest: require('../../assets/audio/new_best.m4a'),
  countdown: require('../../assets/audio/countdown.m4a'),
};

const MUSIC_FILES: Record<MusicTrack, number> = {
  menu: require('../../assets/audio/music_menu.m4a'),
  aurora: require('../../assets/audio/music_aurora.m4a'),
  dunes: require('../../assets/audio/music_dunes.m4a'),
  metro: require('../../assets/audio/music_metro.m4a'),
  nebula: require('../../assets/audio/music_nebula.m4a'),
};

const ENGINE_FILE: number = require('../../assets/audio/engine_loop.m4a');
const WIND_FILE: number = require('../../assets/audio/wind_loop.m4a');

// ------------------------------------------------------------------ mix
interface SfxConfig {
  /** base volume 0..1 */
  vol: number;
  /** max simultaneous voices (pool grows lazily up to this) */
  pool: number;
  /** fallback duration in seconds until the native duration is known */
  dur: number;
  /** ignore re-triggers closer than this (ms) */
  gap: number;
}

const SFX_CONFIG: Record<Sfx, SfxConfig> = {
  jump: { vol: 0.85, pool: 2, dur: 0.42, gap: 40 },
  flip: { vol: 0.8, pool: 3, dur: 0.26, gap: 30 },
  land: { vol: 0.85, pool: 2, dur: 0.38, gap: 60 },
  landHard: { vol: 0.9, pool: 1, dur: 0.72, gap: 60 },
  perfect: { vol: 0.85, pool: 1, dur: 1.07, gap: 80 },
  gem: { vol: 0.75, pool: 3, dur: 0.38, gap: 25 },
  boost: { vol: 0.85, pool: 2, dur: 1.03, gap: 60 },
  crash: { vol: 1, pool: 1, dur: 1.42, gap: 150 },
  scoreTick: { vol: 0.55, pool: 2, dur: 0.1, gap: 30 },
  combo: { vol: 0.85, pool: 1, dur: 0.79, gap: 80 },
  uiTap: { vol: 0.8, pool: 2, dur: 0.1, gap: 30 },
  uiBack: { vol: 0.8, pool: 1, dur: 0.17, gap: 30 },
  uiToggle: { vol: 0.8, pool: 1, dur: 0.14, gap: 30 },
  reward: { vol: 0.9, pool: 1, dur: 1.37, gap: 60 },
  unlock: { vol: 1, pool: 1, dur: 2.12, gap: 150 },
  levelComplete: { vol: 1, pool: 1, dur: 2.77, gap: 300 },
  newBest: { vol: 1, pool: 1, dur: 1.42, gap: 150 },
  countdown: { vol: 0.85, pool: 1, dur: 0.21, gap: 50 },
};

const MUSIC_VOL = 0.7;
const MUSIC_DUCK = 0.35;
const CROSSFADE_MS = 600;
const DUCK_MS = 280;
const ENGINE_VOL = 0.5;
const WIND_VOL = 0.55;
const ENGINE_PUSH_MS = 50; // max 20 native updates / s
const SFX_RATE_MIN = 0.5;
const SFX_RATE_MAX = 2;

// ------------------------------------------------------------------ helpers
const now: () => number =
  typeof globalThis.performance?.now === 'function' ? () => globalThis.performance.now() : () => Date.now();

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

function warn(msg: string, err?: unknown) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    // eslint-disable-next-line no-console
    console.warn(`[audio] ${msg}`, err ?? '');
  }
}

function safe(fn: () => void, what: string) {
  try {
    fn();
  } catch (e) {
    warn(what, e);
  }
}

/** A player with the last values we pushed to native (to skip redundant calls). */
interface Voice {
  p: AudioPlayer;
  vol: number;
  rate: number;
  /** paused at position 0, ready for an instant play() */
  armed: boolean;
  /** estimated end of current playback (ms, `now()` clock) */
  busyUntil: number;
  startedAt: number;
  /** bumps on every trigger; stale re-arm callbacks compare against it */
  gen: number;
  rearmTimer: ReturnType<typeof setTimeout> | null;
  durKnown: number;
  removed: boolean;
}

function makeVoice(source: number, loop = false): Voice | null {
  try {
    const p = createAudioPlayer(source, { updateInterval: 1000 });
    safe(() => {
      p.shouldCorrectPitch = false;
      p.loop = loop;
      p.volume = 1;
    }, 'player setup');
    return { p, vol: 1, rate: 1, armed: true, busyUntil: 0, startedAt: 0, gen: 0, rearmTimer: null, durKnown: 0, removed: false };
  } catch (e) {
    warn('createAudioPlayer failed', e);
    return null;
  }
}

function setVol(v: Voice, vol: number) {
  const x = clamp(vol, 0, 1);
  if (Math.abs(x - v.vol) < 0.0015) return;
  v.vol = x;
  safe(() => {
    v.p.volume = x;
  }, 'volume');
}

function setRate(v: Voice, rate: number) {
  if (Math.abs(rate - v.rate) < 0.002) return;
  v.rate = rate;
  // setPlaybackRate without a quality keeps pitch correction off (varispeed)
  safe(() => v.p.setPlaybackRate(rate), 'rate');
}

function releaseVoice(v: Voice | null) {
  if (!v || v.removed) return;
  v.removed = true;
  if (v.rearmTimer) clearTimeout(v.rearmTimer);
  safe(() => v.p.pause(), 'pause');
  safe(() => v.p.remove(), 'remove');
}

// ------------------------------------------------------------------ ramps
interface Ramp {
  v: Voice;
  from: number;
  to: number;
  start: number;
  dur: number;
  waitLoaded: boolean;
  done?: () => void;
}

class Ramps {
  private ramps = new Map<Voice, Ramp>();
  private timer: ReturnType<typeof setInterval> | null = null;

  to(v: Voice, to: number, ms: number, done?: () => void, waitLoaded = false) {
    // note: a superseded ramp never fires its completion callback
    if (ms <= 0) {
      this.ramps.delete(v);
      setVol(v, to);
      done?.();
      this.maybeStop();
      return;
    }
    this.ramps.set(v, { v, from: v.vol, to, start: now(), dur: ms, waitLoaded, done });
    if (!this.timer) this.timer = setInterval(() => this.tick(), 30);
  }

  cancel(v: Voice) {
    this.ramps.delete(v);
    this.maybeStop();
  }

  has(v: Voice) {
    return this.ramps.has(v);
  }

  target(v: Voice): number | undefined {
    return this.ramps.get(v)?.to;
  }

  /** Jump every ramp to its end state (used when pausing). */
  finishAll() {
    const all = [...this.ramps.values()];
    this.ramps.clear();
    this.maybeStop();
    for (const r of all) {
      setVol(r.v, r.to);
      safe(() => r.done?.(), 'ramp done');
    }
  }

  private maybeStop() {
    if (this.ramps.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick() {
    const t = now();
    const finished: Ramp[] = [];
    for (const r of this.ramps.values()) {
      if (r.waitLoaded) {
        let loaded = true;
        try {
          loaded = r.v.p.isLoaded;
        } catch {
          loaded = true;
        }
        if (!loaded && t - r.start < 2500) continue;
        r.waitLoaded = false;
        r.start = t;
      }
      const k = clamp((t - r.start) / r.dur, 0, 1);
      // fade-ins rise quickly (sine), fade-outs / ducks use a smooth S-curve
      const e = r.to > r.from ? Math.sin((k * Math.PI) / 2) : smooth01(k);
      setVol(r.v, r.from + (r.to - r.from) * e);
      if (k >= 1) finished.push(r);
    }
    for (const r of finished) {
      if (this.ramps.get(r.v) === r) this.ramps.delete(r.v);
      safe(() => r.done?.(), 'ramp done');
    }
    this.maybeStop();
  }
}

// ------------------------------------------------------------------ manager
interface MusicVoice {
  track: MusicTrack;
  v: Voice;
}

class AudioManager implements AudioApi {
  private initPromise: Promise<void> | null = null;
  private ready = false;
  private sfxOn = true;
  private musicOn = true;
  private paused = false;
  private ducked = false;

  private pools = new Map<Sfx, Voice[]>();
  private lastTrigger = new Map<Sfx, number>();
  private ramps = new Ramps();

  // music
  private requested: MusicTrack | null = null;
  private cur: MusicVoice | null = null;
  private fading: MusicVoice[] = [];
  private lastMusicKick = 0;

  // engine + wind
  private engine: Voice | null = null;
  private wind: Voice | null = null;
  private engineRunning = false;
  private engRate = 0.8;
  private engPitch = 1;
  private engVol = 0;
  private windVol = 0;
  private lastEngTick = 0;
  private lastPush = 0;
  private windSilentSince = 0;
  private windPlaying = false;
  private engPlaying = false;

  // ---------------------------------------------------------------- init
  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit().catch((e) => {
        warn('init failed', e);
      });
    }
    return this.initPromise;
  }

  private async doInit() {
    await this.applyAudioMode();
    // Make sure every file is local before creating players (in development
    // assets are served by Metro over HTTP; in release builds this resolves
    // the embedded file). Never block startup for more than a few seconds.
    const modules = [...Object.values(SFX_FILES), ...Object.values(MUSIC_FILES), ENGINE_FILE, WIND_FILE];
    const downloads = Promise.all(
      modules.map((m) =>
        Asset.fromModule(m)
          .downloadAsync()
          .catch((e: unknown) => warn('asset download failed', e)),
      ),
    );
    await Promise.race([downloads, new Promise((r) => setTimeout(r, 5000))]);

    for (const key of Object.keys(SFX_FILES) as Sfx[]) {
      const v = makeVoice(SFX_FILES[key]);
      this.pools.set(key, v ? [v] : []);
    }
    this.engine = makeVoice(ENGINE_FILE, true);
    this.wind = makeVoice(WIND_FILE, true);
    if (this.engine) setVol(this.engine, 0);
    if (this.wind) setVol(this.wind, 0);
    this.ready = true;

    // honour calls made before init finished
    if (this.requested && this.musicOn && !this.paused) this.startMusic(this.requested);
    if (this.engineRunning && this.sfxOn && !this.paused) this.startEngineVoice();
  }

  /** Exclusive playback while our music plays; mix with the user's audio when music is off. */
  private async applyAudioMode() {
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: this.musicOn ? 'doNotMix' : 'mixWithOthers',
        shouldPlayInBackground: false,
        allowsRecording: false,
      });
    } catch (e) {
      warn('setAudioModeAsync failed', e);
    }
  }

  // ---------------------------------------------------------------- toggles
  setSfxEnabled(on: boolean): void {
    try {
      if (this.sfxOn === on) return;
      this.sfxOn = on;
      if (!on) {
        this.silenceEngine(80);
      } else if (this.engineRunning && this.ready && !this.paused) {
        this.startEngineVoice();
      }
    } catch (e) {
      warn('setSfxEnabled', e);
    }
  }

  setMusicEnabled(on: boolean): void {
    try {
      if (this.musicOn === on) return;
      this.musicOn = on;
      if (!on) {
        this.fadeOutCurrent(350);
      } else if (this.requested && this.ready && !this.paused) {
        this.startMusic(this.requested);
      }
      if (this.ready) void this.applyAudioMode();
    } catch (e) {
      warn('setMusicEnabled', e);
    }
  }

  // ---------------------------------------------------------------- sfx
  play(sfx: Sfx, opts?: { volume?: number; rate?: number }): void {
    try {
      if (!this.ready || !this.sfxOn) return;
      const cfg = SFX_CONFIG[sfx];
      const pool = this.pools.get(sfx);
      if (!cfg || !pool) return;
      const t = now();
      const last = this.lastTrigger.get(sfx) ?? -1e9;
      if (t - last < cfg.gap) return;
      this.lastTrigger.set(sfx, t);

      const vol = clamp(cfg.vol * (opts?.volume ?? 1), 0, 1);
      const rate = clamp(opts?.rate ?? 1, SFX_RATE_MIN, SFX_RATE_MAX);

      // 1) an idle, armed voice  2) grow the pool  3) steal the oldest
      let voice: Voice | undefined = pool.find((v) => v.armed && v.busyUntil <= t);
      if (!voice && pool.length < cfg.pool) {
        const nv = makeVoice(SFX_FILES[sfx]);
        if (nv) {
          pool.push(nv);
          voice = nv;
        }
      }
      if (!voice && pool.length > 0) {
        voice = pool.find((v) => v.busyUntil <= t) ?? pool.reduce((a, b) => (a.startedAt <= b.startedAt ? a : b));
      }
      if (!voice) return;
      this.trigger(sfx, voice, vol, rate, t);
      this.kickMusicIfStalled(t);
    } catch (e) {
      warn(`play ${sfx}`, e);
    }
  }

  private trigger(sfx: Sfx, v: Voice, vol: number, rate: number, t: number) {
    const gen = ++v.gen;
    if (v.rearmTimer) {
      clearTimeout(v.rearmTimer);
      v.rearmTimer = null;
    }
    setVol(v, vol);
    setRate(v, rate);
    if (v.armed) {
      safe(() => v.p.play(), 'play');
    } else {
      // retrigger a voice that is still sounding (or not yet re-armed)
      safe(() => v.p.pause(), 'pause');
      v.p
        .seekTo(0, 0, 0)
        .then(() => {
          if (v.gen === gen && !v.removed && this.sfxOn) v.p.play();
        })
        .catch((e: unknown) => warn('seek', e));
    }
    v.armed = false;
    v.startedAt = t;
    if (!v.durKnown) {
      try {
        const d = v.p.duration;
        if (d > 0 && Number.isFinite(d)) v.durKnown = d;
      } catch {
        /* ignore */
      }
    }
    const dur = (v.durKnown || SFX_CONFIG[sfx].dur) / rate;
    v.busyUntil = t + dur * 1000;
    v.rearmTimer = setTimeout(() => this.rearm(v, gen), dur * 1000 + 80);
  }

  /** After playback ends: pause + seek to 0 so the next play() starts instantly. */
  private rearm(v: Voice, gen: number) {
    v.rearmTimer = null;
    if (v.gen !== gen || v.removed) return;
    safe(() => v.p.pause(), 'pause');
    v.p
      .seekTo(0, 0, 0)
      .then(() => {
        if (v.gen === gen) v.armed = true;
      })
      .catch((e: unknown) => {
        warn('rearm seek', e);
        if (v.gen === gen) v.armed = true;
      });
  }

  // ---------------------------------------------------------------- music
  playMusic(track: MusicTrack): void {
    try {
      this.requested = track;
      if (!this.ready || !this.musicOn || this.paused) return;
      this.startMusic(track);
    } catch (e) {
      warn('playMusic', e);
    }
  }

  stopMusic(): void {
    try {
      this.requested = null;
      this.fadeOutCurrent(CROSSFADE_MS);
    } catch (e) {
      warn('stopMusic', e);
    }
  }

  setMusicDucked(ducked: boolean): void {
    try {
      if (this.ducked === ducked) return;
      this.ducked = ducked;
      if (this.cur && !this.paused) this.ramps.to(this.cur.v, this.musicTarget(), DUCK_MS);
    } catch (e) {
      warn('setMusicDucked', e);
    }
  }

  private musicTarget() {
    return MUSIC_VOL * (this.ducked ? MUSIC_DUCK : 1);
  }

  private startMusic(track: MusicTrack) {
    if (this.cur?.track === track) {
      // same track: make sure it is audible (e.g. after a duck change) and playing
      if (this.ramps.target(this.cur.v) !== this.musicTarget() && Math.abs(this.cur.v.vol - this.musicTarget()) > 0.01) {
        this.ramps.to(this.cur.v, this.musicTarget(), DUCK_MS);
      }
      return;
    }
    this.fadeOutCurrent(CROSSFADE_MS);
    // revive the same track if it is still fading out instead of restarting it
    const idx = this.fading.findIndex((m) => m.track === track);
    if (idx >= 0) {
      const [m] = this.fading.splice(idx, 1);
      this.cur = m;
      this.ramps.to(m.v, this.musicTarget(), CROSSFADE_MS);
      return;
    }
    const v = makeVoice(MUSIC_FILES[track], true);
    if (!v) return;
    setVol(v, 0);
    this.cur = { track, v };
    safe(() => v.p.play(), 'music play');
    this.lastMusicKick = now();
    this.ramps.to(v, this.musicTarget(), CROSSFADE_MS, undefined, true);
  }

  private fadeOutCurrent(ms: number) {
    const m = this.cur;
    if (!m) return;
    this.cur = null;
    this.fading.push(m);
    this.ramps.to(m.v, 0, ms, () => {
      const i = this.fading.indexOf(m);
      if (i >= 0) {
        this.fading.splice(i, 1);
        releaseVoice(m.v);
      }
    });
  }

  /** Web autoplay policies can reject the first music play(); retry on user-driven sfx. */
  private kickMusicIfStalled(t: number) {
    if (!this.cur || this.paused || !this.musicOn || t - this.lastMusicKick < 1000) return;
    this.lastMusicKick = t;
    try {
      if (!this.cur.v.p.playing) this.cur.v.p.play();
    } catch {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------- engine
  engineStart(): void {
    try {
      if (this.engineRunning) return;
      this.engineRunning = true;
      this.engRate = 0.8;
      this.engVol = 0;
      this.windVol = 0;
      this.lastEngTick = 0;
      if (this.ready && this.sfxOn && !this.paused) this.startEngineVoice();
    } catch (e) {
      warn('engineStart', e);
    }
  }

  private startEngineVoice() {
    const e = this.engine;
    if (!e) return;
    this.ramps.cancel(e);
    setRate(e, this.engRate);
    setVol(e, 0);
    safe(() => e.p.play(), 'engine play');
    this.engPlaying = true;
    // idle fade-in; engineUpdate takes over as soon as it is called
    this.ramps.to(e, Math.max(this.engVol, ENGINE_VOL * 0.45), 220);
  }

  engineUpdate(speed01: number, throttle: boolean, airborne: boolean): void {
    if (!this.engineRunning || !this.ready || !this.sfxOn || this.paused) return;
    try {
      const t = now();
      const dt = this.lastEngTick ? clamp((t - this.lastEngTick) / 1000, 0, 0.1) : 1 / 60;
      this.lastEngTick = t;
      const s = clamp(Number.isFinite(speed01) ? speed01 : 0, 0, 1);

      // targets
      let rate = (0.75 + 0.95 * s + (throttle ? 0.07 : 0) + (airborne && throttle ? 0.08 : 0)) * this.engPitch;
      rate = clamp(rate, 0.5, 2.2);
      const vol = ENGINE_VOL * (0.55 + 0.45 * s) * (throttle ? 1 : 0.72) * (airborne ? 0.6 : 1);
      const wind = airborne ? WIND_VOL * smooth01((s - 0.25) / 0.6) : 0;

      // one-pole smoothing (rises faster than it falls, like a real rev)
      const kr = 1 - Math.exp(-dt / (rate > this.engRate ? 0.09 : 0.16));
      const kv = 1 - Math.exp(-dt / 0.07);
      const kw = 1 - Math.exp(-dt / (wind > this.windVol ? 0.3 : 0.16));
      this.engRate += (rate - this.engRate) * kr;
      this.engVol += (vol - this.engVol) * kv;
      this.windVol += (wind - this.windVol) * kw;

      if (t - this.lastPush < ENGINE_PUSH_MS) return;
      this.lastPush = t;

      const e = this.engine;
      if (e) {
        if (this.ramps.has(e)) {
          // let the start fade finish unless the target is already above it
          if (this.engVol > e.vol) this.ramps.cancel(e);
        }
        if (!this.ramps.has(e) && Math.abs(e.vol - this.engVol) > 0.008) setVol(e, this.engVol);
        if (Math.abs(e.rate - this.engRate) > 0.008) setRate(e, this.engRate);
      }

      const w = this.wind;
      if (w) {
        if (this.windVol > 0.01) {
          this.windSilentSince = 0;
          if (!this.windPlaying) {
            setVol(w, 0);
            safe(() => w.p.play(), 'wind play');
            this.windPlaying = true;
          }
          if (Math.abs(w.vol - this.windVol) > 0.008) setVol(w, this.windVol);
          const wr = 0.9 + 0.3 * s;
          if (Math.abs(w.rate - wr) > 0.02) setRate(w, wr);
        } else if (this.windPlaying) {
          setVol(w, 0);
          if (!this.windSilentSince) this.windSilentSince = t;
          else if (t - this.windSilentSince > 400) {
            safe(() => w.p.pause(), 'wind pause');
            this.windPlaying = false;
          }
        }
      }
    } catch (err) {
      warn('engineUpdate', err);
    }
  }

  setEnginePitch(pitch: number): void {
    this.engPitch = clamp(Number.isFinite(pitch) ? pitch : 1, 0.6, 1.4);
  }

  engineStop(): void {
    try {
      if (!this.engineRunning) return;
      this.engineRunning = false;
      this.silenceEngine(180);
    } catch (e) {
      warn('engineStop', e);
    }
  }

  private silenceEngine(ms: number) {
    const e = this.engine;
    const w = this.wind;
    if (e && this.engPlaying) {
      this.ramps.to(e, 0, ms, () => {
        if (!this.engineRunning || !this.sfxOn || this.paused) {
          safe(() => e.p.pause(), 'engine pause');
          this.engPlaying = false;
        }
      });
    }
    if (w && this.windPlaying) {
      this.ramps.to(w, 0, ms, () => {
        if (!this.engineRunning || !this.sfxOn || this.paused) {
          safe(() => w.p.pause(), 'wind pause');
          this.windPlaying = false;
        }
      });
    }
    this.windVol = 0;
  }

  // ---------------------------------------------------------------- lifecycle
  pauseAll(): void {
    try {
      if (this.paused) return;
      this.paused = true;
      // settle every fade (fading-out music gets released by its completion)
      this.ramps.finishAll();
      if (this.cur) safe(() => this.cur!.v.p.pause(), 'music pause');
      if (this.engine && this.engPlaying) safe(() => this.engine!.p.pause(), 'engine pause');
      if (this.wind && this.windPlaying) safe(() => this.wind!.p.pause(), 'wind pause');
      this.engPlaying = false;
      this.windPlaying = false;
    } catch (e) {
      warn('pauseAll', e);
    }
  }

  resumeAll(): void {
    try {
      if (!this.paused) return;
      this.paused = false;
      if (!this.ready) return;
      if (this.musicOn) {
        if (this.cur) {
          const v = this.cur.v;
          setVol(v, 0);
          safe(() => v.p.play(), 'music resume');
          this.lastMusicKick = now();
          this.ramps.to(v, this.musicTarget(), 400);
        } else if (this.requested) {
          this.startMusic(this.requested);
        }
      }
      if (this.engineRunning && this.sfxOn) {
        this.lastEngTick = 0;
        this.startEngineVoice();
      }
    } catch (e) {
      warn('resumeAll', e);
    }
  }
}

export const audio: AudioApi = new AudioManager();
export default audio;
