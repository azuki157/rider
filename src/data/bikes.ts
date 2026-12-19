// Bike roster and trail styles (cosmetic progression).

export type BikeId = 'volt' | 'dart' | 'brute' | 'phantom' | 'comet' | 'hornet' | 'specter' | 'nova';
export type TrailId = 'stream' | 'spark' | 'pulse' | 'flame' | 'prism';

export interface BikeDef {
  id: BikeId;
  name: string;
  blurb: string;
  /** gem cost; 0 = owned from the start */
  price: number;
  /** optional unlock requirement instead of gems */
  unlock?: { kind: 'levels'; count: number } | { kind: 'rank'; rank: number };
  body: string;
  body2: string;
  accent: string;
  glow: string;
}

export const BIKES: BikeDef[] = [
  { id: 'volt', name: 'Volt', blurb: 'The bike that started it all.', price: 0,
    body: '#eaf6ff', body2: '#8fb8d8', accent: '#3fe0ff', glow: '#3fe0ff' },
  { id: 'dart', name: 'Dart', blurb: 'Slim café racer. Pure line.', price: 250,
    body: '#c8ff5a', body2: '#6f9a2a', accent: '#f4ffe0', glow: '#a6ff3d' },
  { id: 'brute', name: 'Brute', blurb: 'Raked chopper with a big heart.', price: 450,
    body: '#ff8a3d', body2: '#9c3f14', accent: '#ffe0b8', glow: '#ff7a2e' },
  { id: 'phantom', name: 'Phantom', blurb: 'Faceted stealth chassis.', price: 650,
    body: '#2a2246', body2: '#120e24', accent: '#a77bff', glow: '#9a6bff' },
  { id: 'comet', name: 'Comet', blurb: 'Retro streamliner, chrome soul.', price: 900,
    body: '#ffd166', body2: '#b07a1e', accent: '#fff6d8', glow: '#ffc23d' },
  { id: 'hornet', name: 'Hornet', blurb: 'Long-travel motocross brawler.', price: 1200,
    body: '#ffe14d', body2: '#1a1a1a', accent: '#151515', glow: '#ffd21f' },
  { id: 'specter', name: 'Specter', blurb: 'Hubless light-rings. Silent.', price: 1600,
    body: '#ff5fa2', body2: '#7a1f4f', accent: '#ffd0e6', glow: '#ff4f9a' },
  { id: 'nova', name: 'Nova', blurb: 'Awarded to riders who finish every level.', price: 0,
    unlock: { kind: 'levels', count: 32 },
    body: '#ffffff', body2: '#b8c4ff', accent: '#7af0ff', glow: '#c9b6ff' },
];

export interface TrailDef {
  id: TrailId;
  name: string;
  price: number;
}

export const TRAILS: TrailDef[] = [
  { id: 'stream', name: 'Stream', price: 0 },
  { id: 'spark', name: 'Sparks', price: 200 },
  { id: 'pulse', name: 'Pulse', price: 350 },
  { id: 'flame', name: 'Plasma', price: 550 },
  { id: 'prism', name: 'Prism', price: 900 },
];

export function bikeById(id: string): BikeDef {
  return BIKES.find((b) => b.id === id) ?? BIKES[0];
}
