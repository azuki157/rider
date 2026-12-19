// Turns a finished run into progression: currency, records, stars, missions, rank and unlocks.
// Pure bookkeeping on the store; the result screen animates the returned summary.

import type { RunResult } from '../game/session';
import { BIKES, TRAILS, type BikeId, type TrailId } from './bikes';
import { dealMissions, missionReward, rankReward, templateById } from './missions';
import { store, totalStars, type MissionSlot, type SaveData } from './store';
import { WORLD_ORDER, type WorldId } from '../render/themes';
import type { LevelDef } from './levels';

export interface MissionUpdate {
  slot: MissionSlot;
  before: number;
  /** completed during this run */
  completed: boolean;
  reward: number;
}

export interface RunReward {
  gemsCollected: number;
  /** level first clear / star bonus */
  bonus: number;
  missionGems: number;
  rankGems: number;
  totalGems: number;
  newBest: boolean;
  best: number;
  stars: number;
  prevStars: number;
  missions: MissionUpdate[];
  rankUp: number | null;
  /** worlds unlocked by this run */
  unlockedWorlds: WorldId[];
  /** bikes newly unlocked by achievement */
  unlockedBikes: BikeId[];
}

/** Stars needed to open each world. */
export const WORLD_STARS: Record<WorldId, number> = { aurora: 0, dunes: 10, metro: 26, nebula: 44 };

export function worldUnlocked(s: SaveData, w: WorldId): boolean {
  return totalStars(s) >= WORLD_STARS[w];
}

export function levelUnlocked(s: SaveData, l: LevelDef): boolean {
  if (!worldUnlocked(s, l.world)) return false;
  if (l.index === 1) return true;
  return !!s.levels[`${l.world}-${l.index - 1}`]?.done;
}

export function starsFor(level: LevelDef, r: RunResult): number {
  if (!r.finished) return 0;
  let n = 1;
  if (r.score >= Math.round(level.targetScore * 0.5)) n++;
  if (r.score >= level.targetScore) n++;
  return n;
}

export function ensureMissions(): void {
  const s = store.get();
  if (s.missions.slots.length === 3) return;
  store.update((d) => {
    d.missions.slots = dealMissions(d.missions.rank, d.missions.seed, d);
  });
}

