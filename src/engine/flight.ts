// Shared flight model. The simulation, the autopilot, the landing marker and the level builders
// all integrate airborne motion through these functions, so a designed jump is exactly the jump
// the bike will fly.
//
// Gravity is shaped for feel: a little lighter around the apex (hang time to finish a flip) and a
// little heavier when falling fast (weight on the way down).

import { TUNING as T } from './tuning';

export function airGravity(vy: number): number {
  const k = Math.min(1, Math.abs(vy) / T.hangSpeed);
  const m = vy < 0 ? T.hangMul + (1 - T.hangMul) * k : T.hangMul + (T.fallMul - T.hangMul) * k;
  return T.gravity * m;
}

/** fine fixed step used by design-time integrations */
const H = 1 / 240;

export interface FlightPoint {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Position and velocity `t` seconds after leaving (0, 0) with velocity (vx, vy). */
export function flyFor(vx: number, vy: number, t: number, out: FlightPoint = { t: 0, x: 0, y: 0, vx: 0, vy: 0 }): FlightPoint {
  let x = 0, y = 0, tt = 0;
  while (tt + H <= t) {
    vy += airGravity(vy) * H;
    x += vx * H;
    y += vy * H;
    tt += H;
  }
  const r = t - tt;
  if (r > 0) {
    vy += airGravity(vy) * r;
    x += vx * r;
    y += vy * r;
  }
  out.t = t;
  out.x = x;
  out.y = y;
  out.vx = vx;
  out.vy = vy;
  return out;
}

/**
 * Fly until the path, on its way down, is `drop` below the start (drop > 0 = lower).
 * Returns null when the flight never gets that high.
 */
export function flyToDrop(vx: number, vy: number, drop: number): FlightPoint | null {
  let x = 0, y = 0, t = 0, minY = 0;
  while (t < 8) {
    vy += airGravity(vy) * H;
    x += vx * H;
    y += vy * H;
    t += H;
    if (y < minY) minY = y;
    if (vy > 0 && y >= drop) {
      if (minY > drop) return null;
      return { t, x, y, vx, vy };
    }
  }
  return null;
}

/**
 * Advance a flight by `dt` with fixed sub-steps matching the simulation (1/120 s).
 * Mutates and returns `s` (only vy and the displacement are tracked).
 */
export function flightStep(s: { vy: number; dy: number }, dt: number): void {
  const n = Math.max(1, Math.round(dt / T.dt));
  const h = dt / n;
  s.dy = 0;
  for (let i = 0; i < n; i++) {
    s.vy += airGravity(s.vy) * h;
    s.dy += s.vy * h;
  }
}
