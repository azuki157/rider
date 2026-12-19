// The handcrafted level catalogue: 8 levels per world, in WORLD_ORDER.
//
// Every level is a short plan: a fixed seed, a runway and a list of steps. A step is either a
// section from the shared library (chunks.ts) at a chosen difficulty, a handcrafted bit defined
// below, or a flat stretch of bonus gems. Sections and bits are preceded by a gate (+1 score);
// gem stretches are filler between them. All plans are validated by tests/levels.ts with the
// autopilot (careful, cruise-only and flipping bots).

import type { TrackBuilder } from '../engine/builder';
import { SECTIONS, reach, type SectionName } from '../engine/chunks';
import { DEG, Rng, clamp } from '../engine/math';
import { TUNING as T } from '../engine/tuning';
import { WORLD_ORDER, type WorldId } from '../render/themes';
import type { LevelDef } from './levels';
import { flyFor, flyToDrop } from '../engine/flight';

// ------------------------------------------------------------------ handcrafted bits

/**
 * Sky rail with a booster lip. Same layout as the library's airLoop, but the last stretch of the
 * launch ramp is a boost pad, so every rider leaves the lip at exactly boost speed (whether or
 * not they held on the ramp) and the rail is placed for that one trajectory. The rail sweeps
 * 260–270° (airLoop: 280–300°) so it releases the rider already heading down onto the landing
 * slope; that keeps the landing forgiving for late or early inputs.
 */
function skyLoop(b: TrackBuilder, _r: Rng, d: number): void {
  const ang = 48;
  const rise = 150;
  b.line(60);
  b.boost(140);
  b.line(30);
  b.curve(230, -rise, -ang);
  b.boost(30); // booster lip: launch speed is always T.boostSpeed
  const vL = T.boostSpeed;
  const a = -ang * DEG;
  const vx = Math.cos(a) * vL, vy = Math.sin(a) * vL;
  // design trajectory of the centre of mass, shortly after the lip
  const t1 = 0.2;
  const f1 = flyFor(vx, vy, t1);
  const px = b.x + f1.x;
  const py = b.y + f1.y;
  const head = Math.atan2(f1.vy, f1.vx);
  const R = 175;
  const nx = Math.sin(head), ny = -Math.cos(head);
  const margin = 46;
  const cx = px + nx * (R - margin);
  const cy = py + ny * (R - margin);
  const startAng = Math.atan2(py - cy, px - cx) - 0.55;
  b.moveTo(cx + Math.cos(startAng) * R, cy + Math.sin(startAng) * R, startAng / DEG - 90);
  b.begin({ kind: 'arc', solid: false, grip: 1700, minSpeed: 720, accent: 1 });
  b.arc(R, -(270 - 10 * d));
  b.end();
  b.gemCircle(cx, cy, R - 34, startAng / DEG - 40, startAng / DEG - 220, 6);
  // landing slope under the rail exit
  b.moveTo(b.x + 60, b.y + 170, 30);
  b.begin();
  const far = reach(1150, 30, 170 + 400 * Math.sin(30 * DEG));
  b.line(clamp((far - 60) / Math.cos(30 * DEG) + 160, 300, 1100));
  b.curve(260, 70, 0);
  b.line(180);
}

/** Flat stretch with a straight row of gems at riding height. */
function gemStrip(b: TrackBuilder, n: number): void {
  b.line(60);
  b.gemRow(n, 56, 44, 30);
  b.line(30 + 56 * (n - 1) + 90);
}

/** Flat stretch with a low arch of gems; every gem is still reachable on the ground. */
function gemArch(b: TrackBuilder, n: number): void {
  b.line(60);
  const span = 60 * (n - 1);
  const w = span / 2;
  const sag = 12; // apex 12 units above the ends
  const R = (w * w + sag * sag) / (2 * sag);
  const top = 50; // apex height above the ground
  const cx = b.x + 30 + w;
  const cy = b.y - top + R;
  const half = Math.asin(w / R) / DEG;
  b.gemCircle(cx, cy, R, -90 - half, -90 + half, n);
  b.line(30 + span + 90);
}

