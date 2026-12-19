// The game simulation. Pure TypeScript, no rendering, deterministic for a given input stream.
//
// The bike has two physical regimes:
//  * GROUND – it is attached to a track piece and moves along it by arc length `s` with speed `v`.
//    Slopes accelerate/decelerate it, and it detaches when the surface can no longer provide a
//    positive normal force (crests at speed, top of a loop when too slow) or when the piece ends.
//  * AIR – free ballistic flight. Holding spins the bike backwards; releasing damps the spin.
//    Probe points (wheels, head) are swept against one-sided track surfaces to detect contact;
//    the angle between the bike and the surface decides between a landing and a crash.

import { TAU, approach, clamp, lerp, wrapAngle } from './math';
import { TUNING as T } from './tuning';
import { Track, newSample, projectOnSegment, samplePiece, type Hit, type Piece } from './track';
import { emptyEntities, updateMine, type EntitySet } from './entities';

export type BikeMode = 'ground' | 'air' | 'crashed' | 'finished';
export type CrashReason = 'landing' | 'head' | 'mine' | 'fall';

export interface Bike {
  mode: BikeMode;
  /** centre of mass */
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  piece: Piece | null;
  s: number;
  v: number;
  seg: number;
  holding: boolean;
  grounded: boolean; // ground or finished+on ground
  airTime: number;
  airRot: number;
  liveFlips: number;
  takeoffAngle: number;
  /** remaining overspeed allowance from boost pads (units/s above maxSpeed) */
  boost: number;
  wheelSpin: number;
  /** visual angle offset that eases out after a landing */
  landBlend: number;
  suspX: number;
  suspV: number;
  speed: number;
  /** piece region ignored for landing during this flight (the edge we just rolled off) */
  ignorePiece: Piece | null;
  ignoreS0: number;
  ignoreS1: number;
  /** remaining delay before a hold carried over from the ground starts the spin */
  spinDelay: number;
  /** rotation the rider applied during this flight (rad) */
  spinRot: number;
  /** the rider really spun (not just a tap): full nose alignment is replaced by a landing assist */
  spun: boolean;
}

export type GameEvent =
  | { type: 'takeoff'; x: number; y: number; speed: number }
  | { type: 'flip'; count: number; x: number; y: number }
  | {
      type: 'land';
      x: number;
      y: number;
      flips: number;
      perfect: boolean;
      points: number;
      hard: boolean;
      impact: number;
      angle: number;
    }
  | { type: 'gem'; x: number; y: number }
  | { type: 'boost'; x: number; y: number; angle: number }
  | { type: 'gate'; x: number; y: number }
  | { type: 'loop'; x: number; y: number; points: number }
  | { type: 'crash'; x: number; y: number; vx: number; vy: number; angle: number; omega: number; reason: CrashReason }
  | { type: 'finish'; x: number; y: number }
  | { type: 'overdrive'; x: number; y: number }
  | { type: 'overdriveEnd'; x: number; y: number }
  | { type: 'closeCall'; x: number; y: number; points: number };

export interface RunStats {
  score: number;
  gems: number;
  flips: number;
  bestJumpFlips: number;
  perfects: number;
  landings: number;
  loops: number;
  maxAirTime: number;
  distance: number;
  time: number;
  overdrives: number;
  closeCalls: number;
}

export interface TrackSource {
  readonly endless: boolean;
  /** Make sure the track exists at least up to world x `x`. */
  ensure(world: World, x: number): void;
}

const LOCAL_PROBES = [
  // [x, y, isWheel]
  [-T.wheelBase / 2, T.comHeight, 1],
  [T.wheelBase / 2, T.comHeight, 1],
  [-3, -31, 0],
  [33, -6, 0],
] as const;

export function triangular(n: number): number {
  return (n * (n + 1)) / 2;
}

/**
 * Passive nose alignment while not spinning. On a jump without input the nose follows the flight
 * path; once the rider has spun it only helps near alignment (landing assist), so a released
 * partial flip is never undone.
 */
export function airAlignStep(angle: number, omega: number, vx: number, vy: number, spun: boolean, dt: number): number {
  const off = wrapAngle(Math.atan2(vy, vx) - angle);
  let w = clamp(1 - Math.abs(omega) / 3.5, 0, 1) * (1 - Math.exp(-T.airAlign * dt));
  if (spun) w *= 0.6 * clamp(1 - Math.abs(off) / T.assistRange, 0, 1);
  return off * w;
}

