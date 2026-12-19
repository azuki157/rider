// A single run: owns the World, camera, FX, HUD state, and turns gameplay events into feedback.

import { World, type GameEvent, type RunStats } from '../engine/world';
import { EndlessSource, StaticSource } from '../engine/sources';
import { TUNING as T } from '../engine/tuning';
import { approach } from '../engine/math';
import { Bot } from '../engine/bot';
import { Camera } from './camera';
import { Fx, PK } from './fx';
import type { BikeId, TrailId } from '../data/bikes';
import type { WorldId } from '../render/themes';
import type { LevelDef } from '../data/levels';

export type GameMode = 'endless' | 'level' | 'demo';

export interface SessionConfig {
  mode: GameMode;
  world: WorldId;
  bike: BikeId;
  trail: TrailId;
  seed: number;
  level?: LevelDef;
  /** show the "hold to flip" hint on the first jump */
  tutorial: boolean;
  /** QA only: let the autopilot ride a real run */
  autopilot?: boolean;
}

export interface RunResult extends RunStats {
  mode: GameMode;
  world: WorldId;
  finished: boolean;
  levelId?: string;
  gemsTotalInLevel?: number;
  /** 0..1 share of the level covered (1 when finished) */
  progress: number;
}

export interface FeedbackSink {
  onEvent(e: GameEvent, s: GameSession): void;
  engine(speed01: number, throttle: boolean, airborne: boolean): void;
}

const TRAIL_LEN = 26;
/** world units between trail samples (total trail ≈ 26 × 9 = 230 units) */
const TRAIL_STEP = 9;

export class GameSession {
  readonly cfg: SessionConfig;
  world: World;
  camera = new Camera();
  fx = new Fx();
  bot: Bot | null = null;
  holding = false;
  paused = false;
  /** gameplay time scale (slow motion) */
  timeScale = 1;
  /** brief freeze on big impacts (seconds) */
  hitStop = 0;
  /** predicted touchdown point while airborne (landing marker) */
  land = { x: 0, y: 0, a: 0, t: 0 };
  landOk = false;
  landShow = 0;
  private landAge = 1;
  /** rider pose (degrees / units), eased toward the riding state */
  lean = 0;
  crouch = 0;
  /** eased throttle for motor glow / exhaust / thruster visuals */
  throttleFx = 0;
  private slowT = 0;
  private acc = 0;
  time = 0;
  /** HUD animation state */
  scorePop = 0;
  gemPop = 0;
  shownScore = 0;
  hint: string | null = null;
  hintT = 0;
  private tutorialDone = false;
  /** live flip counter shown next to the bike while airborne */
  airFlips = 0;
  /** trail ring buffer (world coords) */
  trailX = new Float32Array(TRAIL_LEN);
  trailY = new Float32Array(TRAIL_LEN);
  trailN = 0;
  trailHead = 0;
  /** extra bike glow after boosts/perfects */
  bikeGlow = 0;
  boostFx = 0;
  ended = false;
  result: RunResult | null = null;
  totalGems = 0;
  private lastGemT = -10;
  private gemChain = 0;
  sink: FeedbackSink | null = null;
  onEnd: ((r: RunResult) => void) | null = null;

  constructor(cfg: SessionConfig) {
    this.cfg = cfg;
    let source;
    if (cfg.mode === 'level' && cfg.level) {
      const lvl = cfg.level;
      source = new StaticSource((b) => lvl.build(b));
    } else {
      source = new EndlessSource(cfg.seed);
    }
    this.world = new World(source);
    this.totalGems = this.world.ents.gems.length;
    if (cfg.mode === 'demo' || cfg.autopilot) this.bot = new Bot({ greed: 1, ground: 'smart' });
    this.tutorialDone = !cfg.tutorial;
    if (cfg.mode !== 'demo') this.showHint('HOLD TO ACCELERATE', 3.2);
  }

  setViewport(w: number, h: number): void {
    this.camera.setViewport(w, h);
    this.camera.snap(this.world);
  }

  setHolding(h: boolean): void {
    this.holding = h;
  }

  showHint(text: string, dur: number): void {
    this.hint = text;
    this.hintT = dur;
  }