/**
 * Ski jump: boost lane, steep kicker with a booster lip, a long flight and a steep landing hill.
 * The booster lip fixes the launch speed, so the flight path is the same for every rider; the
 * landing hill is laid exactly under it, 12° shallower than the descent, so a rider who does
 * nothing lands cleanly and one who flips has ~1.6–1.8 s of air to do it.
 * Validated for d in [0, 0.3] and [0.65, 1] (the bots flip there and survive with input lag).
 */
function bigAir(b: TrackBuilder, _r: Rng, d: number): void {
  const ang = 44 + 8 * d;
  const rise = 110 + 3 * (ang - 38);
  const drop = 1050 + 300 * d; // landing point below the lip
  b.line(60);
  b.boost(120);
  b.line(40);
  b.curve(rise * 1.9, -rise, -ang);
  b.boost(30); // booster lip
  const v = T.boostSpeed;
  const vx = Math.cos(ang * DEG) * v;
  const vy = -Math.sin(ang * DEG) * v;
  const land = flyToDrop(vx, vy, drop)!;
  const vyLand = land.vy;
  const t = land.t;
  const slope = Math.atan2(vyLand, vx) / DEG - 12;
  const before = 420, after = 380;
  const lx = b.x + vx * t, ly = b.y + drop;
  b.gemJump(v, 7, t / 8, t / 8, 0);
  b.gap(lx - Math.cos(slope * DEG) * before - b.x, ly - Math.sin(slope * DEG) * before - b.y, slope);
  b.line(before + after);
  b.curve(300 + 3 * slope, 90 + 2 * slope, 0);
  b.line(160);
}

const BITS = { skyLoop, bigAir } as const;

export type StepKind = SectionName | keyof typeof BITS;

/** [kind, difficulty] for a gated section, or ['gems' | 'arch', count] for a gem stretch. */
export type LevelStep = readonly [StepKind, number] | readonly ['gems' | 'arch', number];

export interface LevelPlan {
  seed: number;
  /** length of the opening runway */
  runway: number;
  steps: readonly LevelStep[];
}

/** Lay a level from its plan. Deterministic: same plan, same track. */
export function buildFromPlan(plan: LevelPlan): (b: TrackBuilder) => void {
  return (b) => {
    const r = new Rng(plan.seed);
    b.line(plan.runway);
    for (const [kind, v] of plan.steps) {
      if (kind === 'gems') gemStrip(b, v);
      else if (kind === 'arch') gemArch(b, v);
      else {
        b.gate();
        if (kind === 'skyLoop' || kind === 'bigAir') BITS[kind](b, r, v);
        else SECTIONS[kind](b, r, v);
      }
    }
    b.line(450);
    b.finish();
    b.line(1500); // run-out: the bike keeps rolling past the line
  };
}

// ------------------------------------------------------------------ catalogue

interface Entry {
  name: string;
  targetScore: number;
  plan: LevelPlan;
}

