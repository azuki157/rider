// Autopilot. Used by automated level validation tests and by the menu's attract-mode demo.
// It only uses the same single input a player has: hold / release.

import { TAU, wrapAngle } from './math';
import { TUNING as T } from './tuning';
import type { Hit, Piece } from './track';
import { airAlignStep, type World } from './world';
import { flightStep } from './flight';

export interface BotOptions {
  /** extra full flips the bot attempts when air time allows (0 = only align) */
  greed: number;
  /** stay at cruise speed near mines */
  careful: boolean;
  /** target ground speed policy: 'max' always holds, 'cruise' never holds on ground */
  ground: 'max' | 'cruise' | 'smart';
}

const DEFAULTS: BotOptions = { greed: 1, careful: true, ground: 'smart' };

export class Bot {
  opts: BotOptions;
  private hit: Hit = { piece: null as unknown as Piece, seg: 0, t: 0, x: 0, y: 0 };
  private plan: { T: number; a: number; rel: number } | null = null;
  private planAge = 0;
  private angleAtPlan = 0;
  private fs = { vy: 0, dy: 0 };

  constructor(opts: Partial<BotOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  /** Decide whether to hold this step. */
  decide(w: World, dt: number): boolean {
    const b = w.bike;
    if (b.mode === 'ground' || b.mode === 'finished') {
      this.plan = null;
      if (this.opts.ground === 'max') return true;
      if (this.opts.ground === 'cruise') return false;
      if (this.opts.careful) {
        for (const m of w.ents.mines) {
          const dx = m.x - b.x;
          if (dx > -40 && dx < 650 && m.y < b.y - 60) return b.speed < T.cruiseSpeed;
        }
      }
      return true;
    }
    if (b.mode !== 'air') return false;

    this.planAge += dt;
    // replan every step while spinning fast: the release moment is short
    if (!this.plan || this.planAge > (Math.abs(b.omega) > 2 ? 0 : 0.06)) {
      this.plan = this.predict(w);
      this.planAge = 0;
      this.angleAtPlan = b.angle;
    } else {
      this.plan.T -= dt;
    }
    const plan = this.plan;
    if (!plan) return false; // nothing below: keep still
    // rotation still to come if released now (omega decays exponentially)
    // predicted angle at touchdown if released right now (spin decay + nose alignment)
    const settle = this.planAge === 0 ? plan.rel : plan.rel + (b.angle - this.angleAtPlan);
    const err = wrapAngle(settle - plan.a); // > 0: nose too low, holding (CCW) reduces it
    let need = err; // CCW distance to alignment in [0, TAU)
    if (need < 0) need += TAU;
    const spinUp = Math.max(0, (T.spinMax + b.omega) / T.spinAccel) * 0.5 + Math.max(0, b.spinDelay); // time lost ramping up
    const rotTime = (ang: number) => ang / T.spinMax + spinUp + 0.06;
    const margin = 0.08;
    const holding = b.holding;
    // extra flips when there is plenty of air time
    if (this.opts.greed > 0) {
      const flipsDone = Math.abs(b.airRot) / TAU;
      if (flipsDone < this.opts.greed && plan.T > rotTime(need + TAU) + margin) return true;
    }
    if (need < 0.1 || need > TAU - 0.12) return false; // aligned
    if (plan.T > rotTime(need) + margin && (holding || need < TAU - 1.2 || Math.abs(err) > T.landTolerance * 0.7)) {
      // committed rotation that finishes in time
      if (need < TAU - 1.2 || plan.T > rotTime(need) + 0.2) return true;
    }
    if (Math.abs(err) < T.landTolerance * 0.75) return false; // safe enough without rotating
    return err > 0; // best effort: reduce the error
  }

  /** Simulate the ballistic flight to find when/where we land and the surface angle there. */
  private predict(w: World): { T: number; a: number; rel: number } | null {
    const b = w.bike;
    let x = b.x, y = b.y + T.comHeight;
    const vx = b.vx;
    const fs = this.fs;
    fs.vy = b.vy;
    let ang = b.angle, om = b.omega;
    const dt = 1 / 60;
    for (let t = 0; t < 3.5; t += dt) {
      const nx = x + vx * dt;
      flightStep(fs, dt);
      const ny = y + fs.dy;
      const vy = fs.vy;
      // angle if released now
      om *= Math.exp(-T.spinDamp * dt);
      ang += om * dt + airAlignStep(ang, om, vx, vy, dt);
      const h = w.track.sweep(x, y, nx, ny, b.ignorePiece, this.hit, b.ignoreS0, b.ignoreS1);
      if (h) {
        const p = h.piece;
        const i = h.seg;
        const a = Math.atan2(p.ys[i + 1] - p.ys[i], p.xs[i + 1] - p.xs[i]);
        return { T: t, a, rel: ang };
      }
      x = nx;
      y = ny;
    }
    return null;
  }
}

export interface SimResult {
  outcome: 'crash' | 'finish' | 'timeout';
  reason: string | null;
  x: number;
  time: number;
  score: number;
  gems: number;
  flips: number;
  perfects: number;
  loops: number;
}

/** Run a world with a bot until crash/finish/timeout. */
export function simulate(w: World, bot: Bot, maxTime = 120, onStep?: (w: World) => void): SimResult {
  const dt = T.dt;
  let t = 0;
  while (t < maxTime) {
    w.setHolding(bot.decide(w, dt));
    w.step(dt);
    w.events.length = 0;
    if (onStep) onStep(w);
    if (w.source.endless) w.prune(2500);
    t += dt;
    if (w.over === 'crash' || (w.over === 'finish' && w.overTimer > 0.5)) break;
  }
  return {
    outcome: w.over === 'crash' ? 'crash' : w.over === 'finish' ? 'finish' : 'timeout',
    reason: w.crashReason,
    x: w.bike.x,
    time: t,
    score: w.stats.score,
    gems: w.stats.gems,
    flips: w.stats.flips,
    perfects: w.stats.perfects,
    loops: w.stats.loops,
  };
}
