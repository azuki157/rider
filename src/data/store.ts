// Persistent player profile. A tiny external store (no React state in the game loop): screens read
// it with useSyncExternalStore, gameplay code reads/writes it imperatively. Saved to AsyncStorage
// with a short debounce; the save format is versioned and merged over defaults so new fields can
// be added without wiping progress.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { BikeId, TrailId } from './bikes';
import type { WorldId } from '../render/themes';

export interface LevelRecord {
  /** 0..3 */
  stars: number;
  best: number;
  /** most gems picked up in a single run of the level */
  gems: number;
  done: boolean;
}

export interface MissionSlot {
  /** template id */
  t: string;
  target: number;
  progress: number;
  done: boolean;
}

export interface LifetimeStats {
  runs: number;
  flips: number;
  perfects: number;
  gems: number;
  loops: number;
  /** world units */
  distance: number;
  crashes: number;
  bestJumpFlips: number;
  levelsDone: number;
  playTime: number;
  overdrives: number;
  closeCalls: number;
}

export interface Settings {
  sfx: boolean;
  music: boolean;
  haptics: boolean;
  quality: 'high' | 'low';
}

export interface SaveData {
  v: 1;
  gems: number;
  bestEndless: Record<WorldId, number>;
  bestDistance: number;
  ownedBikes: BikeId[];
  bike: BikeId;
  ownedTrails: TrailId[];
  trail: TrailId;
  /** world selected on the home screen */
  world: WorldId;
  levels: Record<string, LevelRecord>;
  missions: { rank: number; slots: MissionSlot[]; seed: number };
  stats: LifetimeStats;
  settings: Settings;
  tutorialDone: boolean;
  /** epoch ms of the last free gift */
  lastGift: number;
  /** ids of unlock notifications already shown */
  seenUnlocks: string[];
}

export function defaultSave(): SaveData {
  return {
    v: 1,
    gems: 0,
    bestEndless: { aurora: 0, dunes: 0, metro: 0, nebula: 0 },
    bestDistance: 0,
    ownedBikes: ['volt'],
    bike: 'volt',
    ownedTrails: ['stream'],
    trail: 'stream',
    world: 'aurora',
    levels: {},
    missions: { rank: 1, slots: [], seed: 1 },
    stats: {
      runs: 0, flips: 0, perfects: 0, gems: 0, loops: 0, distance: 0, crashes: 0,
      bestJumpFlips: 0, levelsDone: 0, playTime: 0, overdrives: 0, closeCalls: 0,
    },
    settings: { sfx: true, music: true, haptics: true, quality: 'high' },
    tutorialDone: false,
    lastGift: 0,
    seenUnlocks: [],
  };
}

const KEY = 'voltline.save.v1';

let state: SaveData = defaultSave();
let hydrated = false;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  for (const l of listeners) l();
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {
      // storage full / unavailable: keep playing, try again on the next change
    });
  }, 250);
}

/** Deep-merge saved data over defaults (keeps new default fields, drops unknown types). */
function merge<T>(base: T, saved: unknown): T {
  if (saved === undefined || saved === null) return base;
  if (Array.isArray(base)) return (Array.isArray(saved) ? saved : base) as T;
  if (typeof base === 'object' && base !== null) {
    if (typeof saved !== 'object' || Array.isArray(saved)) return base;
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    const s = saved as Record<string, unknown>;
    for (const k of Object.keys(s)) {
      out[k] = k in out ? merge(out[k], s[k]) : s[k];
    }
    return out as T;
  }
  return (typeof saved === typeof base ? saved : base) as T;
}

export const store = {
  get(): SaveData {
    return state;
  },
  isHydrated(): boolean {
    return hydrated;
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Apply a change. The callback mutates a fresh copy; subscribers see a new object. */
  update(fn: (draft: SaveData) => void): void {
    const draft = JSON.parse(JSON.stringify(state)) as SaveData;
    fn(draft);
    state = draft;
    scheduleSave();
    emit();
  },
  async hydrate(): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) state = merge(defaultSave(), JSON.parse(raw));
    } catch {
      state = defaultSave();
    }
    hydrated = true;
    emit();
  },
  /** Flush pending writes now (app going to background). */
  flush(): void {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
  },
  reset(): void {
    const keepSettings = state.settings;
    state = defaultSave();
    state.settings = keepSettings;
    scheduleSave();
    emit();
  },
};

/** Subscribe a component to (a slice of) the save. */
export function useSave<T>(select: (s: SaveData) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(state), () => select(state));
}

/** Convenience: total stars over all levels. */
export function totalStars(s: SaveData): number {
  let n = 0;
  for (const k in s.levels) n += s.levels[k].stars;
  return n;
}
