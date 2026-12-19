// Track sources: the endless generator and fixed (handcrafted) levels.

import { TrackBuilder } from './builder';
import { Rng, clamp } from './math';
import { SECTIONS, type SectionName } from './chunks';
import type { TrackSource, World } from './world';

interface Weighted {
  name: SectionName;
  /** weight as a function of difficulty */
  w: (d: number) => number;
  /** minimum difficulty before it can appear */
  min: number;
}

const POOL: Weighted[] = [
  { name: 'runway', w: (d) => 1.2 - d, min: 0 },
  { name: 'rollers', w: () => 1.0, min: 0 },
  { name: 'kicker', w: () => 1.4, min: 0 },
  { name: 'drop', w: () => 1.0, min: 0.05 },
  { name: 'launcher', w: (d) => 0.9 + d * 0.6, min: 0.08 },
  { name: 'stairs', w: () => 0.8, min: 0.15 },
  { name: 'loop', w: () => 0.7, min: 0.2 },
  { name: 'valley', w: () => 0.9, min: 0.25 },
  { name: 'bowl', w: () => 0.6, min: 0.3 },
  { name: 'mineCeiling', w: (d) => 0.5 + d, min: 0.35 },
  { name: 'mineGap', w: (d) => 0.4 + d, min: 0.45 },
  { name: 'airLoop', w: (d) => 0.3 + d * 0.6, min: 0.55 },
  { name: 'boostClimb', w: () => 0.7, min: 0.1 },
];

/** Infinite procedurally generated run. Difficulty ramps up with the section count. */
export class EndlessSource implements TrackSource {
  readonly endless = true;
  private b: TrackBuilder;
  private rng: Rng;
  private count = 0;
  private last: SectionName | null = null;
  private secondLast: SectionName | null = null;
  readonly seed: number;
  /** section start positions (for debugging / analytics) */
  log: { x: number; name: SectionName; d: number }[] = [];

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed);
    this.b = new TrackBuilder(0, 0, 0);
    this.b.begin();
    this.b.line(620); // calm start
  }

  difficulty(): number {
    return clamp(this.count / 36, 0, 1);
  }

  private pick(): SectionName {
    const d = this.difficulty();
    // the first few sections are a gentle tutorial
    if (this.count === 0) return 'rollers';
    if (this.count === 1) return 'kicker';
    if (this.count === 2) return 'drop';
    if (this.count === 3) return 'launcher';
    let total = 0;
    const cand: { name: SectionName; w: number }[] = [];
    for (const p of POOL) {
      if (d < p.min) continue;
      if (p.name === this.last) continue;
      let w = Math.max(0.05, p.w(d));
      if (p.name === this.secondLast) w *= 0.4;
      cand.push({ name: p.name, w });
      total += w;
    }
    let x = this.rng.next() * total;
    for (const c of cand) {
      x -= c.w;
      if (x <= 0) return c.name;
    }
    return cand[cand.length - 1].name;
  }

  ensure(world: World, x: number): void {
    const b = this.b;
    while (b.x < x) {
      const name = this.pick();
      b.gate();
      this.log.push({ x: b.x, name, d: this.difficulty() });
      SECTIONS[name](b, this.rng, this.difficulty());
      this.secondLast = this.last;
      this.last = name;
      this.count++;
      this.flush(world);
    }
  }

  /** Move finished pieces/entities from the builder into the world. */
  private flush(world: World) {
    const b = this.b;
    // close the open piece and chain-continue so the ground stays continuous
    b.chain();
    world.addContent(b.pieces, b.ents, b.loops);
    b.pieces = [];
    b.loops = [];
    b.ents = { gems: [], boosts: [], mines: [], gates: [], finish: null };
  }
}

/** A finite track built once (handcrafted levels). */
export class StaticSource implements TrackSource {
  readonly endless = false;
  private built = false;
  constructor(private readonly build: (b: TrackBuilder) => void) {}
  ensure(world: World): void {
    if (this.built) return;
    this.built = true;
    const b = new TrackBuilder(0, 0, 0);
    b.begin();
    this.build(b);
    b.end();
    world.addContent(b.pieces, b.ents, b.loops);
  }
}