export class World {
  track = new Track();
  ents: EntitySet = emptyEntities();
  loops: { piece: Piece; s0: number; s1: number; done: boolean }[] = [];
  bike: Bike;
  time = 0;
  stats: RunStats = {
    score: 0, gems: 0, flips: 0, bestJumpFlips: 0, perfects: 0, landings: 0, loops: 0,
    maxAirTime: 0, distance: 0, time: 0, overdrives: 0, closeCalls: 0,
  };
  /** OVERDRIVE charge 0..1; when full, scoring doubles for a few seconds */
  charge = 0;
  /** seconds of OVERDRIVE left */
  overdrive = 0;
  events: GameEvent[] = [];
  /** set once the run is over (crash or finish) */
  over: 'crash' | 'finish' | null = null;
  overTimer = 0;
  crashReason: CrashReason | null = null;
  readonly source: TrackSource;
  startX = 0;
  private sample = newSample();
  private hit: Hit = { piece: null as unknown as Piece, seg: 0, t: 0, x: 0, y: 0 };
  private lastLowest = 0;
  /** world x the generator should keep ahead of the bike */
  lookAhead = 2600;

  constructor(source: TrackSource) {
    this.source = source;
    source.ensure(this, this.lookAhead);
    const first = this.track.pieces[0];
    if (!first) throw new Error('track source produced no pieces');
    this.bike = {
      mode: 'ground', x: 0, y: 0, vx: 0, vy: 0, angle: 0, omega: 0,
      piece: first, s: 70, v: 0, seg: 0, holding: false, grounded: true,
      airTime: 0, airRot: 0, liveFlips: 0, takeoffAngle: 0, boost: 0, wheelSpin: 0,
      landBlend: 0, suspX: 0, suspV: 0, speed: 0,
      ignorePiece: null, ignoreS0: 0, ignoreS1: 0, spinDelay: 0, spinRot: 0, spun: false,
    };
    this.placeOnPiece();
    this.startX = this.bike.x;
    this.lastLowest = first.maxY;
  }

  /** Merge pieces/entities produced by a builder. */
  addContent(pieces: Piece[], ents: EntitySet, loops: { piece: Piece; s0: number; s1: number }[] = []): void {
    for (const p of pieces) this.track.add(p);
    this.ents.gems.push(...ents.gems);
    this.ents.boosts.push(...ents.boosts);
    this.ents.mines.push(...ents.mines);
    this.ents.gates.push(...ents.gates);
    if (ents.finish) this.ents.finish = ents.finish;
    for (const l of loops) this.loops.push({ ...l, done: false });
  }

  setHolding(h: boolean): void {
    // releasing cancels the take-off grace: a fresh press in the air spins immediately
    if (!h) this.bike.spinDelay = 0;
    this.bike.holding = h;
  }

  private emit(e: GameEvent) {
    this.events.push(e);
  }

  /** Position the bike from (piece, s) while grounded. */
  private placeOnPiece() {
    const b = this.bike;
    const p = b.piece!;
    const sm = samplePiece(p, b.s, this.sample, b.seg);
    b.seg = sm.i;
    const nx = Math.sin(sm.a), ny = -Math.cos(sm.a);
    b.x = sm.x + nx * T.comHeight;
    b.y = sm.y + ny * T.comHeight;
    b.angle = sm.a;
    b.vx = Math.cos(sm.a) * b.v;
    b.vy = Math.sin(sm.a) * b.v;
  }

  step(dt: number = T.dt): void {
    this.time += dt;
    const b = this.bike;
    if (!this.over) this.stats.time += dt;

    for (const m of this.ents.mines) updateMine(m, this.time);
    for (const g of this.ents.gems) if (g.taken) g.takenT += dt;

    // suspension spring (visual)
    b.suspV += (-260 * b.suspX - 22 * b.suspV) * dt;
    b.suspX += b.suspV * dt;
    b.landBlend = approach(b.landBlend, 0, 14, dt);

    if (b.mode === 'crashed') {
      this.overTimer += dt;
      return;
    }

    if (this.overdrive > 0) {
      this.overdrive -= dt;
      if (this.overdrive <= 0 || this.over) {
        this.overdrive = 0;
        this.emit({ type: 'overdriveEnd', x: b.x, y: b.y });
      }
    }

    const prevX = b.x;
    if (b.mode === 'ground' || (b.mode === 'finished' && b.grounded)) this.stepGround(dt);
    else this.stepAir(dt);

    b.speed = Math.hypot(b.vx, b.vy);
    if (!this.over) this.stats.distance += Math.max(0, b.x - prevX);
    if (this.over === 'finish') this.overTimer += dt;

    // the step above may have crashed the bike (TS cannot see that mutation)
    if ((b.mode as BikeMode) !== 'crashed') {
      this.collectAndCollide();
      this.checkFall();
    }
    this.source.ensure(this, b.x + this.lookAhead);
  }

