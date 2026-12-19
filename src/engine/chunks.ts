// Section library. Every section starts and ends with the pen on an open ground piece with a
// heading of 0 (flat), so sections can be chained in any order. Parameters scale with a
// difficulty value d in [0, 1].

import { TrackBuilder } from './builder';
import { DEG, Rng, clamp, lerp } from './math';
import { TUNING as T } from './tuning';
import { flyFor, flyToDrop } from './flight';

const g = T.gravity;

/** Horizontal distance travelled until a launch (speed v, angle a in degrees, negative = up)
 *  drops `drop` units below its start (drop > 0 = lower). Uses the simulation's flight model. */
export function reach(v: number, aDeg: number, drop: number): number {
  const a = aDeg * DEG;
  const f = flyToDrop(Math.cos(a) * v, Math.sin(a) * v, drop);
  return f ? f.x : 0;
}

/** Air time for the same launch. */
export function airTime(v: number, aDeg: number, drop: number): number {
  const a = aDeg * DEG;
  const f = flyToDrop(Math.cos(a) * v, Math.sin(a) * v, drop);
  return f ? f.t : 0;
}

/** Speed after climbing `rise` units from speed v without throttle (the idle assist keeps at
 *  least cruise speed on climbs). */
export function afterClimb(v: number, rise: number): number {
  return Math.max(Math.min(v, T.cruiseSpeed), Math.sqrt(Math.max(0, v * v - 2 * g * T.slopeUp * rise)));
}

export type SectionFn = (b: TrackBuilder, r: Rng, d: number) => void;

/** Length of a landing slope (heading `slopeDeg`) that catches every launch up to `vMax`. */
function landingLength(vMax: number, aDeg: number, drop: number, gapX: number, slopeDeg: number): number {
  // walk along the slope until it passes under the fastest trajectory's landing
  const far = reach(vMax, aDeg, drop + 400 * Math.sin(slopeDeg * DEG));
  return clamp((far - gapX) / Math.cos(slopeDeg * DEG) + 160, 300, 1100);
}

/** Descend smoothly: a wide convex arc (keeps the bike planted at speed) then a straight slope. */
function dropIn(b: TrackBuilder, depth: number, angDeg: number, radius = 620): void {
  b.arc(radius, angDeg);
  const used = radius * (1 - Math.cos(angDeg * DEG));
  const rest = depth - used;
  if (rest > 0) b.line(rest / Math.sin(angDeg * DEG));
}

const V_ANY = T.speedCap; // fastest speed a bike can carry into any section

// ------------------------------------------------------------------ basics

export const runway: SectionFn = (b, r, d) => {
  const len = r.range(260, 420) * lerp(1, 0.8, d);
  b.line(len * 0.25);
  if (r.chance(0.7)) b.gemRow(r.int(3, 5), 52, 44, 20);
  b.line(len * 0.75);
};

/** Gentle rolling hills that make you hop when you go fast. */
export const rollers: SectionFn = (b, r, d) => {
  const n = r.int(2, 3 + Math.round(d));
  b.line(80);
  for (let i = 0; i < n; i++) {
    const L = r.range(300, 380);
    // keep the S-curve slopes under ~42° (taller bumps become walls)
    const h = Math.min(r.range(40, 55 + 15 * d), L * 0.19);
    b.curve(L / 2, -h, 0);
    if (r.chance(0.6)) b.gemRow(2, 56, 52, 0);
    b.curve(L / 2, h, 0);
  }
  b.line(120);
};

/** Small kicker over a short gap, landing on a downslope. */
export const kicker: SectionFn = (b, r, d) => {
  const ang = r.range(20, 28 + 8 * d);
  const rise = r.range(55, 85);
  b.line(140);
  b.curve(190, -rise, -ang);
  b.line(24);
  const drop = r.range(30, 120 + 160 * d) - rise * 0.6;
  // gap is always clearable at cruise speed
  const vSlow = afterClimb(T.cruiseSpeed, rise);
  const G = clamp(reach(vSlow, -ang, drop) * lerp(0.45, 0.72, d), 90, 420);
  const vMid = afterClimb((T.cruiseSpeed + T.maxSpeed) / 2, rise);
  b.gemJump(vMid, 4, 0.09, 0.1);
  b.gap(G, drop, 22);
  b.line(landingLength(afterClimb(V_ANY, rise), -ang, drop, G, 22) * 0.75);
  b.curve(190, 46, 0);
  b.line(110);
};

