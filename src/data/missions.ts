// Missions: three active objectives at a time. Clearing all three raises the rider's rank and
// deals a fresh set. Targets scale with rank. Progress is evaluated from run results.

import type { RunResult } from '../game/session';
import type { MissionSlot, SaveData } from './store';
import { totalStars } from './store';
import { Rng } from '../engine/math';

export type MissionScope = 'run' | 'total' | 'state';

export interface MissionTemplate {
  id: string;
  scope: MissionScope;
  /** minimum rank before it can be dealt */
  minRank: number;
  target(rank: number): number;
  /** text with {n} placeholder */
  label: string;
  /** value contributed by one run (run: compared against target, total: added) */
  value(r: RunResult, s: SaveData): number;
  reward(rank: number): number;
}

const M = 1 / 30; // world units -> metres

export const MISSION_TEMPLATES: MissionTemplate[] = [
  { id: 'flips_run', scope: 'run', minRank: 1, label: 'Land {n} flips in one run',
    target: (r) => 2 + r * 2, value: (x) => x.flips, reward: (r) => 40 + r * 10 },
  { id: 'perfects_run', scope: 'run', minRank: 1, label: 'Land {n} perfect landings in one run',
    target: (r) => 1 + r, value: (x) => x.perfects, reward: (r) => 40 + r * 10 },
  { id: 'gems_run', scope: 'run', minRank: 1, label: 'Collect {n} gems in one run',
    target: (r) => 10 + r * 8, value: (x) => x.gems, reward: (r) => 35 + r * 10 },
  { id: 'distance_run', scope: 'run', minRank: 1, label: 'Ride {n} m in one endless run',
    target: (r) => 300 + r * 250, value: (x) => (x.mode === 'endless' ? Math.floor(x.distance * M) : 0),
    reward: (r) => 40 + r * 12 },
  { id: 'score_run', scope: 'run', minRank: 2, label: 'Score {n} in one endless run',
    target: (r) => 10 + r * 8, value: (x) => (x.mode === 'endless' ? x.score : 0), reward: (r) => 50 + r * 12 },
  { id: 'double_flip', scope: 'run', minRank: 2, label: 'Land a double flip',
    target: () => 2, value: (x) => x.bestJumpFlips, reward: (r) => 60 + r * 10 },
  { id: 'triple_flip', scope: 'run', minRank: 5, label: 'Land a triple flip',
    target: () => 3, value: (x) => x.bestJumpFlips, reward: (r) => 90 + r * 12 },
  { id: 'air_time', scope: 'run', minRank: 3, label: 'Stay airborne {n} s in one jump',
    target: (r) => Math.min(3, 1 + r * 0.25), value: (x) => Math.floor(x.maxAirTime * 4) / 4, reward: (r) => 50 + r * 10 },
  { id: 'overdrive_run', scope: 'run', minRank: 2, label: 'Trigger OVERDRIVE {n} times in one run',
    target: (r) => Math.min(4, 1 + Math.floor(r / 3)), value: (x) => x.overdrives, reward: (r) => 60 + r * 12 },
  { id: 'close_total', scope: 'total', minRank: 3, label: 'Graze {n} plasma mines',
    target: (r) => 3 + r, value: (x) => x.closeCalls, reward: (r) => 55 + r * 10 },
  { id: 'flips_total', scope: 'total', minRank: 1, label: 'Land {n} flips in total',
    target: (r) => 10 + r * 10, value: (x) => x.flips, reward: (r) => 50 + r * 10 },
  { id: 'loops_total', scope: 'total', minRank: 2, label: 'Ride through {n} loops',
    target: (r) => 2 + r, value: (x) => x.loops, reward: (r) => 45 + r * 10 },
  { id: 'gems_total', scope: 'total', minRank: 1, label: 'Collect {n} gems in total',
    target: (r) => 60 + r * 40, value: (x) => x.gems, reward: (r) => 45 + r * 10 },
  { id: 'perfects_total', scope: 'total', minRank: 3, label: 'Land {n} perfect landings in total',
    target: (r) => 8 + r * 4, value: (x) => x.perfects, reward: (r) => 55 + r * 10 },
  { id: 'stars', scope: 'state', minRank: 1, label: 'Own {n} level stars',
    target: (r) => 3 + r * 4, value: (_x, s) => totalStars(s), reward: (r) => 50 + r * 12 },
];

export function templateById(id: string): MissionTemplate | undefined {
  return MISSION_TEMPLATES.find((t) => t.id === id);
}

export function missionText(slot: MissionSlot): string {
  const t = templateById(slot.t);
  if (!t) return '';
  return t.label.replace('{n}', formatNum(slot.target));
}

export function missionReward(slot: MissionSlot, rank: number): number {
  return templateById(slot.t)?.reward(rank) ?? 0;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

/** Deal three distinct missions for a rank. */
export function dealMissions(rank: number, seed: number, s?: SaveData): MissionSlot[] {
  const rng = new Rng(seed * 7919 + rank * 104729);
  const pool = MISSION_TEMPLATES.filter((t) => t.minRank <= rank);
  const out: MissionSlot[] = [];
  const used = new Set<string>();
  // avoid two missions about the same thing (e.g. double + triple flip)
  const family = (id: string) => id.split('_')[0];
  const families = new Set<string>();
  let guard = 0;
  while (out.length < 3 && guard++ < 200) {
    const t = rng.pick(pool);
    if (used.has(t.id) || families.has(family(t.id))) continue;
    const target = t.target(rank);
    // skip state missions that are already complete
    if (t.scope === 'state' && s && t.value({} as RunResult, s) >= target) continue;
    used.add(t.id);
    families.add(family(t.id));
    out.push({ t: t.id, target, progress: 0, done: false });
  }
  return out;
}

export function rankReward(rank: number): number {
  return 100 + rank * 25;
}

export function rankTitle(rank: number): string {
  const titles = ['ROOKIE', 'STREET', 'SPARK', 'CHARGER', 'VOLTAGE', 'SURGE', 'TEMPEST', 'ION STORM', 'LIGHTNING', 'LEGEND'];
  return titles[Math.min(titles.length - 1, Math.floor((rank - 1) / 2))];
}
