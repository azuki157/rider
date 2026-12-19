// Decorative props standing on the ground (pure scenery, never collidable): each world has its own
// set of silhouettes with a rim light and small lamps. Placement is deterministic per piece.

import { Skia, type SkPath } from '@shopify/react-native-skia';
import { hash2 } from '../engine/math';
import { samplePiece, newSample, type Piece } from '../engine/track';
import type { WorldId } from './themes';

export interface PropDef {
  path: SkPath;
  /** lamp positions (local, base at 0,0, up = -y) */
  lights: [number, number][];
  /** lamps blink instead of glowing steadily */
  blink?: boolean;
  /** lamps use the accent colour instead of the track colour */
  accentLight?: boolean;
}

export interface PlacedProp {
  x: number;
  y: number;
  /** surface angle (rad) */
  a: number;
  kind: number;
  scale: number;
  flip: boolean;
  seed: number;
}

function P(d: string): SkPath {
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error('bad prop path');
  return p;
}

const sets = new Map<WorldId, PropDef[]>();

export function propSet(world: WorldId): PropDef[] {
  let s = sets.get(world);
  if (s) return s;
  switch (world) {
    case 'aurora':
      s = [
        // frost pine
        { path: P('M -2 0 L -2 -10 L -16 -10 L -4 -24 L -12 -24 L -2 -38 L -8 -38 L 0 -54 L 8 -38 L 2 -38 L 12 -24 L 4 -24 L 16 -10 L 2 -10 L 2 0 Z'), lights: [] },
        // ice crystal cluster
        { path: P('M -18 0 L -14 -22 L -9 0 Z M -10 0 L -3 -44 L 5 0 Z M 3 0 L 12 -28 L 16 0 Z'), lights: [[-3, -40]], accentLight: true },
        // marker cairn with a beacon
        { path: P('M -12 0 C -13 -6 -9 -9 -3 -9 C 4 -9 9 -6 10 0 Z M -7 -9 C -8 -14 -4 -17 0 -17 C 5 -17 7 -13 6 -9 Z M -1 -17 L 1 -17 L 1 -34 L -1 -34 Z'), lights: [[0, -36]], blink: true },
      ];
      break;
    case 'dunes':
      s = [
        // leaning monolith
        { path: P('M -9 0 L -6 -52 L 6 -58 L 9 0 Z'), lights: [[0, -48]] },
        // wind-carved rock
        { path: P('M -22 0 C -24 -10 -16 -18 -6 -16 C 2 -26 16 -24 18 -12 C 24 -8 24 -2 22 0 Z'), lights: [] },
        // solar mast
        { path: P('M -1.5 0 L -1.5 -60 L -14 -66 L -13 -70 L 13 -70 L 14 -66 L 1.5 -60 L 1.5 0 Z M -6 0 L 0 -14 L 6 0 Z'), lights: [[0, -72]], blink: true },
      ];
      break;
    case 'metro':
      s = [
        // street lamp
        { path: P('M -2 0 L -2 -62 C -2 -70 4 -72 14 -70 L 14 -67 C 6 -68 2 -67 2 -62 L 2 0 Z M -6 0 L -6 -4 L 6 -4 L 6 0 Z'), lights: [[14, -66]] },
        // barrier block
        { path: P('M -24 0 L -22 -14 L 22 -14 L 24 0 Z M -16 -14 L -16 -20 L -12 -20 L -12 -14 Z M 12 -14 L 12 -20 L 16 -20 L 16 -14 Z'), lights: [[-14, -21], [14, -21]], blink: true, accentLight: true },
        // neon sign post
        { path: P('M -1.5 0 L -1.5 -40 L -14 -40 L -14 -58 L 16 -58 L 16 -40 L 1.5 -40 L 1.5 0 Z'), lights: [[1, -49]], accentLight: true },
      ];
      break;
    case 'nebula':
    default:
      s = [
        // glowing shard
        { path: P('M -6 0 L -10 -26 L -2 -50 L 6 -30 L 8 0 Z M 6 0 L 14 -18 L 16 0 Z'), lights: [[-2, -40]], accentLight: true },
        // antenna beacon
        { path: P('M -1 0 L -1 -58 L 1 -58 L 1 0 Z M -10 -40 L 10 -40 L 10 -38 L -10 -38 Z M -7 0 L 0 -10 L 7 0 Z'), lights: [[0, -61]], blink: true },
        // spore stalk
        { path: P('M -1.5 0 C -3 -12 2 -22 -2 -34 L 2 -34 C 6 -22 1 -12 1.5 0 Z M -9 -40 C -9 -46 -4 -50 0 -50 C 4 -50 9 -46 9 -40 C 9 -35 4 -32 0 -32 C -4 -32 -9 -35 -9 -40 Z'), lights: [[0, -41]] },
      ];
      break;
  }
  sets.set(world, s);
  return s;
}

const sample = newSample();

/** Deterministic prop positions on a ground piece (computed once per piece). */
export function placeProps(p: Piece, count: number): PlacedProp[] {
  const out: PlacedProp[] = [];
  if (!p.solid || p.kind !== 'ground' || p.length < 420) return out;
  let s = 150 + hash2(p.id, 3) * 200;
  let k = 0;
  while (s < p.length - 150) {
    const sm = samplePiece(p, s, sample);
    const h = hash2(p.id * 31 + k, 11);
    if (Math.abs(sm.a) < 0.32 && h > 0.18) {
      out.push({
        x: sm.x,
        y: sm.y,
        a: sm.a,
        kind: Math.floor(hash2(p.id + k * 7, 5) * count) % count,
        scale: 1.05 + hash2(k, p.id) * 0.7,
        flip: hash2(p.id, k * 13) > 0.5,
        seed: h * 10,
      });
    }
    s += 230 + hash2(p.id + 17, k) * 320;
    k++;
  }
  return out;
}