/** Long launcher with a boost pad – the big flip opportunity. */
export const launcher: SectionFn = (b, r, d) => {
  const ang = r.range(36, 52);
  const rise = r.range(120, 190);
  b.line(70);
  b.boost(130);
  b.line(40);
  b.curve(240, -rise, -ang);
  b.line(30);
  const vLaunch = afterClimb(T.boostSpeed, rise);
  const drop = r.range(180, 380 + 260 * d);
  const G = clamp(reach(vLaunch * 0.82, -ang, drop) * 0.5, 160, 620);
  b.gemJump(vLaunch, 6, 0.12, 0.14, 14);
  b.gap(G, drop, 30);
  b.line(landingLength(vLaunch * 1.04, -ang, drop, G, 30));
  b.curve(260, 70, 0);
  b.line(160);
};

/** Cliff drop to a lower downslope. Free air time to flip. */
export const drop: SectionFn = (b, r, d) => {
  b.line(r.range(160, 240));
  if (r.chance(0.5)) b.gemRow(3, 50, 46, 10);
  b.line(40);
  const dropH = r.range(220, 360 + 220 * d);
  const G = r.range(70, 140);
  b.gap(G, dropH, 26);
  b.line(landingLength(V_ANY, 0, dropH, G, 26) * 0.85);
  b.curve(240, 64, 0);
  b.line(140);
};

/** A full loop with a boost pad on the approach and gems inside. */
export const loop: SectionFn = (b, r) => {
  const R = r.range(150, 180);
  b.line(90);
  b.boost(120);
  b.line(70);
  const cx = b.x, cy = b.y - R;
  b.loop(R, 660);
  b.gemCircle(cx, cy, R - 32, -30, -150, 5);
  b.line(240);
};

/** Valley that throws you steeply into the sky: high, short air. */
export const valley: SectionFn = (b, r, d) => {
  const depth = r.range(170, 240);
  const lip = r.range(48, 60);
  const R = 170;
  b.line(100);
  dropIn(b, depth, 32);
  b.arc(R, -(32 + lip));
  b.line(30);
  const bottomExtra = R * (1 - Math.cos(32 * DEG));
  const riseBack = R * (1 - Math.cos(lip * DEG)) + 30 * Math.sin(lip * DEG);
  const vIn = T.cruiseSpeed;
  const vBottom = Math.sqrt(vIn * vIn + 2 * g * T.slopeDown * (depth + bottomExtra));
  const vLip = afterClimb(vBottom, riseBack);
  const dRel = r.range(-30, 60 + 140 * d); // landing height relative to the lip (down = +)
  const G = clamp(reach(vLip * 0.8, -lip, dRel) * 0.5, 90, 320);
  b.gemJump(vLip, 5, 0.12, 0.18, 10);
  b.gap(G, dRel, 30);
  b.line(landingLength(V_ANY * 0.95, -lip, dRel, G, 30));
  b.curve(240, 62, 0);
  b.line(140);
};

/** Down-staircase of short platforms. Rhythm section. */
export const stairs: SectionFn = (b, r, d) => {
  const n = r.int(3, 4 + Math.round(d));
  b.line(120);
  for (let i = 0; i < n; i++) {
    const D = r.range(70, 120);
    // a rider who never holds must still clear every step
    const G = Math.min(r.range(90, 150 + 60 * d), reach(T.cruiseSpeed, 0, D) - 40);
    b.gap(G, D, 12);
    // each step catches even the fastest bike so nobody clips the next leading edge
    b.line(clamp(reach(V_ANY, 0, D + 40) - G + 40, 220, 720));
    b.curve(70, 6, 0);
    if (r.chance(0.5)) b.gemRow(2, 50, 46, 10);
  }
  b.line(140);
};

/** Mines arching over a climbing ramp: stay grounded, don't arrive too high. */
export const mineCeiling: SectionFn = (b, r, d) => {
  b.line(160);
  const L = r.range(420, 560);
  const H = r.range(110, 180);
  const x0 = b.x, y0 = b.y;
  b.curve(L, -H, -8);
  b.curve(160, 10, 0);
  // mines follow the ramp at a safe clearance above the surface
  const count = r.int(3, 4 + Math.round(2 * d));
  for (let i = 0; i < count; i++) {
    const t = (i + 0.6) / (count + 0.4);
    const px = x0 + L * t;
    const py = y0 - H * (3 * t * t - 2 * t * t * t);
    const motion = d > 0.5 && r.chance(0.4) ? 'bob' : 'static';
    b.mine(px, py - r.range(132, 160), 24, motion, 18, 0.6, i);
  }
  b.gemRow(4, 60, 40, -L * 0.6);
  b.line(200);
};