  /** Advance by a real-time frame delta (seconds). */
  update(frameDt: number): void {
    if (this.paused) return;
    const dt = Math.min(frameDt, 1 / 20);
    this.time += dt;

    // slow motion recovers smoothly
    if (this.slowT > 0) this.slowT -= dt;
    else this.timeScale = approach(this.timeScale, 1, 3, dt);

    const w = this.world;
    if (this.hitStop > 0) {
      // freeze the simulation for a few frames; the camera and particles keep living
      this.hitStop -= dt;
      this.camera.update(w, dt, this.landOk ? this.land : null);
      this.fx.update(dt * 0.25, w.track);
      return;
    }
    this.acc += dt * this.timeScale;
    let steps = 0;
    while (this.acc >= T.dt && steps < 8) {
      const hold = this.bot ? this.bot.decide(w, T.dt) : this.holding;
      w.setHolding(hold);
      w.step(T.dt);
      this.acc -= T.dt;
      steps++;
      if (w.events.length) {
        for (const e of w.events) this.handle(e);
        w.events.length = 0;
      }
    }
    if (steps >= 8) this.acc = 0;
    if (w.source.endless) {
      const removed = w.prune(2600);
      for (const p of removed) disposeCache(p.cache);
    }

    this.camera.update(w, dt, this.landOk ? this.land : null);
    this.fx.update(dt * Math.max(this.timeScale, 0.35), w.track);
    this.updateTrail();
    this.emitContinuous(dt);

    // landing marker: refreshed a few times per second while airborne
    {
      const b = w.bike;
      // predict from just after take-off so the camera can start pulling back early; the marker
      // itself only appears on real jumps
      const flying = b.mode === 'air' && b.airTime > 0.05;
      this.landAge += dt;
      if (flying && this.landAge > 0.06) {
        this.landAge = 0;
        this.landOk = w.predictLanding(this.land);
      }
      if (!flying) this.landOk = false;
      this.landShow = approach(this.landShow, this.landOk && b.airTime > 0.18 && this.land.t > 0.12 && this.cfg.mode !== 'demo' ? 1 : 0, 10, dt);
    }

    // rider body language: lean over the bars on throttle, tuck while spinning, sit up to land
    {
      const b = w.bike;
      const spinning = b.mode === 'air' && b.holding && b.spinDelay <= 0;
      const target = b.mode === 'ground' ? (b.holding ? 9 : 3) : spinning ? 18 : b.mode === 'air' ? -6 : 0;
      this.lean = approach(this.lean, target, 9, dt);
      this.crouch = approach(this.crouch, spinning ? 3 : 0, 9, dt);
      const revving = (b.holding || b.mode === 'finished') && b.mode !== 'crashed';
      this.throttleFx = approach(this.throttleFx, revving ? 1 : 0, revving ? 10 : 5, dt);
    }

    // HUD easing
    this.scorePop = approach(this.scorePop, 0, 7, dt);
    this.gemPop = approach(this.gemPop, 0, 7, dt);
    this.bikeGlow = approach(this.bikeGlow, 0, 2.5, dt);
    this.boostFx = approach(this.boostFx, w.bike.boost > 40 ? 1 : 0, 4, dt);
    if (this.hintT > 0) this.hintT -= dt;
    if (w.stats.score !== this.shownScore) {
      this.shownScore = w.stats.score;
      this.scorePop = 1;
    }
    if (w.bike.mode !== 'air') this.airFlips = 0;

    if (this.sink && !this.ended) {
      const b = w.bike;
      this.sink.engine(Math.min(1, b.speed / T.boostSpeed), this.holding, b.mode === 'air');
    }

    // end of run
    if (!this.ended) {
      if (w.over === 'crash' && w.overTimer > T.crashDelay) this.finish(false);
      else if (w.over === 'finish' && w.overTimer > T.finishDelay) this.finish(true);
      if (this.cfg.mode === 'demo' && w.over === 'crash' && w.overTimer > 1) this.finish(false);
    }
  }

  private finish(won: boolean) {
    this.ended = true;
    const w = this.world;
    this.result = {
      ...w.stats,
      mode: this.cfg.mode,
      world: this.cfg.world,
      finished: won,
      levelId: this.cfg.level?.id,
      gemsTotalInLevel: this.totalGems,
      progress: this.progress(),
    };
    this.onEnd?.(this.result);
  }