export function applyRun(r: RunResult, level?: LevelDef): RunReward {
  const before = store.get();
  const out: RunReward = {
    gemsCollected: r.gems, bonus: 0, missionGems: 0, rankGems: 0, totalGems: 0,
    newBest: false, best: 0, stars: 0, prevStars: 0, missions: [], rankUp: null,
    unlockedWorlds: [], unlockedBikes: [],
  };
  const worldsBefore = WORLD_ORDER.filter((w) => worldUnlocked(before, w));

  store.update((d) => {
    // lifetime stats
    const st = d.stats;
    st.runs++;
    st.flips += r.flips;
    st.perfects += r.perfects;
    st.gems += r.gems;
    st.loops += r.loops;
    st.distance += r.distance;
    st.playTime += r.time;
    st.overdrives += r.overdrives;
    st.closeCalls += r.closeCalls;
    if (!r.finished) st.crashes++;
    st.bestJumpFlips = Math.max(st.bestJumpFlips, r.bestJumpFlips);

    // records
    if (r.mode === 'endless') {
      const prev = d.bestEndless[r.world] ?? 0;
      out.newBest = r.score > prev && r.score > 0;
      d.bestEndless[r.world] = Math.max(prev, r.score);
      out.best = d.bestEndless[r.world];
      d.bestDistance = Math.max(d.bestDistance, r.distance);
    } else if (r.mode === 'level' && level) {
      const rec = d.levels[level.id] ?? { stars: 0, best: 0, gems: 0, done: false };
      out.prevStars = rec.stars;
      out.stars = starsFor(level, r);
      if (r.finished) {
        if (!rec.done) {
          out.bonus += 20 + level.index * 5;
          st.levelsDone++;
        }
        out.newBest = r.score > rec.best && rec.done;
        rec.done = true;
        rec.best = Math.max(rec.best, r.score);
        rec.gems = Math.max(rec.gems, r.gems);
        if (out.stars > rec.stars) out.bonus += (out.stars - rec.stars) * 10;
        rec.stars = Math.max(rec.stars, out.stars);
      }
      out.best = rec.best;
      d.levels[level.id] = rec;
    }

    // missions
    if (d.missions.slots.length !== 3) d.missions.slots = dealMissions(d.missions.rank, d.missions.seed, d);
    for (const slot of d.missions.slots) {
      const t = templateById(slot.t);
      const prev = slot.progress;
      if (!t || slot.done) {
        out.missions.push({ slot: { ...slot }, before: prev, completed: false, reward: 0 });
        continue;
      }
      const v = t.value(r, d);
      if (t.scope === 'total') slot.progress = Math.min(slot.target, slot.progress + v);
      else slot.progress = Math.min(slot.target, Math.max(slot.progress, v));
      let completed = false;
      let reward = 0;
      if (slot.progress >= slot.target) {
        slot.done = true;
        completed = true;
        reward = missionReward(slot, d.missions.rank);
        out.missionGems += reward;
      }
      out.missions.push({ slot: { ...slot }, before: prev, completed, reward });
    }
    if (d.missions.slots.every((m) => m.done)) {
      out.rankGems = rankReward(d.missions.rank);
      d.missions.rank++;
      d.missions.seed++;
      out.rankUp = d.missions.rank;
      d.missions.slots = dealMissions(d.missions.rank, d.missions.seed, d);
    }

    out.totalGems = r.gems + out.bonus + out.missionGems + out.rankGems;
    d.gems += out.totalGems;

    // achievement unlocks
    for (const b of BIKES) {
      if (!b.unlock || d.ownedBikes.includes(b.id)) continue;
      if (b.unlock.kind === 'levels' && st.levelsDone >= b.unlock.count) {
        d.ownedBikes.push(b.id);
        out.unlockedBikes.push(b.id);
      }
      if (b.unlock.kind === 'rank' && d.missions.rank >= b.unlock.rank) {
        d.ownedBikes.push(b.id);
        out.unlockedBikes.push(b.id);
      }
    }
    if (r.flips > 0) d.tutorialDone = true;
  });

  const after = store.get();
  out.unlockedWorlds = WORLD_ORDER.filter((w) => worldUnlocked(after, w) && !worldsBefore.includes(w));
  return out;
}

export function buyBike(id: BikeId): boolean {
  const s = store.get();
  const b = BIKES.find((x) => x.id === id);
  if (!b || s.ownedBikes.includes(id) || b.unlock || s.gems < b.price) return false;
  store.update((d) => {
    d.gems -= b.price;
    d.ownedBikes.push(id);
    d.bike = id;
  });
  return true;
}

export function buyTrail(id: TrailId): boolean {
  const s = store.get();
  const t = TRAILS.find((x) => x.id === id);
  if (!t || s.ownedTrails.includes(id) || s.gems < t.price) return false;
  store.update((d) => {
    d.gems -= t.price;
    d.ownedTrails.push(id);
    d.trail = id;
  });
  return true;
}

/** Free gift every few hours. */
export const GIFT_COOLDOWN = 4 * 3600 * 1000;

export function giftReady(s: SaveData, now = Date.now()): boolean {
  return now - s.lastGift >= GIFT_COOLDOWN;
}

export function claimGift(now = Date.now()): number {
  const s = store.get();
  if (!giftReady(s, now)) return 0;
  // deterministic but varied amount, grows a little with rank
  const amount = 40 + ((Math.imul(Math.floor(now / 1000), 2654435761) >>> 0) % 5) * 15 + s.missions.rank * 5;
  store.update((d) => {
    d.gems += amount;
    d.lastGift = now;
  });
  return amount;
}