/** Gap with a mine pit: you need speed (hold!) to clear it. */
export const mineGap: SectionFn = (b, r, d) => {
  const ang = r.range(18, 26);
  const rise = r.range(50, 70);
  b.line(220);
  b.curve(170, -rise, -ang);
  b.line(20);
  const vFast = afterClimb(T.maxSpeed, rise);
  const vSlow = afterClimb(T.cruiseSpeed, rise);
  const dropH = r.range(0, 60);
  // between slow and fast reach: requires throttle as difficulty grows
  const G = lerp(reach(vSlow, -ang, dropH) * 0.8, reach(vFast, -ang, dropH) * 0.72, clamp((d - 0.45) * 2, 0, 1));
  const x0 = b.x, y0 = b.y;
  b.gemJump(vFast, 4, 0.08, 0.1);
  for (let i = 0; i < 3; i++) b.mine(x0 + (G * (i + 1)) / 4, y0 + 150 + i * 10, 24, 'bob', 14, 0.5, i);
  b.gap(G, dropH, 16);
  b.line(200);
  b.curve(120, 12, 0);
  b.line(120);
};

/**
 * Air loop: a launcher throws you into an open circular rail in the sky that carries you
 * around and releases you over a landing slope. Hold a little to align with the rail!
 */
export const airLoop: SectionFn = (b, r, d) => {
  const ang = 48;
  const rise = 150;
  b.line(60);
  b.boost(140);
  b.line(30);
  b.curve(230, -rise, -ang);
  // booster lip: everyone launches at boost speed, so the rail is reachable without throttle
  b.boost(30);
  const vL = T.boostSpeed;
  // design trajectory of the centre of mass
  const a = -ang * DEG;
  const vx = Math.cos(a) * vL, vy = Math.sin(a) * vL;
  const t1 = 0.2;
  const f1 = flyFor(vx, vy, t1);
  const px = b.x + f1.x;
  const py = b.y + f1.y;
  const head = Math.atan2(f1.vy, f1.vx);
  const R = 175;
  // circle centre on the inside (left of travel) but pulled in so the path crosses the rail
  const nx = Math.sin(head), ny = -Math.cos(head);
  const margin = 46;
  const cx = px + nx * (R - margin);
  const cy = py + ny * (R - margin);
  // start the rail slightly before the crossing point, on the circle, at matching heading
  const startAng = Math.atan2(py - cy, px - cx) - 0.55; // angle on circle (screen convention)
  const sx = cx + Math.cos(startAng) * R;
  const sy = cy + Math.sin(startAng) * R;
  // heading for CCW travel along the circle at that point
  const h0 = startAng - Math.PI / 2;
  const lx = b.x, ly = b.y;
  b.moveTo(sx, sy, h0 / DEG);
  b.begin({ kind: 'arc', solid: false, grip: 1700, minSpeed: 720, accent: 1 });
  const sweep = -(270 - 10 * d);
  b.arc(R, sweep);
  b.end();
  b.gemCircle(cx, cy, R - 34, (startAng / DEG) - 40, (startAng / DEG) - 220, 6);
  // landing slope just below the rail exit: the bike leaves heading down-right
  const exitX = b.x, exitY = b.y;
  void lx; void ly;
  b.moveTo(exitX + 60, exitY + 170, 30);
  b.begin();
  b.line(landingLength(1150, 30, 170, 60, 30));
  b.curve(260, 70, 0);
  b.line(180);
};

/** Big half-pipe: drop in, rise up the far wall, land back further on. */
export const bowl: SectionFn = (b, r, d) => {
  const depth = r.range(180, 240);
  b.line(120);
  dropIn(b, depth, 40);
  b.arc(200, -80);
  b.curve(240, -depth + 20, -6);
  b.line(40);
  b.gemRow(3, 56, 48, -300);
  b.curve(140, 30, 18);
  b.line(120);
  b.curve(160, 20, 0);
  b.line(100 + 100 * d);
};

/** Boost lane up a long hill: regains height, crest throws a small hop at speed. */
export const boostClimb: SectionFn = (b, r, d) => {
  const H = r.range(220, 320);
  const ang = r.range(24, 30);
  b.line(80);
  b.boost(150);
  b.curve(220, -60, -ang);
  const run = (H - 60 - 60) / Math.sin(ang * DEG);
  b.gemRow(4, 60, 44, 40);
  b.line(Math.max(80, run));
  b.arc(r.range(380, 520 - 120 * d), ang); // crest
  b.line(160);
};

export const SECTIONS = {
  runway, rollers, kicker, launcher, drop, loop, valley, stairs, mineCeiling, mineGap, airLoop, bowl,
  boostClimb,
} as const;

export type SectionName = keyof typeof SECTIONS;
