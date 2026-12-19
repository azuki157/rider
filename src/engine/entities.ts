// Gameplay entities placed along the track.

import type { Piece } from './track';

export interface Gem {
  x: number;
  y: number;
  taken: boolean;
  /** time since taken (for the pickup animation) */
  takenT: number;
  phase: number;
}

export interface BoostPad {
  piece: Piece;
  s0: number;
  s1: number;
}

export type MineMotion = 'static' | 'bob' | 'sweep' | 'orbit';

export interface Mine {
  /** anchor position */
  ax: number;
  ay: number;
  r: number;
  motion: MineMotion;
  amp: number;
  freq: number;
  phase: number;
  /** current position (updated each step) */
  x: number;
  y: number;
  /** the bike came close this pass (close-call bonus once it is cleared) */
  near?: boolean;
  /** close-call bonus already awarded */
  grazed?: boolean;
}

export interface Gate {
  x: number;
  passed: boolean;
}

export interface Finish {
  x: number;
  y: number;
}

export interface EntitySet {
  gems: Gem[];
  boosts: BoostPad[];
  mines: Mine[];
  gates: Gate[];
  finish: Finish | null;
}

export function emptyEntities(): EntitySet {
  return { gems: [], boosts: [], mines: [], gates: [], finish: null };
}

export function updateMine(m: Mine, time: number): void {
  const w = time * m.freq * Math.PI * 2 + m.phase;
  switch (m.motion) {
    case 'static':
      m.x = m.ax;
      m.y = m.ay;
      break;
    case 'bob':
      m.x = m.ax;
      m.y = m.ay + Math.sin(w) * m.amp;
      break;
    case 'sweep':
      m.x = m.ax + Math.sin(w) * m.amp;
      m.y = m.ay;
      break;
    case 'orbit':
      m.x = m.ax + Math.cos(w) * m.amp;
      m.y = m.ay + Math.sin(w) * m.amp;
      break;
  }
}
