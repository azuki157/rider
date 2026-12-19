// Visual identity of each world. Everything the renderer needs to paint a world lives here.

export type WorldId = 'aurora' | 'dunes' | 'metro' | 'nebula';
export type Ambient = 'snow' | 'embers' | 'rain' | 'motes';
export type Landmark = 'aurora' | 'sun' | 'skyline' | 'planet';

export interface Theme {
  id: WorldId;
  name: string;
  tagline: string;
  /** sky gradient top -> horizon */
  sky: string[];
  skyStops: number[];
  /** colour of the far haze band near the horizon */
  haze: string;
  /** parallax silhouette layers, far -> near */
  layers: { color: string; rim: string; height: number; rough: number; factor: number; base: number }[];
  track: string;
  trackCore: string;
  accent: string;
  groundTop: string;
  groundBottom: string;
  stars: number;
  landmark: Landmark;
  ambient: Ambient;
  /** tint of the score/hud text glow */
  hud: string;
  music: 'aurora' | 'dunes' | 'metro' | 'nebula';
}

export const THEMES: Record<WorldId, Theme> = {
  aurora: {
    id: 'aurora',
    name: 'Aurora Fjord',
    tagline: 'Frozen peaks under a living sky',
    sky: ['#020814', '#06152c', '#0b2a4a', '#145a73'],
    skyStops: [0, 0.35, 0.7, 1],
    haze: '#1d7f93',
    layers: [
      { color: '#0a2340', rim: '#2f7fa8', height: 330, rough: 0.55, factor: 0.06, base: 0.62 },
      { color: '#0a1b33', rim: '#2a6c95', height: 250, rough: 0.7, factor: 0.14, base: 0.72 },
      { color: '#071427', rim: '#1f557a', height: 190, rough: 0.85, factor: 0.26, base: 0.82 },
    ],
    track: '#43e6ff',
    trackCore: '#e9fdff',
    accent: '#b57bff',
    groundTop: '#0b2740',
    groundBottom: '#030a14',
    stars: 160,
    landmark: 'aurora',
    ambient: 'snow',
    hud: '#7ff3ff',
    music: 'aurora',
  },
  dunes: {
    id: 'dunes',
    name: 'Solar Dunes',
    tagline: 'Ride the dunes into a burning dusk',
    sky: ['#12061f', '#3a0d3f', '#a3264a', '#ff7a3c', '#ffc46b'],
    skyStops: [0, 0.32, 0.62, 0.86, 1],
    haze: '#ff9a5a',
    layers: [
      { color: '#5a1a3f', rim: '#ff8c5a', height: 200, rough: 0.25, factor: 0.07, base: 0.66 },
      { color: '#3b1035', rim: '#ff6a4a', height: 170, rough: 0.3, factor: 0.16, base: 0.75 },
      { color: '#230a26', rim: '#d94a52', height: 140, rough: 0.35, factor: 0.28, base: 0.84 },
    ],
    track: '#ffc93c',
    trackCore: '#fff8e0',
    accent: '#2de2e6',
    groundTop: '#2a0d29',
    groundBottom: '#0c040e',
    stars: 60,
    landmark: 'sun',
    ambient: 'embers',
    hud: '#ffd98a',
    music: 'dunes',
  },
  metro: {
    id: 'metro',
    name: 'Neon Metro',
    tagline: 'Rooftop lines through a city that never sleeps',
    sky: ['#04030c', '#0d0826', '#2a0b45', '#5b1360'],
    skyStops: [0, 0.4, 0.78, 1],
    haze: '#c2318f',
    layers: [
      { color: '#1a0d36', rim: '#7d3cff', height: 360, rough: 0, factor: 0.08, base: 0.66 },
      { color: '#12082a', rim: '#ff3ea5', height: 300, rough: 0, factor: 0.17, base: 0.76 },
      { color: '#0a051a', rim: '#ff3ea5', height: 230, rough: 0, factor: 0.3, base: 0.86 },
    ],
    track: '#ff3ea5',
    trackCore: '#ffe3f2',
    accent: '#b6ff3b',
    groundTop: '#1a0a2c',
    groundBottom: '#05030c',
    stars: 50,
    landmark: 'skyline',
    ambient: 'rain',
    hud: '#ff9fd2',
    music: 'metro',
  },
  nebula: {
    id: 'nebula',
    name: 'Void Nebula',
    tagline: 'Gravity is only a suggestion out here',
    sky: ['#020106', '#0a0420', '#1c0b3e', '#2b0f52'],
    skyStops: [0, 0.4, 0.8, 1],
    haze: '#6a3cff',
    layers: [
      { color: '#1b0f3a', rim: '#9b6bff', height: 240, rough: 1, factor: 0.05, base: 0.7 },
      { color: '#120a2a', rim: '#ff5fd8', height: 200, rough: 1, factor: 0.13, base: 0.8 },
      { color: '#0a0618', rim: '#7b8cff', height: 160, rough: 1, factor: 0.24, base: 0.9 },
    ],
    track: '#b98cff',
    trackCore: '#f4ecff',
    accent: '#4dffb8',
    groundTop: '#160b30',
    groundBottom: '#030108',
    stars: 260,
    landmark: 'planet',
    ambient: 'motes',
    hud: '#d7bfff',
    music: 'nebula',
  },
};

export const WORLD_ORDER: WorldId[] = ['aurora', 'dunes', 'metro', 'nebula'];