  /** share of a level's length covered so far (0 for endless) */
  progress(): number {
    const fin = this.world.ents.finish;
    if (!fin) return 0;
    if (this.world.over === 'finish') return 1;
    const p = (this.world.bike.x - this.world.startX) / Math.max(1, fin.x - this.world.startX);
    return Math.max(0, Math.min(1, p));
  }

  private updateTrail() {
    const b = this.world.bike;
    if (b.mode === 'crashed') {
      if (this.trailN > 0) this.trailN = Math.max(0, this.trailN - 2);
      return;
    }
    // rear wheel hub position, sampled by distance so the length is frame-rate independent
    const c = Math.cos(b.angle), s = Math.sin(b.angle);
    const lx = -26, ly = 4;
    const x = b.x + lx * c - ly * s;
    const y = b.y + lx * s + ly * c;
    if (this.trailN > 0) {
      const dx = x - this.trailX[this.trailHead];
      const dy = y - this.trailY[this.trailHead];
      if (dx * dx + dy * dy < TRAIL_STEP * TRAIL_STEP) {
        // keep the newest point glued to the bike
        this.trailX[this.trailHead] = x;
        this.trailY[this.trailHead] = y;
        return;
      }
    }
    this.trailHead = (this.trailHead + 1) % TRAIL_LEN;
    this.trailX[this.trailHead] = x;
    this.trailY[this.trailHead] = y;
    if (this.trailN < TRAIL_LEN) this.trailN++;
  }

  private dustT = 0;
  private emitContinuous(dt: number) {
    const b = this.world.bike;
    const fx = this.fx;
    if (b.mode === 'ground' && b.speed > 300) {
      this.dustT += dt * (b.speed / 700) * (this.holding ? 1.6 : 0.8);
      const c = Math.cos(b.angle), s = Math.sin(b.angle);
      while (this.dustT > 0.03) {
        this.dustT -= 0.03;
        const wx = b.x - 23 * c - 19 * s, wy = b.y - 23 * s + 19 * c;
        fx.spawn(PK.Spark, wx, wy, -c * 160 - Math.random() * 120, -s * 160 - 80 - Math.random() * 140, 0.32, 2.2, 0, 4, 700);
      }
    }
    if (b.boost > 60 && b.mode !== 'crashed') {
      if (Math.random() < dt * 40) {
        fx.spawn(PK.Spark, b.x - 30, b.y + (Math.random() - 0.5) * 24, -b.vx * 0.5, -b.vy * 0.5, 0.35, 3, 1, 3, 0);
      }
    }
  }

  // ---------------------------------------------------------------- events

