// TrackBuilder: a "pen" that lays down track pieces and places entities.
// Used by both the endless generator and the handcrafted levels.
//
// Headings are in degrees for authoring convenience: 0 = right, negative = climbing,
// positive = descending (y axis points down).

import { DEG } from './math';
import { makePiece, type Piece, type PieceOptions } from './track';
import { emptyEntities, type EntitySet, type MineMotion } from './entities';
import { TUNING } from './tuning';
import { flyFor } from './flight';

const STEP = 9; // sampling distance for curves

export class TrackBuilder {
  x: number;
  y: number;
  /** heading in radians */
  h: number;
  pieces: Piece[] = [];
  ents: EntitySet = emptyEntities();
  loops: { piece: Piece; s0: number; s1: number }[] = [];
  private pendingLoops: { s0: number; s1: number }[] = [];
  private pts: number[] = [];
  private len = 0;
  private opts: PieceOptions = {};
  private pendingBoosts: { s0: number; s1: number }[] = [];
  private open = false;
  private linkFrom: Piece | null = null;
  lastPiece: Piece | null = null;

  constructor(x = 0, y = 0, headingDeg = 0) {
    this.x = x;
    this.y = y;
    this.h = headingDeg * DEG;
  }

  get headingDeg(): number {
    return this.h / DEG;
  }

  /** Start a new piece at the pen. */
  begin(opts: PieceOptions = {}): this {
    if (this.open) this.end();
    this.opts = opts;
    this.pts = [this.x, this.y];
    this.len = 0;
    this.pendingBoosts = [];
    this.pendingLoops = [];
    this.open = true;
    return this;
  }

  private ensureOpen() {
    if (!this.open) this.begin();
  }

  private push(x: number, y: number) {
    const lx = this.pts[this.pts.length - 2];
    const ly = this.pts[this.pts.length - 1];
    this.len += Math.hypot(x - lx, y - ly);
    this.pts.push(x, y);
    this.x = x;
    this.y = y;
  }

  /** Straight line along the current heading. */
  line(len: number): this {
    this.ensureOpen();
    this.push(this.x + Math.cos(this.h) * len, this.y + Math.sin(this.h) * len);
    return this;
  }

  /** Straight line to a relative offset (changes heading abruptly). */
  to(dx: number, dy: number): this {
    this.ensureOpen();
    this.h = Math.atan2(dy, dx);
    this.push(this.x + dx, this.y + dy);
    return this;
  }

  /** Smooth cubic curve to a relative offset, arriving with heading `endDeg`. */
  curve(dx: number, dy: number, endDeg: number, tension = 0.38): this {
    this.ensureOpen();
    const x0 = this.x, y0 = this.y;
    const x3 = x0 + dx, y3 = y0 + dy;
    const h1 = endDeg * DEG;
    const d = Math.hypot(dx, dy);
    const x1 = x0 + Math.cos(this.h) * d * tension;
    const y1 = y0 + Math.sin(this.h) * d * tension;
    const x2 = x3 - Math.cos(h1) * d * tension;
    const y2 = y3 - Math.sin(h1) * d * tension;
    // rough length for sampling density
    const approx = d * 1.15;
    const nSeg = Math.max(4, Math.ceil(approx / STEP));
    for (let k = 1; k <= nSeg; k++) {
      const t = k / nSeg;
      const mt = 1 - t;
      const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, e = t * t * t;
      this.push(a * x0 + b * x1 + c * x2 + e * x3, a * y0 + b * y1 + c * y2 + e * y3);
    }
    this.h = h1;
    return this;
  }

  /**
   * Circular arc. Negative sweep turns "up" (counter-clockwise on screen, e.g. the inside of a
   * loop or the bottom of a valley); positive sweep turns "down" (over a crest).
   */
  arc(radius: number, sweepDeg: number): this {
    this.ensureOpen();
    const sweep = sweepDeg * DEG;
    const sigma = sweep < 0 ? 1 : -1;
    const nx0 = Math.sin(this.h), ny0 = -Math.cos(this.h);
    const cx = this.x + sigma * radius * nx0;
    const cy = this.y + sigma * radius * ny0;
    const nSeg = Math.max(3, Math.ceil((Math.abs(sweep) * radius) / (STEP * 0.85)));
    const h0 = this.h;
    for (let k = 1; k <= nSeg; k++) {
      const h = h0 + (sweep * k) / nSeg;
      this.push(cx - sigma * radius * Math.sin(h), cy + sigma * radius * Math.cos(h));
    }
    this.h = h0 + sweep;
    return this;
  }