  // ------------------------------------------------------------------ ground

  private stepGround(dt: number) {
    const b = this.bike;
    const p = b.piece!;
    const sm = samplePiece(p, b.s, this.sample, b.seg);
    const sinA = Math.sin(sm.a);
    const cosA = Math.cos(sm.a);
    const finished = b.mode === 'finished';
    const throttle = b.holding || finished;

    let acc = T.gravity * T.slopeFactor * sinA;
    const top = T.maxSpeed + b.boost;
    if (throttle && !finished) {
      if (b.v < top) acc += T.throttleAccel;
    } else if (b.v < T.cruiseSpeed) {
      acc += T.cruiseAccel;
    } else {
      acc -= T.coastDrag;
    }
    b.v += acc * dt;
    if (b.v > top) b.v = approach(b.v, top, T.overspeedDrag * 4, dt);
    if (finished) b.v = approach(b.v, T.cruiseSpeed * 0.8, 1.2, dt);
    if (p.minSpeed > 0 && b.v < p.minSpeed) b.v = p.minSpeed;
    b.boost = approach(b.boost, 0, T.boostDecay, dt);

    // boost pads
    for (const bp of this.ents.boosts) {
      if (bp.piece === p && b.s >= bp.s0 && b.s <= bp.s1) {
        if (b.boost < T.boostSpeed - T.maxSpeed - 40) {
          this.emit({ type: 'boost', x: b.x, y: b.y, angle: sm.a });
        }
        b.boost = T.boostSpeed - T.maxSpeed;
        b.v = Math.max(b.v, T.boostSpeed);
      }
    }

    // normal force check: N = v²k + g·cos(a) + grip; detach when negative
    const N = b.v * b.v * sm.k + T.gravity * cosA + T.stickAccel + p.grip;
    b.s += b.v * dt;
    b.wheelSpin += (b.v * dt) / T.wheelRadius;

    // loops completed
    for (const l of this.loops) {
      if (!l.done && l.piece === p && b.s >= l.s1) {
        l.done = true;
        if (b.s - b.v * dt <= l.s1 && b.s - b.v * dt >= l.s0 - 5) {
          const pts = 2;
          this.stats.loops++;
          const got = this.addScore(pts);
          this.emit({ type: 'loop', x: b.x, y: b.y, points: got || pts });
          this.addCharge(T.chargeLoop);
        }
      }
    }

    // seamless joints (loops, air arcs)
    if (b.s >= p.length && p.next) {
      b.s -= p.length;
      b.piece = p.next;
      b.seg = 0;
      this.placeOnPiece();
      return;
    }
    if (b.s <= 0 && p.prev) {
      b.s += p.prev.length;
      b.piece = p.prev;
      b.seg = p.prev.n - 2;
      this.placeOnPiece();
      return;
    }
    if (b.s >= p.length || b.s <= 0) {
      // ran off the end (or the start when rolling back): launch along the end tangent
      const atEnd = b.s >= p.length;
      b.s = atEnd ? p.length : 0;
      this.placeOnPiece();
      this.takeOff(b.angle, -sm.k * b.v);
      // the wheels must not "land" back on the edge they just left
      b.ignorePiece = p;
      if (p.kind === 'arc') {
        // leaving a sky rail: never collide with it again during this flight
        b.ignoreS0 = -1;
        b.ignoreS1 = p.length + 1;
      } else {
        b.ignoreS0 = atEnd ? p.length - 90 : -1;
        b.ignoreS1 = atEnd ? p.length + 1 : 90;
      }
      return;
    }

    this.placeOnPiece();
    if (N < 0 && p.minSpeed === 0) {
      this.takeOff(b.angle, -sm.k * b.v);
    }
  }

  private takeOff(trackAngle: number, trackOmega: number) {
    const b = this.bike;
    b.mode = b.mode === 'finished' ? 'finished' : 'air';
    b.grounded = false;
    b.vx = Math.cos(trackAngle) * b.v;
    b.vy = Math.sin(trackAngle) * b.v;
    b.omega = trackOmega * T.takeoffSpinCarry;
    b.airTime = 0;
    b.airRot = 0;
    b.liveFlips = 0;
    b.takeoffAngle = b.angle;
    b.piece = null;
    b.ignorePiece = null;
    b.spinDelay = b.holding ? T.spinGrace : 0;
    b.spinRot = 0;
    b.spun = false;
    if (b.mode === 'air') this.emit({ type: 'takeoff', x: b.x, y: b.y, speed: b.v });
  }