  private handle(e: GameEvent) {
    const fx = this.fx;
    const b = this.world.bike;
    switch (e.type) {
      case 'takeoff':
        fx.burst(e.x, e.y + 16, 8, 220, 0, { dir: Math.PI, spread: 1.4, life: 0.35, size: 2.4 });
        if (!this.tutorialDone && this.cfg.mode !== 'demo') {
          this.showHint('HOLD IN THE AIR TO FLIP', 2.4);
        }
        break;
      case 'flip':
        this.airFlips = e.count;
        fx.ring(e.x, e.y, 70 + e.count * 12, 1, 0.4);
        fx.burst(e.x, e.y, 14, 380, 1, { life: 0.45, size: 2.6, kind: PK.Dot, grav: 0 });
        this.bikeGlow = 1;
        if (!this.tutorialDone) {
          this.tutorialDone = true;
          this.showHint('RELEASE TO LAND ON YOUR WHEELS', 2);
        }
        break;
      case 'land': {
        const dir = e.angle;
        const n = e.hard ? 22 : 12;
        fx.burst(e.x, e.y + 18, n, 380, 0, { dir: dir + Math.PI, spread: 0.7, life: 0.45, size: 2.6 });
        fx.burst(e.x, e.y + 18, n, 480, 0, { dir, spread: 0.6, life: 0.45, size: 2.6 });
        if (e.hard) this.camera.addTrauma(0.32);
        if (e.perfect) {
          this.camera.kick(e.flips > 0 ? 0.05 + 0.015 * e.flips : 0.025);
          if (e.flips >= 2) this.hitStop = 0.05;
          fx.ring(e.x, e.y + 10, 110, 3, 0.5);
          fx.burst(e.x, e.y, 18, 420, 3, { life: 0.6, size: 2.2, kind: PK.Dot, grav: -100 });
          this.bikeGlow = 1;
        }
        if (e.flips > 0) {
          const label = e.flips === 1 ? 'FLIP' : e.flips === 2 ? 'DOUBLE FLIP' : e.flips === 3 ? 'TRIPLE FLIP' : `${e.flips}× FLIP`;
          fx.popup(`+${e.points}`, e.perfect ? `PERFECT ${label}` : label, e.x, e.y - 70, e.perfect ? 3 : 1, true);
          this.camera.addTrauma(0.12 + 0.06 * e.flips);
          if (e.flips >= 2) fx.burst(e.x, e.y - 20, 26, 520, 1, { life: 0.8, size: 3, kind: PK.Dot, grav: 300 });
        } else if (e.perfect) {
          fx.popup('PERFECT', '', e.x, e.y - 60, 3);
        }
        break;
      }
      case 'gem': {
        const chain = this.time - this.lastGemT < 0.5 ? this.gemChain + 1 : 0;
        this.gemChain = Math.min(chain, 8);
        this.lastGemT = this.time;
        fx.burst(e.x, e.y, 10, 300, 4, { life: 0.4, size: 2.4, kind: PK.Dot, grav: 0 });
        fx.ring(e.x, e.y, 46, 4, 0.3);
        this.gemPop = 1;
        break;
      }
      case 'boost':
        fx.burst(e.x, e.y + 10, 20, 700, 1, { dir: e.angle + Math.PI, spread: 0.35, life: 0.4, size: 3 });
        this.camera.addTrauma(0.18);
        this.bikeGlow = 1;
        break;
      case 'gate':
        // checkpoint: a quick ring and a small "+1"
        fx.ring(e.x, e.y - 10, 64, 1, 0.35);
        fx.popup('+1', '', e.x + 30, e.y - 60, 1, false);
        break;
      case 'loop':
        fx.popup(`+${e.points}`, 'LOOP', e.x, e.y - 70, 1, true);
        fx.burst(e.x, e.y, 22, 460, 1, { life: 0.6, size: 2.6, kind: PK.Dot, grav: 0 });
        break;
      case 'crash':
        fx.explode(e.x, e.y, e.vx, e.vy, e.angle);
        this.camera.addTrauma(0.85);
        this.timeScale = 0.28;
        this.slowT = 0.55;
        this.trailN = Math.min(this.trailN, 10);
        break;
      case 'overdrive':
        fx.popup('OVERDRIVE', 'SCORE ×2', e.x + 40, e.y - 110, 1, true);
        fx.ring(e.x, e.y, 180, 1, 0.6);
        fx.ring(e.x, e.y, 120, 2, 0.45);
        fx.burst(e.x, e.y, 40, 640, 1, { life: 0.7, size: 3, kind: PK.Dot, grav: 0 });
        fx.flash = Math.max(fx.flash, 0.35);
        this.camera.addTrauma(0.35);
        this.camera.kick(0.08);
        this.bikeGlow = 1;
        this.hitStop = 0.07;
        break;
      case 'overdriveEnd':
        fx.burst(e.x, e.y, 14, 260, 1, { life: 0.4, size: 2, kind: PK.Dot, grav: 0 });
        break;
      case 'closeCall':
        fx.popup(`+${e.points}`, 'CLOSE CALL', e.x, e.y - 60, 5, false);
        fx.ring(e.x, e.y, 70, 5, 0.3);
        break;
      case 'finish':
        fx.popup('FINISH!', '', e.x + 80, e.y - 120, 3, true);
        for (let i = 0; i < 4; i++) fx.burst(e.x + 120 + i * 60, e.y - 200 - i * 40, 30, 520, i % 2 ? 1 : 4, { life: 1, size: 3, kind: PK.Dot, grav: 300 });
        break;
    }
    if (this.sink) this.sink.onEvent(e, this);
    void b;
  }
}

/** Free renderer caches attached to pruned pieces. */
export function disposeCache(cache: unknown): void {
  if (!cache || typeof cache !== 'object') return;
  for (const v of Object.values(cache as Record<string, unknown>)) {
    const d = (v as { dispose?: () => void } | null)?.dispose;
    if (typeof d === 'function') {
      try {
        d.call(v);
      } catch {
        // already disposed
      }
    }
  }
}
