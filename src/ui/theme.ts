// VOLTLINE interface palette and type scale.

export const C = {
  bg: '#05060f',
  ink: '#070a1a',
  panel: 'rgba(9, 13, 32, 0.86)',
  panelHi: 'rgba(18, 26, 58, 0.92)',
  edge: 'rgba(120, 160, 255, 0.22)',
  cyan: '#3fe0ff',
  cyanDeep: '#0b6f9a',
  magenta: '#ff3d9a',
  magentaDeep: '#8a1352',
  gold: '#ffc83d',
  goldDeep: '#9a5a08',
  lime: '#9dff4a',
  limeDeep: '#2e7d12',
  violet: '#a77bff',
  text: '#eef6ff',
  dim: '#8796c2',
  faint: '#4a5683',
  danger: '#ff4d5e',
};

export const F = {
  display: 'Orbitron_900Black',
  heading: 'Orbitron_800ExtraBold',
  bold: 'Orbitron_700Bold',
  body: 'Rajdhani_600SemiBold',
  bodyBold: 'Rajdhani_700Bold',
};

/** button colour sets: [light, dark, text] */
export const TONES = {
  cyan: [C.cyan, C.cyanDeep, '#03121c'],
  magenta: [C.magenta, C.magentaDeep, '#fff'],
  gold: [C.gold, C.goldDeep, '#1d1000'],
  lime: [C.lime, C.limeDeep, '#071400'],
  ghost: ['rgba(140,170,255,0.20)', 'rgba(20,28,60,0.9)', C.text],
} as const;

export type Tone = keyof typeof TONES;
