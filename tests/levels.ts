// Headless validation of the handcrafted level catalogue. Run: npx tsx tests/levels.ts
//
// Every level is driven by the autopilot, which only uses the player's single input:
//  * careful  – smart throttle, no tricks                → MUST finish
//  * cruise   – never holds on the ground, no tricks     → MUST finish (every gap clears at cruise)
//  * greedy1 / greedy2 – smart throttle, 1 or 2 extra flips per jump when air time allows
//  * throttle – always holds on the ground, no tricks    (info)
//  * lag      – careful / cruise / greedy1 / throttle with their input delayed by 2–8 frames
//               (17–67 ms), a rough stand-in for human timing                       (info)
// The 3-star targetScore MUST NOT exceed the best score of a greedy bot that finished the level.
// It is authored as ≈ 0.9 × that score, kept above the careful bot's score ("sugg" column):
// re-tune from that column if the scoring rules change.
import { World } from '../src/engine/world';
import { StaticSource } from '../src/engine/sources';
import { Bot, simulate, type BotOptions, type SimResult } from '../src/engine/bot';
import { LEVELS, LEVEL_PLANS, levelById, levelsForWorld, nextLevel } from '../src/data/levelCatalog';
import { WORLD_ORDER } from '../src/render/themes';
import type { LevelDef } from '../src/data/levels';

const MAX_TIME = 240;

const BOTS: Record<string, Partial<BotOptions>> = {
  careful: { greed: 0, ground: 'smart' },
  cruise: { greed: 0, ground: 'cruise' },
  greedy1: { greed: 1, ground: 'smart' },
  greedy2: { greed: 2, ground: 'smart' },
  throttle: { greed: 0, ground: 'max' },
};
const LAG_BOTS = ['careful', 'cruise', 'greedy1', 'throttle'];
const LAGS = [2, 4, 6, 8];

/** The same autopilot, but every decision reaches the bike `lag` steps late. */
class LaggedBot extends Bot {
  private queue: boolean[] = [];
  constructor(opts: Partial<BotOptions>, private readonly lag: number) {
    super(opts);
  }
  override decide(w: World, dt: number): boolean {
    this.queue.push(super.decide(w, dt));
    return this.queue.length > this.lag ? this.queue.shift()! : false;
  }
}

const problems: string[] = [];
const warnings: string[] = [];
const fail = (msg: string) => problems.push(msg);
/** Suggested 3-star target: ≈ 0.9 × the best greedy score, but above what a careful run scores. */
const suggest = (best: number, careful: number) => Math.min(best, Math.max(Math.floor(0.9 * best), careful + 1));