  // --------------------------------------------------------------------- air

  private probeWorld(i: number, x: number, y: number, ang: number, out: { x: number; y: number }) {
    const lx = LOCAL_PROBES[i][0];
    const ly = LOCAL_PROBES[i][1];
    const c = Math.cos(ang), s = Math.sin(ang);
    out.x = x + lx * c - ly * s;
    out.y = y + lx * s + ly * c;
  }

  private pa = { x: 0, y: 0 };
  private pb = { x: 0, y: 0 };

  private stepAir(dt: number) {
    const b = this.bike;
    const x0 = b.x, y0 = b.y, a0 = b.angle;

    b.vy += T.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.spinDelay > 0) b.spinDelay -= dt;
    const spinning = b.holding && b.mode === 'air' && b.spinDelay <= 0;
    if (spinning) {
      b.omega = Math.max(-T.spinMax, b.omega - T.spinAccel * dt);
      b.spinRot += Math.abs(b.omega) * dt;
      if (b.spinRot > 0.7) b.spun = true;
    } else {
      b.omega *= Math.exp(-T.spinDamp * dt);
    }
    if (b.mode === 'finished') b.omega = approach(b.omega, 0, 6, dt);
    let dAng = b.omega * dt;
    if (!spinning || b.mode === 'finished') dAng += airAlignStep(b.angle, b.omega, b.vx, b.vy, b.spun, dt);
    b.angle += dAng;
    b.airRot += dAng;
    b.airTime += dt;
    b.wheelSpin += (b.holding ? 1.3 : 0.4) * b.speed * dt / T.wheelRadius;

    // live flip feedback
    const rot = Math.abs(b.airRot);
    if (b.mode === 'air' && rot >= (b.liveFlips + 1) * TAU - T.flipGrace) {
      b.liveFlips++;
      this.emit({ type: 'flip', count: b.liveFlips, x: b.x, y: b.y });
    }

