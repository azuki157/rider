// Bike roster and trail styles (cosmetic progression).

export type BikeId = 'volt' | 'dart' | 'brute' | 'phantom' | 'comet' | 'hornet' | 'specter' | 'mantis' | 'titan' | 'nova';
export type TrailId = 'stream' | 'spark' | 'pulse' | 'flame' | 'prism';

export interface BikeDef {
  id: BikeId;
  name: string;
  /** vehicle class shown in the garage */
  cls: string;
  blurb: string;
  /** gem cost; 0 = owned from the start */
  price: number;
  /** optional unlock requirement instead of gems */
  unlock?: { kind: 'levels'; count: number } | { kind: 'rank'; rank: number };
  body: string;
  body2: string;
  accent: string;
  glow: string;
  /** wheel rim colour (defaults to accent) */
  rim?: string;
  /** engine voice pitch multiplier */
  pitch?: number;
}

export const BIKES: BikeDef[] = [
  { id: 'volt', name: 'Volt', cls: 'E-SPORT', blurb: 'The bike that started it all.', price: 0,
    body: '#eaf6ff', body2: '#5d86a8', accent: '#3fe0ff', glow: '#3fe0ff', rim: '#cfe9f5' },
  { id: 'dart', pitch: 0.92, name: 'Dart', cls: 'CAFE RACER', blurb: 'Wire wheels, long tank, pure line.', price: 250,
    body: '#c8ff5a', body2: '#4f7420', accent: '#f4ffe0', glow: '#a6ff3d', rim: '#dfe6d2' },
  { id: 'brute', pitch: 0.76, name: 'Brute', cls: 'CHOPPER', blurb: 'Raked fork, ape bars, big heart.', price: 450,
    body: '#ff8a3d', body2: '#8a3510', accent: '#ffe0b8', glow: '#ff7a2e', rim: '#f0d2b4' },
  { id: 'phantom', pitch: 1.04, name: 'Phantom', cls: 'STEALTH', blurb: 'Faceted chassis that eats light.', price: 650,
    body: '#3a2f63', body2: '#141029', accent: '#b48cff', glow: '#9a6bff', rim: '#8f7bc4' },
  { id: 'comet', pitch: 1.12, name: 'Comet', cls: 'STREAMLINER', blurb: 'Retro shell, plasma tail.', price: 900,
    body: '#ffd166', body2: '#9c6a14', accent: '#fff6d8', glow: '#ffc23d', rim: '#fff1c4' },
  { id: 'hornet', pitch: 1.1, name: 'Hornet', cls: 'MOTOCROSS', blurb: 'Long travel, knobbly tyres.', price: 1200,
    body: '#ffe14d', body2: '#1c1c22', accent: '#1a1a1a', glow: '#ffd21f', rim: '#d9dde4' },
  { id: 'specter', pitch: 1.22, name: 'Specter', cls: 'HUBLESS', blurb: 'Light-ring wheels. Silent.', price: 1600,
    body: '#ff5fa2', body2: '#6e1a46', accent: '#ffd0e6', glow: '#ff4f9a' },
  { id: 'mantis', pitch: 1.3, name: 'Mantis', cls: 'HOVER', blurb: 'Rides a cushion of plasma.', price: 2000,
    body: '#7dffd8', body2: '#0f4f45', accent: '#eafffa', glow: '#2bffc6' },
  { id: 'titan', pitch: 0.7, name: 'Titan', cls: 'DUNE BUGGY', blurb: 'Roll cage, fat tyres, no fear.', price: 0,
    unlock: { kind: 'rank', rank: 6 },
    body: '#ff4b4b', body2: '#561414', accent: '#ffe3e3', glow: '#ff4040', rim: '#e6e9ef' },
  { id: 'nova', pitch: 1.08, name: 'Nova', cls: 'LEGEND', blurb: 'Awarded to riders who finish every level.', price: 0,
    unlock: { kind: 'levels', count: 32 },
    body: '#ffffff', body2: '#8f9ce8', accent: '#7af0ff', glow: '#c9b6ff', rim: '#ffe7a3' },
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