// ------------------------------------------------------------------ catalogue structure
{
  if (LEVELS.length !== 32) fail(`expected 32 levels, got ${LEVELS.length}`);
  const ids = new Set<string>();
  WORLD_ORDER.forEach((world, wi) => {
    const ls = levelsForWorld(world);
    if (ls.length !== 8) fail(`${world}: expected 8 levels, got ${ls.length}`);
    ls.forEach((l, i) => {
      if (l.index !== i + 1) fail(`${l.id}: index ${l.index} out of order`);
      if (l.id !== `${world}-${i + 1}`) fail(`${l.id}: unexpected id`);
      if (LEVELS[wi * 8 + i] !== l) fail(`${l.id}: not in WORLD_ORDER position`);
    });
  });
  LEVELS.forEach((l, i) => {
    if (ids.has(l.id)) fail(`duplicate id ${l.id}`);
    ids.add(l.id);
    if (levelById(l.id) !== l) fail(`levelById(${l.id}) mismatch`);
    if (nextLevel(l.id) !== (LEVELS[i + 1] ?? null)) fail(`nextLevel(${l.id}) mismatch`);
    if (!/^[A-Z0-9 '-]+$/.test(l.name) || l.name.length > 14) fail(`${l.id}: bad name "${l.name}"`);
    if (!(l.targetScore > 0)) fail(`${l.id}: targetScore must be > 0`);
  });
  if (new Set(LEVELS.map((l) => l.name)).size !== LEVELS.length) fail('level names are not unique');
  if (levelById('nope') !== undefined || nextLevel('nebula-8') !== null) fail('lookup edge cases');
}

// ------------------------------------------------------------------ simulations
interface Row {
  level: LevelDef;
  gates: number;
  length: number;
  gems: number;
  gemsReached: number;
  runs: Record<string, SimResult>;
  best: number;
  lagOk: number;
  lagTotal: number;
  lagFails: string[];
}

const rows: Row[] = [];
for (const level of LEVELS) {
  const probe = new World(new StaticSource(level.build));
  const finish = probe.ents.finish;
  if (!finish) {
    fail(`${level.id}: no finish line`);
    continue;
  }
  const reached: boolean[] = probe.ents.gems.map(() => false);
  const runs: Record<string, SimResult> = {};
  for (const [k, opts] of Object.entries(BOTS)) {
    const w = new World(new StaticSource(level.build));
    runs[k] = simulate(w, new Bot(opts), MAX_TIME);
    w.ents.gems.forEach((g, i) => {
      if (g.taken) reached[i] = true;
    });
  }
  const lagFails: string[] = [];
  for (const k of LAG_BOTS) {
    for (const lag of LAGS) {
      const r = simulate(new World(new StaticSource(level.build)), new LaggedBot(BOTS[k], lag), MAX_TIME);
      if (r.outcome !== 'finish') lagFails.push(`${k}+${lag}`);
    }
  }

  const gates = probe.ents.gates.length;
  const greedyFinished = [runs.greedy1, runs.greedy2].filter((r) => r.outcome === 'finish');
  const best = greedyFinished.length ? Math.max(...greedyFinished.map((r) => r.score)) : -1;
  const row: Row = {
    level,
    gates,
    length: finish.x,
    gems: probe.ents.gems.length,
    gemsReached: reached.filter(Boolean).length,
    runs,
    best,
    lagOk: LAG_BOTS.length * LAGS.length - lagFails.length,
    lagTotal: LAG_BOTS.length * LAGS.length,
    lagFails,
  };
  rows.push(row);

  const where = (r: SimResult) => `${r.outcome}${r.reason ? ' (' + r.reason + ')' : ''} at x=${r.x.toFixed(0)}`;
  if (runs.careful.outcome !== 'finish') fail(`${level.id}: careful bot did not finish – ${where(runs.careful)}`);
  if (runs.cruise.outcome !== 'finish') fail(`${level.id}: cruise bot did not finish – ${where(runs.cruise)}`);
  if (best < 0) fail(`${level.id}: no greedy bot finished, targetScore unproven`);
  else if (level.targetScore > best) fail(`${level.id}: targetScore ${level.targetScore} > best greedy score ${best}`);
  if (level.targetScore <= runs.careful.score) {
    warnings.push(`${level.id}: target ${level.targetScore} is reached without tricks (careful ${runs.careful.score})`);
  }
  if (best > 0 && level.targetScore < 0.8 * best) {
    warnings.push(`${level.id}: target ${level.targetScore} is below 80% of best ${best} (suggest ${suggest(best, runs.careful.score)})`);
  }
  if (lagFails.length) warnings.push(`${level.id}: lagged bots crashed: ${lagFails.join(' ')}`);
}

// ------------------------------------------------------------------ report
const pad = (s: string | number, n: number) => String(s).padEnd(n);
const lpad = (s: string | number, n: number) => String(s).padStart(n);
const res = (r: SimResult) => (r.outcome === 'finish' ? `${r.score}` : `✗${r.reason ?? r.outcome}`);

console.log(
  pad('id', 10) + pad('name', 15) + lpad('sec', 4) + lpad('length', 7) + lpad('gems', 8) + '  ' +
    lpad('careful', 8) + lpad('cruise', 8) + lpad('thrtl', 8) + lpad('g1', 6) + lpad('g2', 6) +
    lpad('best', 6) + lpad('target', 7) + lpad('%best', 6) + lpad('sugg', 6) + lpad('lag', 7) + lpad('time', 6),
);
for (const row of rows) {
  const { level, runs } = row;
  const pct = row.best > 0 ? Math.round((100 * level.targetScore) / row.best) : 0;
  console.log(
    pad(level.id, 10) + pad(level.name, 15) + lpad(row.gates, 4) + lpad(row.length.toFixed(0), 7) +
      lpad(`${row.gemsReached}/${row.gems}`, 8) + '  ' +
      lpad(res(runs.careful), 8) + lpad(res(runs.cruise), 8) + lpad(res(runs.throttle), 8) +
      lpad(res(runs.greedy1), 6) + lpad(res(runs.greedy2), 6) + lpad(row.best, 6) + lpad(level.targetScore, 7) +
      lpad(pct, 6) + lpad(row.best > 0 ? suggest(row.best, runs.careful.score) : '-', 6) + lpad(`${row.lagOk}/${row.lagTotal}`, 7) +
      lpad(runs.careful.time.toFixed(0) + 's', 6),
  );
}
console.log(
  '\nsec = gated sections; gems = reached by at least one bot / total; careful..g2 = score (✗ = crash);\n' +
    'best = best finishing greedy score; sugg = min(best, max(floor(0.9 · best), careful + 1));\n' +
    'lag = finishes with 2–8 frames of input delay; time = careful bot run time.',
);

console.log('\ngreedy2 runs and layouts:');
for (const row of rows) {
  const r = row.runs.greedy2;
  const steps = LEVEL_PLANS[row.level.id].steps.filter(([k]) => k !== 'gems' && k !== 'arch');
  console.log(
    `  ${pad(row.level.id, 10)} flips=${lpad(r.flips, 2)} perfect=${lpad(r.perfects, 2)} loops=${r.loops} ` +
      `gems=${lpad(r.gems, 2)}  ${steps.map(([k, d]) => `${k}:${d}`).join(' ')}`,
  );
}

if (warnings.length) {
  console.log(`\n${warnings.length} note(s):`);
  for (const w of warnings) console.log('  note ' + w);
}
if (problems.length) {
  console.log(`\n${problems.length} PROBLEM(S):`);
  for (const p of problems) console.log('  FAIL ' + p);
  process.exit(1);
}
console.log('\nall level checks passed');