const CATALOG: Record<WorldId, Entry[]> = {
  // AURORA – kickers and drops, the first ski jump, boost launchers and the first loop.
  aurora: [
    {
      name: 'COLD START', targetScore: 6,
      plan: { seed: 101, runway: 650, steps: [
        ['rollers', 0.1], ['kicker', 0.1], ['gems', 4], ['kicker', 0.15], ['arch', 5], ['drop', 0.2],
        ['bigAir', 0],
      ] },
    },
    {
      name: 'POWDER RUN', targetScore: 7,
      plan: { seed: 8102, runway: 620, steps: [
        ['rollers', 0.15], ['kicker', 0.2], ['gems', 5], ['drop', 0.25], ['kicker', 0.25], ['arch', 5],
        ['launcher', 0.15], ['bigAir', 0.1],
      ] },
    },
    {
      name: 'GLASS RIDGE', targetScore: 10,
      plan: { seed: 4103, runway: 600, steps: [
        ['kicker', 0.25], ['drop', 0.3], ['launcher', 0.25], ['arch', 5], ['kicker', 0.3], ['rollers', 0.3],
        ['gems', 5], ['bigAir', 0.2], ['drop', 0.35],
      ] },
    },
    {
      name: 'ICICLE HOPS', targetScore: 11,
      plan: { seed: 104, runway: 600, steps: [
        ['rollers', 0.3], ['kicker', 0.35], ['launcher', 0.3], ['gems', 5], ['drop', 0.35], ['bigAir', 0.25],
        ['arch', 6], ['kicker', 0.4], ['launcher', 0.35],
      ] },
    },
    {
      name: 'SNOW VEIL', targetScore: 11,
      plan: { seed: 18105, runway: 600, steps: [
        ['drop', 0.4], ['kicker', 0.4], ['launcher', 0.4], ['arch', 6], ['rollers', 0.35], ['bigAir', 0.3],
        ['drop', 0.45], ['gems', 6], ['kicker', 0.45], ['launcher', 0.45],
      ] },
    },
    {
      name: 'RIBBON LOOP', targetScore: 14,
      plan: { seed: 106, runway: 600, steps: [
        ['kicker', 0.45], ['loop', 0.4], ['launcher', 0.45], ['gems', 5], ['drop', 0.45], ['rollers', 0.4],
        ['loop', 0.45], ['arch', 6], ['bigAir', 0.65], ['kicker', 0.5],
      ] },
    },
    {
      name: 'BOREAL DRIFT', targetScore: 21,
      plan: { seed: 12107, runway: 600, steps: [
        ['launcher', 0.5], ['kicker', 0.5], ['bigAir', 0.1], ['gems', 6], ['drop', 0.5], ['loop', 0.5],
        ['rollers', 0.45], ['arch', 6], ['kicker', 0.55], ['bigAir', 0.75], ['launcher', 0.55],
      ] },
    },
    {
      name: 'ICE CATHEDRAL', targetScore: 25,
      plan: { seed: 7108, runway: 650, steps: [
        ['kicker', 0.55], ['launcher', 0.55], ['loop', 0.55], ['gems', 6], ['bigAir', 0.25], ['drop', 0.55],
        ['kicker', 0.55], ['arch', 7], ['rollers', 0.5], ['loop', 0.6], ['launcher', 0.6], ['bigAir', 0.8],
      ] },
    },
  ],

  // DUNES – rolling sand, boost launchers, half-pipe bowls and stepped mesas.
  dunes: [
    {
      name: 'HEAT SHIMMER', targetScore: 9,
      plan: { seed: 4201, runway: 620, steps: [
        ['rollers', 0.3], ['bowl', 0.25], ['launcher', 0.3], ['gems', 5], ['kicker', 0.35], ['bowl', 0.3],
        ['arch', 6], ['rollers', 0.35], ['bigAir', 0.2], ['drop', 0.35],
      ] },
    },
    {
      name: 'SAND RIPPLES', targetScore: 12,
      plan: { seed: 14202, runway: 600, steps: [
        ['rollers', 0.35], ['stairs', 0.1], ['launcher', 0.35], ['gems', 6], ['rollers', 0.4], ['bowl', 0.35],
        ['stairs', 0.15], ['arch', 6], ['bigAir', 0.25], ['kicker', 0.4], ['launcher', 0.4],
      ] },
    },
    {
      name: 'MIRAGE BOWL', targetScore: 14,
      plan: { seed: 2203, runway: 600, steps: [
        ['bowl', 0.4], ['rollers', 0.4], ['launcher', 0.4], ['gems', 6], ['bowl', 0.45], ['stairs', 0.2],
        ['bigAir', 0.3], ['arch', 6], ['bowl', 0.5], ['kicker', 0.45], ['launcher', 0.45],
      ] },
    },
    {
      name: 'DUNE LADDER', targetScore: 14,
      plan: { seed: 13204, runway: 600, steps: [
        ['stairs', 0.25], ['rollers', 0.45], ['launcher', 0.45], ['gems', 6], ['stairs', 0.3], ['bowl', 0.5],
        ['bigAir', 0.65], ['arch', 6], ['stairs', 0.3], ['kicker', 0.45], ['launcher', 0.5],
      ] },
    },
    {
      name: 'SUN ANVIL', targetScore: 12,
      plan: { seed: 1205, runway: 600, steps: [
        ['launcher', 0.5], ['valley', 0.45], ['rollers', 0.5], ['gems', 6], ['bowl', 0.55], ['bigAir', 0.1],
        ['stairs', 0.35], ['arch', 7], ['valley', 0.5], ['kicker', 0.5], ['bigAir', 0.8],
      ] },
    },
    {
      name: 'SCARAB RUN', targetScore: 18,
      plan: { seed: 1206, runway: 600, steps: [
        ['rollers', 0.55], ['launcher', 0.55], ['bowl', 0.6], ['gems', 6], ['stairs', 0.4], ['loop', 0.5],
        ['bigAir', 0.25], ['kicker', 0.55], ['arch', 7], ['valley', 0.55], ['bigAir', 0.85], ['bowl', 0.6],
      ] },
    },
    {
      name: 'CANYON THROAT', targetScore: 18,
      plan: { seed: 9207, runway: 600, steps: [
        ['valley', 0.6], ['stairs', 0.45], ['launcher', 0.6], ['gems', 7], ['bowl', 0.6], ['bigAir', 0.3],
        ['valley', 0.6], ['arch', 7], ['rollers', 0.6], ['kicker', 0.6], ['stairs', 0.45], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'DUNE MONARCH', targetScore: 20,
      plan: { seed: 14208, runway: 650, steps: [
        ['launcher', 0.65], ['bowl', 0.65], ['stairs', 0.5], ['gems', 7], ['bigAir', 0.65], ['rollers', 0.65],
        ['valley', 0.65], ['loop', 0.6], ['arch', 7], ['launcher', 0.7], ['stairs', 0.5], ['bowl', 0.7],
        ['bigAir', 1],
      ] },
    },
  ],

  // METRO – boost lanes up the overpasses, loops, and mine ceilings over the ramps.
  metro: [
    {
      name: 'NEON ALLEY', targetScore: 24,
      plan: { seed: 8301, runway: 620, steps: [
        ['boostClimb', 0.4], ['rollers', 0.4], ['loop', 0.4], ['gems', 6], ['kicker', 0.45],
        ['launcher', 0.45], ['boostClimb', 0.45], ['arch', 6], ['bigAir', 0.25], ['loop', 0.45],
        ['drop', 0.45], ['launcher', 0.5],
      ] },
    },
    {
      name: 'SIGNAL BOX', targetScore: 24,
      plan: { seed: 9302, runway: 600, steps: [
        ['boostClimb', 0.45], ['mineCeiling', 0.3], ['kicker', 0.5], ['gems', 6], ['loop', 0.5],
        ['launcher', 0.5], ['mineCeiling', 0.35], ['arch', 6], ['boostClimb', 0.5], ['bigAir', 0.3],
        ['rollers', 0.5], ['drop', 0.5], ['launcher', 0.5],
      ] },
    },
    {
      name: 'RAIL YARD', targetScore: 20,
      plan: { seed: 7303, runway: 600, steps: [
        ['loop', 0.5], ['boostClimb', 0.5], ['stairs', 0.4], ['gems', 6], ['mineCeiling', 0.4],
        ['bigAir', 0.2], ['loop', 0.5], ['arch', 7], ['valley', 0.5], ['boostClimb', 0.55],
        ['mineCeiling', 0.45], ['bigAir', 0.75],
      ] },
    },
    {
      name: 'STEEL FLYOVER', targetScore: 28,
      plan: { seed: 6304, runway: 600, steps: [
        ['boostClimb', 0.55], ['launcher', 0.55], ['mineCeiling', 0.5], ['gems', 7], ['loop', 0.55],
        ['bigAir', 0.65], ['boostClimb', 0.6], ['arch', 7], ['mineCeiling', 0.55], ['bowl', 0.55],
        ['loop', 0.6], ['launcher', 0.6], ['bigAir', 0.8],
      ] },
    },
    {
      name: 'SPARK DISTRICT', targetScore: 29,
      plan: { seed: 5305, runway: 600, steps: [
        ['mineCeiling', 0.6], ['boostClimb', 0.6], ['loop', 0.6], ['gems', 7], ['valley', 0.6],
        ['bigAir', 0.25], ['mineCeiling', 0.6], ['arch', 7], ['kicker', 0.65], ['loop', 0.6],
        ['launcher', 0.6], ['boostClimb', 0.65], ['bigAir', 0.85],
      ] },
    },
    {
      name: 'MIDNIGHT LOOP', targetScore: 32,
      plan: { seed: 3306, runway: 600, steps: [
        ['loop', 0.6], ['boostClimb', 0.65], ['loop', 0.65], ['gems', 7], ['mineCeiling', 0.65],
        ['bigAir', 0.3], ['loop', 0.65], ['arch', 7], ['kicker', 0.7], ['mineCeiling', 0.65],
        ['boostClimb', 0.7], ['loop', 0.7], ['launcher', 0.7], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'LIVE CIRCUIT', targetScore: 30,
      plan: { seed: 5307, runway: 600, steps: [
        ['mineCeiling', 0.7], ['boostClimb', 0.7], ['launcher', 0.7], ['gems', 7], ['loop', 0.7],
        ['mineCeiling', 0.75], ['bigAir', 0.65], ['valley', 0.7], ['arch', 7], ['bigAir', 0.25],
        ['mineCeiling', 0.75], ['bowl', 0.7], ['boostClimb', 0.75], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'SKYLINE RIOT', targetScore: 32,
      plan: { seed: 13308, runway: 650, steps: [
        ['boostClimb', 0.75], ['loop', 0.75], ['mineCeiling', 0.8], ['gems', 7], ['launcher', 0.75],
        ['bigAir', 0.75], ['valley', 0.75], ['mineCeiling', 0.8], ['arch', 8], ['bigAir', 0.3], ['loop', 0.8],
        ['kicker', 0.75], ['boostClimb', 0.8], ['mineCeiling', 0.85], ['bigAir', 1],
      ] },
    },
  ],

  // NEBULA – sky rails, mine gaps and everything combined.
  nebula: [
    {
      name: 'STAR DRIFT', targetScore: 19,
      plan: { seed: 7401, runway: 620, steps: [
        ['skyLoop', 0.6], ['rollers', 0.6], ['launcher', 0.6], ['gems', 6], ['mineGap', 0.2],
        ['bigAir', 0.25], ['skyLoop', 0.6], ['arch', 7], ['kicker', 0.6], ['boostClimb', 0.6], ['loop', 0.6],
        ['mineGap', 0.25], ['bigAir', 0.8],
      ] },
    },
    {
      name: 'GRAVITY WELL', targetScore: 23,
      plan: { seed: 1402, runway: 600, steps: [
        ['launcher', 0.65], ['skyLoop', 0.65], ['valley', 0.65], ['gems', 7], ['mineGap', 0.25],
        ['bowl', 0.65], ['bigAir', 0.3], ['mineCeiling', 0.65], ['skyLoop', 0.65], ['arch', 7],
        ['kicker', 0.65], ['mineGap', 0.3], ['loop', 0.65], ['bigAir', 0.85],
      ] },
    },
    {
      name: 'COMET TAIL', targetScore: 23,
      plan: { seed: 16403, runway: 600, steps: [
        ['skyLoop', 0.7], ['mineGap', 0.3], ['launcher', 0.7], ['gems', 7], ['stairs', 0.55],
        ['bigAir', 0.65], ['skyLoop', 0.7], ['mineCeiling', 0.7], ['arch', 7], ['valley', 0.7], ['loop', 0.7],
        ['mineGap', 0.3], ['kicker', 0.7], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'VOID WALTZ', targetScore: 24,
      plan: { seed: 20404, runway: 600, steps: [
        ['launcher', 0.75], ['skyLoop', 0.75], ['mineCeiling', 0.75], ['gems', 7], ['mineGap', 0.3],
        ['bigAir', 0.2], ['valley', 0.75], ['skyLoop', 0.75], ['arch', 8], ['loop', 0.75], ['bowl', 0.75],
        ['mineGap', 0.35], ['boostClimb', 0.75], ['skyLoop', 0.75], ['bigAir', 1],
      ] },
    },
    {
      name: 'PULSAR GATE', targetScore: 24,
      plan: { seed: 2405, runway: 600, steps: [
        ['mineGap', 0.3], ['skyLoop', 0.8], ['launcher', 0.8], ['gems', 7], ['mineCeiling', 0.8],
        ['bigAir', 0.3], ['skyLoop', 0.8], ['arch', 8], ['valley', 0.8], ['bigAir', 0.2], ['mineGap', 0.35],
        ['loop', 0.8], ['kicker', 0.8], ['mineCeiling', 0.8], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'QUASAR HEART', targetScore: 30,
      plan: { seed: 4406, runway: 600, steps: [
        ['skyLoop', 0.85], ['mineCeiling', 0.85], ['launcher', 0.85], ['gems', 7], ['mineGap', 0.35],
        ['bigAir', 0.65], ['valley', 0.85], ['skyLoop', 0.85], ['arch', 8], ['bigAir', 0.25], ['loop', 0.85],
        ['mineGap', 0.35], ['bowl', 0.85], ['skyLoop', 0.85], ['mineCeiling', 0.85], ['bigAir', 1],
      ] },
    },
    {
      name: 'NOVA BLOOM', targetScore: 27,
      plan: { seed: 2407, runway: 600, steps: [
        ['launcher', 0.9], ['skyLoop', 0.9], ['mineGap', 0.35], ['gems', 8], ['bigAir', 0.75],
        ['valley', 0.9], ['mineCeiling', 0.9], ['skyLoop', 0.9], ['arch', 8], ['bigAir', 0.3], ['loop', 0.9],
        ['kicker', 0.9], ['mineGap', 0.4], ['skyLoop', 0.9], ['mineCeiling', 0.9], ['bigAir', 0.9],
      ] },
    },
    {
      name: 'LAST ORBIT', targetScore: 29,
      plan: { seed: 2408, runway: 650, steps: [
        ['skyLoop', 0.95], ['launcher', 0.95], ['mineCeiling', 0.95], ['gems', 8], ['mineGap', 0.4],
        ['bigAir', 0.8], ['valley', 0.95], ['skyLoop', 1], ['arch', 8], ['loop', 1], ['bigAir', 0.2],
        ['mineCeiling', 1], ['kicker', 1], ['bowl', 1], ['mineGap', 0.4], ['skyLoop', 1], ['bigAir', 1],
      ] },
    },
  ],
};

/** The plan behind every level, by id (used by validation and tooling). */
export const LEVEL_PLANS: Readonly<Record<string, LevelPlan>> = Object.fromEntries(
  WORLD_ORDER.flatMap((world) => CATALOG[world].map((e, i) => [`${world}-${i + 1}`, e.plan] as const)),
);

export const LEVELS: LevelDef[] = WORLD_ORDER.flatMap((world) =>
  CATALOG[world].map((e, i): LevelDef => ({
    id: `${world}-${i + 1}`,
    world,
    index: i + 1,
    name: e.name,
    targetScore: e.targetScore,
    build: buildFromPlan(e.plan),
  })),
);

const BY_ID = new Map(LEVELS.map((l) => [l.id, l]));

export function levelById(id: string): LevelDef | undefined {
  return BY_ID.get(id);
}

export function levelsForWorld(world: WorldId): LevelDef[] {
  return LEVELS.filter((l) => l.world === world);
}

/** The level after `id` in catalogue order (crossing into the next world), or null at the end. */
export function nextLevel(id: string): LevelDef | null {
  const i = LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < LEVELS.length ? LEVELS[i + 1] : null;
}
