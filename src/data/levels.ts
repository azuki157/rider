// Handcrafted levels. Each level is authored with the TrackBuilder and the section library.
// The full catalogue lives in levelCatalog.ts; this module holds the shared types.

import type { TrackBuilder } from '../engine/builder';
import type { WorldId } from '../render/themes';

export interface LevelDef {
  id: string;
  world: WorldId;
  /** 1-based index inside its world */
  index: number;
  name: string;
  /** score needed for the third star */
  targetScore: number;
  build(b: TrackBuilder): void;
}