    // contact detection: sweep every probe and keep the earliest hit
    let bestT = 2;
    let bestProbe = -1;
    let bestPiece: Piece | null = null;
    let bestSeg = 0;
    let bestHX = 0, bestHY = 0;
    for (let i = 0; i < LOCAL_PROBES.length; i++) {
      this.probeWorld(i, x0, y0, a0, this.pa);
      this.probeWorld(i, b.x, b.y, b.angle, this.pb);
      const h = this.track.sweep(this.pa.x, this.pa.y, this.pb.x, this.pb.y, b.ignorePiece, this.hit, b.ignoreS0, b.ignoreS1);
      if (h && h.t < bestT) {
        bestT = h.t;
        bestProbe = i;
        bestPiece = h.piece;
        bestSeg = h.seg;
        bestHX = h.x;
        bestHY = h.y;
      }
    }
    if (bestPiece) this.resolveContact(bestProbe, bestPiece, bestSeg, bestHX, bestHY, bestT, x0, y0);
  }

  private resolveContact(probe: number, p: Piece, seg: number, hx: number, hy: number, t: number, x0: number, y0: number) {
    const b = this.bike;
    // rewind to the moment of contact
    b.x = lerp(x0, b.x, t);
    b.y = lerp(y0, b.y, t);
    // project the bike's own contact centre (not the probe that touched) so x stays continuous
    void hx; void hy;
    const ccx = b.x - Math.sin(b.angle) * T.comHeight;
    const ccy = b.y + Math.cos(b.angle) * T.comHeight;
    let s = projectOnSegment(p, seg, ccx, ccy);
    let bestD = Infinity;
    const lo = Math.max(0, seg - 10), hi = Math.min(p.n - 2, seg + 10);
    for (let i = lo; i <= hi; i++) {
      const si = projectOnSegment(p, i, ccx, ccy);
      const q = samplePiece(p, si, this.sample, i);
      const d = (q.x - ccx) ** 2 + (q.y - ccy) ** 2;
      if (d < bestD) {
        bestD = d;
        s = si;
      }
    }
    const sm = samplePiece(p, s, this.sample, seg);
    const err = wrapAngle(b.angle - sm.a);
    const isWheel = LOCAL_PROBES[probe][2] === 1;
    const finished = b.mode === 'finished';

    const tx = Math.cos(sm.a), ty = Math.sin(sm.a);
    const nx = Math.sin(sm.a), ny = -Math.cos(sm.a);
    const vt = b.vx * tx + b.vy * ty;
    const vn = -(b.vx * nx + b.vy * ny); // speed into the surface

    if (!finished && (!isWheel || Math.abs(err) > T.landTolerance)) {
      this.crash(isWheel ? 'landing' : 'head');
      return;
    }
    // slamming into a steep wall is not a landing
    const spd = Math.hypot(b.vx, b.vy);
    if (!finished && vn > 520 && vt < spd * 0.3) {
      this.crash('landing');
      return;
    }
    // tiny hops over bumps are just ground contact: no landing feedback, no bonus
    const realAir = b.airTime > 0.14;

    // --- successful landing
    const absErr = Math.abs(err);
    const perfect = absErr <= T.perfectWindow;
    // flips relative to the landing surface
    const expected = b.takeoffAngle + wrapAngle(sm.a - b.takeoffAngle);
    const flips = finished ? 0 : Math.abs(Math.round((b.angle - expected) / TAU));

    let keep: number;
    if (!realAir) keep = 1;
    else if (perfect) keep = b.airTime > 0.3 ? T.perfectBoost : 1;
    else keep = lerp(1, T.sloppyLandKeep, clamp((absErr - T.perfectWindow) / (T.landTolerance - T.perfectWindow), 0, 1));
    b.v = vt * keep;
    if (b.v < 120) b.v = Math.max(b.v, 120); // never stall dead on landing
    if (p.minSpeed > 0) b.v = Math.max(b.v, p.minSpeed);

    b.piece = p;
    b.s = s;
    b.seg = sm.i;
    b.mode = finished ? 'finished' : 'ground';
    b.grounded = true;
    b.landBlend = wrapAngle(b.angle - sm.a);
    b.omega = 0;
    b.suspV += Math.min(900, vn) * 0.9;
    this.placeOnPiece();

    if (!realAir) return;
    let points = 0;
    if (!finished) {
      if (flips > 0) points = this.addScore(triangular(flips) * (perfect ? 2 : 1));
      this.stats.landings++;
      this.stats.flips += flips;
      if (flips > this.stats.bestJumpFlips) this.stats.bestJumpFlips = flips;
      if (perfect) this.stats.perfects++;
      if (b.airTime > this.stats.maxAirTime) this.stats.maxAirTime = b.airTime;
      if (flips > 0) this.addCharge(T.chargeFlip * flips + (perfect ? T.chargePerfect : 0));
    }
    this.emit({
      type: 'land', x: b.x, y: b.y, flips, perfect, points,
      hard: vn > 950, impact: vn, angle: sm.a,
    });
  }

  /**
   * Where the current flight touches down if nothing changes (ballistic sweep of the wheel line).
   * Used by the landing marker. Returns null when no ground is found within 3 s.
   */
  predictLanding(out: { x: number; y: number; a: number; t: number }): boolean {
    const b = this.bike;
    if (b.mode !== 'air') return false;
    let x = b.x, y = b.y + T.comHeight, vx = b.vx, vy = b.vy;
    const dt = 1 / 60;
    for (let t = 0; t < 3; t += dt) {
      vy += T.gravity * dt;
      const nx = x + vx * dt, ny = y + vy * dt;
      const h = this.track.sweep(x, y, nx, ny, b.ignorePiece, this.hit, b.ignoreS0, b.ignoreS1);
      if (h) {
        const p = h.piece, i = h.seg;
        out.x = h.x;
        out.y = h.y;
        out.a = Math.atan2(p.ys[i + 1] - p.ys[i], p.xs[i + 1] - p.xs[i]);
        out.t = t;
        return true;
      }
      x = nx;
      y = ny;
    }
    return false;
  }

  /** Current score multiplier. */
  get scoreMul(): number {
    return this.overdrive > 0 ? 2 : 1;
  }

  private addScore(points: number): number {
    if (this.over || points <= 0) return 0;
    const p = points * this.scoreMul;
    this.stats.score += p;
    return p;
  }

  private addCharge(amount: number) {
    if (this.over || this.overdrive > 0) return;
    this.charge = Math.min(1, this.charge + amount);
    if (this.charge >= 1) {
      this.charge = 0;
      this.overdrive = T.overdriveTime;
      this.stats.overdrives++;
      this.emit({ type: 'overdrive', x: this.bike.x, y: this.bike.y });
    }
  }

  private crash(reason: CrashReason) {
    const b = this.bike;
    if (b.mode === 'crashed' || b.mode === 'finished') return;
    b.mode = 'crashed';
    b.grounded = false;
    this.over = 'crash';
    this.crashReason = reason;
    this.overTimer = 0;
    this.emit({ type: 'crash', x: b.x, y: b.y, vx: b.vx, vy: b.vy, angle: b.angle, omega: b.omega, reason });
  }

  // ----------------------------------------------------- pickups & hazards

  private collectAndCollide() {
    const b = this.bike;
    const ents = this.ents;
    // gems
    const gr2 = T.gemRadius * T.gemRadius;
    const magnet = this.overdrive > 0 && !this.over;
    const reach = magnet ? T.magnetRadius : 80;
    for (const g of ents.gems) {
      if (g.taken) continue;
      let dx = g.x - b.x, dy = g.y - b.y;
      if (dx > reach || dx < -reach) continue;
      if (magnet) {
        const d = Math.hypot(dx, dy);
        if (d < T.magnetRadius && d > 1) {
          // pulled in, faster as it gets closer
          const pull = Math.min(d, (900 + (T.magnetRadius - d) * 12) * T.dt);
          g.x -= (dx / d) * pull;
          g.y -= (dy / d) * pull;
          dx = g.x - b.x;
          dy = g.y - b.y;
        }
      }
      if (dx * dx + dy * dy < gr2) {
        g.taken = true;
        g.takenT = 0;
        if (!this.over) this.stats.gems++;
        this.emit({ type: 'gem', x: g.x, y: g.y });
        this.addCharge(T.chargeGem);
      }
    }
    // gates
    for (const gt of ents.gates) {
      if (!gt.passed && b.x >= gt.x) {
        gt.passed = true;
        if (!this.over) {
          this.addScore(1);
          this.emit({ type: 'gate', x: b.x, y: b.y });
        }
      }
    }
    // finish line
    if (ents.finish && !this.over && b.x >= ents.finish.x) {
      this.over = 'finish';
      this.overTimer = 0;
      b.mode = 'finished';
      this.emit({ type: 'finish', x: b.x, y: b.y });
    }
    if (b.mode === 'finished') return;
    // mines
    for (const m of ents.mines) {
      const dx = m.x - b.x, dy = m.y - b.y;
      // close call: came within reach of the mine and got past it untouched
      if (!m.grazed) {
        const nearR = m.r + T.closeCallPad;
        if (!m.near && dx * dx + dy * dy < nearR * nearR) m.near = true;
        else if (m.near && dx < -nearR) {
          m.grazed = true;
          this.stats.closeCalls++;
          const pts = this.addScore(1);
          this.emit({ type: 'closeCall', x: m.x, y: m.y, points: pts });
          this.addCharge(T.chargeClose);
        }
      }
      const reach = m.r + 45;
      if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
      const rr = (m.r + T.mineHitPad) * (m.r + T.mineHitPad);
      if (dx * dx + dy * dy < rr) {
        this.crash('mine');
        return;
      }
      for (let i = 0; i < LOCAL_PROBES.length; i++) {
        this.probeWorld(i, b.x, b.y, b.angle, this.pa);
        const ex = m.x - this.pa.x, ey = m.y - this.pa.y;
        if (ex * ex + ey * ey < rr) {
          this.crash('mine');
          return;
        }
      }
    }
  }

  private checkFall() {
    const b = this.bike;
    if (b.mode !== 'air' && b.mode !== 'finished') return;
    const low = this.track.lowestYIn(b.x - 900, b.x + 900);
    if (low !== null) this.lastLowest = low;
    if (b.y > this.lastLowest + 650) {
      if (b.mode === 'finished') {
        b.vy = Math.min(b.vy, 0);
        return;
      }
      this.crash('fall');
    }
  }

  /** Remove content far behind the bike (endless mode). Returns pruned pieces. */
  prune(behind: number): Piece[] {
    const x = this.bike.x - behind;
    const removed = this.track.pruneBefore(x);
    if (removed.length) {
      const ents = this.ents;
      ents.gems = ents.gems.filter((g) => g.x > x - 200);
      ents.mines = ents.mines.filter((m) => m.ax > x - 300);
      ents.gates = ents.gates.filter((g) => g.x > x);
      ents.boosts = ents.boosts.filter((bp) => !removed.includes(bp.piece));
      this.loops = this.loops.filter((l) => !removed.includes(l.piece));
    }
    return removed;
  }
}
