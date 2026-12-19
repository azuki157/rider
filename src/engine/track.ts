// Track geometry: a set of one-sided polyline "pieces".
//
// Conventions (shared everywhere): world units ~ "pixels at zoom 1", y axis points DOWN
// (same as the canvas). A piece is travelled from its first point to its last point and the
// rideable side is on the LEFT of the travel direction, i.e. "above" for a piece going right.
// For a direction angle `a` (atan2(dy, dx)), tangent = (cos a, sin a) and the surface normal
// pointing toward the rider is n = (sin a, -cos a).

import { segIntersect } from './math';

export type PieceKind = 'ground' | 'loop' | 'arc' | 'platform';

export interface PieceBlock {
  i0: number; // first segment index
  i1: number; // last segment index (inclusive)
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Piece {
  id: number;
  kind: PieceKind;
  /** Draw a filled ground mass under this piece. */
  solid: boolean;
  /** Extra "stickiness" acceleration that keeps the bike attached (loops, arcs). */
  grip: number;
  /** Minimum speed enforced while riding this piece (keeps loops fair). */
  minSpeed: number;
  /** Visual accent: 0 = world track colour, 1 = accent (bonus) colour. */
  accent: number;
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  /** cumulative arc length at each point */
  s: Float64Array;
  /** unwrapped tangent angle at each point (smooth) */
  a: Float64Array;
  length: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  blocks: PieceBlock[];
  /** Seamlessly continues into this piece at its end (loops, air arcs). */
  next: Piece | null;
  prev: Piece | null;
  /** Renderer cache slot (Skia paths). Engine never touches it. */
  cache?: unknown;
}

let nextPieceId = 1;

export interface PieceOptions {
  kind?: PieceKind;
  solid?: boolean;
  grip?: number;
  minSpeed?: number;
  accent?: number;
}

/** Build a piece from raw points. Points closer than 0.5 units are merged. */
export function makePiece(pts: number[], opts: PieceOptions = {}): Piece {
  // de-duplicate
  const xsArr: number[] = [];
  const ysArr: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    const k = xsArr.length;
    if (k > 0) {
      const dx = x - xsArr[k - 1];
      const dy = y - ysArr[k - 1];
      if (dx * dx + dy * dy < 0.25) continue;
    }
    xsArr.push(x);
    ysArr.push(y);
  }
  const n = xsArr.length;
  if (n < 2) throw new Error('piece needs at least 2 distinct points');
  const xs = Float64Array.from(xsArr);
  const ys = Float64Array.from(ysArr);
  const s = new Float64Array(n);
  const segA = new Float64Array(n - 1);
  for (let i = 1; i < n; i++) {
    const dx = xs[i] - xs[i - 1];
    const dy = ys[i] - ys[i - 1];
    s[i] = s[i - 1] + Math.hypot(dx, dy);
    segA[i - 1] = Math.atan2(dy, dx);
  }
  // unwrap segment angles so the curve angle is continuous (loops go through -2PI)
  for (let i = 1; i < n - 1; i++) {
    let d = segA[i] - segA[i - 1];
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    segA[i] = segA[i - 1] + d;
  }
  // point angles: average of adjacent segments
  const a = new Float64Array(n);
  a[0] = segA[0];
  a[n - 1] = segA[n - 2];
  for (let i = 1; i < n - 1; i++) a[i] = (segA[i - 1] + segA[i]) * 0.5;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  const blocks: PieceBlock[] = [];
  const BS = 12;
  for (let i0 = 0; i0 < n - 1; i0 += BS) {
    const i1 = Math.min(n - 2, i0 + BS - 1);
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    for (let i = i0; i <= i1 + 1; i++) {
      if (xs[i] < bx0) bx0 = xs[i];
      if (xs[i] > bx1) bx1 = xs[i];
      if (ys[i] < by0) by0 = ys[i];
      if (ys[i] > by1) by1 = ys[i];
    }
    blocks.push({ i0, i1, minX: bx0, maxX: bx1, minY: by0, maxY: by1 });
  }
  return {
    id: nextPieceId++,
    kind: opts.kind ?? 'ground',
    solid: opts.solid ?? true,
    grip: opts.grip ?? 0,
    minSpeed: opts.minSpeed ?? 0,
    accent: opts.accent ?? 0,
    n, xs, ys, s, a,
    length: s[n - 1],
    minX, maxX, minY, maxY,
    blocks,
    next: null,
    prev: null,
  };
}

/** Result object reused by sampling functions to avoid allocations. */
export interface Sample {
  x: number;
  y: number;
  /** tangent angle (unwrapped) */
  a: number;
  /** signed curvature; > 0 means the surface bends toward the rider (valley / loop inside) */
  k: number;
  /** segment index */
  i: number;
}

export function newSample(): Sample {
  return { x: 0, y: 0, a: 0, k: 0, i: 0 };
}