  /** Classic full loop (rider goes around the inside and exits on the same line). */
  loop(radius: number, minSpeed = 640): this {
    this.chain({ kind: 'loop', solid: false, grip: 1600, minSpeed });
    this.arc(radius, -360);
    this.pendingLoops.push({ s0: 0, s1: this.len });
    return this.chain({ kind: 'ground', solid: true });
  }

  /** Lay a boost pad over the next `len` units of straight track. */
  boost(len: number): this {
    this.ensureOpen();
    const s0 = this.len;
    this.line(len);
    this.pendingBoosts.push({ s0, s1: this.len });
    return this;
  }

  /** Finish the current piece. */
  end(): this {
    if (!this.open) return this;
    this.open = false;
    if (this.pts.length >= 4) {
      const p = makePiece(this.pts, this.opts);
      if (this.linkFrom) {
        this.linkFrom.next = p;
        p.prev = this.linkFrom;
        this.linkFrom = null;
      }
      this.pieces.push(p);
      this.lastPiece = p;
      for (const b of this.pendingBoosts) this.ents.boosts.push({ piece: p, s0: b.s0, s1: b.s1 });
      for (const l of this.pendingLoops) this.loops.push({ piece: p, s0: l.s0, s1: l.s1 });
    }
    else this.linkFrom = null; // nothing drawn since chain(): do not link across a gap
    this.pts = [];
    this.pendingBoosts = [];
    this.pendingLoops = [];
    return this;
  }

  /** Close the current piece and continue seamlessly into a new one (no takeoff at the joint). */
  chain(opts: PieceOptions = {}): this {
    this.end();
    const from = this.lastPiece;
    this.begin(opts);
    this.linkFrom = from;
    return this;
  }

  /** End the piece, move the pen by (dx, dy) and start a new piece with the given heading. */
  gap(dx: number, dy: number, headingDeg = 0, opts: PieceOptions = {}): this {
    this.end();
    this.x += dx;
    this.y += dy;
    this.h = headingDeg * DEG;
    return this.begin(opts);
  }

  /** Move the pen without drawing (piece must be closed). */
  moveTo(x: number, y: number, headingDeg = 0): this {
    this.end();
    this.x = x;
    this.y = y;
    this.h = headingDeg * DEG;
    return this;
  }

  // ---------------------------------------------------------------- entities

  gem(x: number, y: number): this {
    this.ents.gems.push({ x, y, taken: false, takenT: 0, phase: (x * 0.013) % 6.28 });
    return this;
  }

  /** Gems at an offset above the pen, spaced along the current heading. */
  gemRow(count: number, spacing: number, lift = 46, startAhead = 0): this {
    const cx = Math.cos(this.h), cy = Math.sin(this.h);
    const nx = Math.sin(this.h), ny = -Math.cos(this.h);
    for (let i = 0; i < count; i++) {
      const d = startAhead + i * spacing;
      this.gem(this.x + cx * d + nx * lift, this.y + cy * d + ny * lift);
    }
    return this;
  }

  /** Gems along a circle arc (angles in degrees, screen convention). */
  gemCircle(cx: number, cy: number, r: number, fromDeg: number, toDeg: number, count: number): this {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const a = (fromDeg + (toDeg - fromDeg) * t) * DEG;
      this.gem(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    return this;
  }

  /**
   * Gems along the ballistic arc a bike would follow leaving the pen at `speed` along the
   * current heading. Great for making jump lines readable.
   */
  gemJump(speed: number, count: number, dtStep = 0.11, startT = 0.12, lift = 10): this {
    const vx = Math.cos(this.h) * speed;
    const vy = Math.sin(this.h) * speed;
    const f = { t: 0, x: 0, y: 0, vx: 0, vy: 0 };
    for (let i = 0; i < count; i++) {
      const t = startT + i * dtStep;
      flyFor(vx, vy, t, f);
      this.gem(this.x + f.x, this.y + f.y - TUNING.comHeight - lift);
    }
    return this;
  }

  mine(x: number, y: number, r = 26, motion: MineMotion = 'static', amp = 0, freq = 0.5, phase = 0): this {
    this.ents.mines.push({ ax: x, ay: y, r, motion, amp, freq, phase, x, y });
    return this;
  }

  gate(): this {
    this.ents.gates.push({ x: this.x, passed: false });
    return this;
  }

  finish(): this {
    this.ents.finish = { x: this.x, y: this.y };
    return this;
  }
}