/** Find segment index containing arc-length `s` (binary search with a hint). */
export function findSegment(p: Piece, s: number, hint = 0): number {
  const S = p.s;
  const last = p.n - 2;
  if (s <= 0) return 0;
  if (s >= p.length) return last;
  let i = hint < 0 ? 0 : hint > last ? last : hint;
  // fast path: walk from hint
  if (S[i] <= s && S[i + 1] >= s) return i;
  if (i < last && S[i + 1] <= s && S[i + 2] >= s) return i + 1;
  let lo = 0, hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (S[mid + 1] < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function samplePiece(p: Piece, s: number, out: Sample, hint = 0): Sample {
  const i = findSegment(p, s, hint);
  const s0 = p.s[i];
  const len = p.s[i + 1] - s0;
  const t = len > 0 ? Math.min(1, Math.max(0, (s - s0) / len)) : 0;
  out.x = p.xs[i] + (p.xs[i + 1] - p.xs[i]) * t;
  out.y = p.ys[i] + (p.ys[i + 1] - p.ys[i]) * t;
  out.a = p.a[i] + (p.a[i + 1] - p.a[i]) * t;
  // curvature estimated from the angle change over the segment (sign: toward rider is +)
  out.k = len > 0 ? -(p.a[i + 1] - p.a[i]) / len : 0;
  out.i = i;
  return out;
}

/** Closest arc length on segment `i` to point (x, y). */
export function projectOnSegment(p: Piece, i: number, x: number, y: number): number {
  const ax = p.xs[i], ay = p.ys[i];
  const bx = p.xs[i + 1], by = p.ys[i + 1];
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return p.s[i] + (p.s[i + 1] - p.s[i]) * t;
}

export interface Hit {
  piece: Piece;
  seg: number;
  t: number; // fraction along the swept motion
  x: number;
  y: number;
}

/** Container for all live pieces with simple culling queries. */
export class Track {
  pieces: Piece[] = [];

  add(p: Piece): void {
    this.pieces.push(p);
  }

  /** Remove pieces whose right edge is left of `x`. Returns removed pieces (for cache disposal). */
  pruneBefore(x: number): Piece[] {
    const keep: Piece[] = [];
    const removed: Piece[] = [];
    for (const p of this.pieces) (p.maxX < x ? removed : keep).push(p);
    this.pieces = keep;
    return removed;
  }

  /**
   * One-sided swept test: the point moving from (x0,y0) to (x1,y1) hits a piece only when it goes
   * from the rider side (front) to the back side. Returns the earliest hit or null.
   */
  sweep(
    x0: number, y0: number, x1: number, y1: number,
    ignore: Piece | null, out: Hit, ignoreS0 = -Infinity, ignoreS1 = Infinity,
  ): Hit | null {
    const minX = Math.min(x0, x1) - 1, maxX = Math.max(x0, x1) + 1;
    const minY = Math.min(y0, y1) - 1, maxY = Math.max(y0, y1) + 1;
    let best = 2;
    let found = false;
    for (const p of this.pieces) {
      if (p.maxX < minX || p.minX > maxX || p.maxY < minY || p.minY > maxY) continue;
      for (const b of p.blocks) {
        if (b.maxX < minX || b.minX > maxX || b.maxY < minY || b.minY > maxY) continue;
        for (let i = b.i0; i <= b.i1; i++) {
          if (p === ignore && p.s[i + 1] >= ignoreS0 && p.s[i] <= ignoreS1) continue;
          const ax = p.xs[i], ay = p.ys[i], bx = p.xs[i + 1], by = p.ys[i + 1];
          // normal toward rider for this segment: (sy, -sx) normalised not needed for sign
          const sx = bx - ax, sy = by - ay;
          const nx = sy, ny = -sx;
          const d0 = (x0 - ax) * nx + (y0 - ay) * ny;
          const d1 = (x1 - ax) * nx + (y1 - ay) * ny;
          if (!(d0 >= -0.01 && d1 < 0)) continue; // must cross from front to back
          const t = segIntersect(x0, y0, x1, y1, ax, ay, bx, by);
          if (t >= 0 && t < best) {
            best = t;
            found = true;
            out.piece = p;
            out.seg = i;
            out.t = t;
            out.x = x0 + (x1 - x0) * t;
            out.y = y0 + (y1 - y0) * t;
          }
        }
      }
    }
    return found ? out : null;
  }

  /** Highest (smallest y) surface point of solid ground pieces at x, or null. */
  groundYAt(x: number): number | null {
    let best: number | null = null;
    for (const p of this.pieces) {
      if (p.kind !== 'ground' || p.maxX < x || p.minX > x) continue;
      for (const b of p.blocks) {
        if (b.maxX < x || b.minX > x) continue;
        for (let i = b.i0; i <= b.i1; i++) {
          const ax = p.xs[i], bx = p.xs[i + 1];
          if (bx <= ax) continue; // only rightward segments form "ground"
          if (x < ax || x > bx) continue;
          const y = p.ys[i] + ((p.ys[i + 1] - p.ys[i]) * (x - ax)) / (bx - ax);
          if (best === null || y < best) best = y;
        }
      }
    }
    return best;
  }

  /** Lowest point of pieces overlapping [x0, x1] (used to detect falling into a pit). */
  lowestYIn(x0: number, x1: number): number | null {
    let best: number | null = null;
    for (const p of this.pieces) {
      if (p.maxX < x0 || p.minX > x1) continue;
      if (best === null || p.maxY > best) best = p.maxY;
    }
    return best;
  }
}
