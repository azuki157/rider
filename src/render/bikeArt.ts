// Procedural vector art for the VOLTLINE vehicles.
//
// Bike-local space: origin = centre of mass, x forward, y down, tyres touch the ground at y = 19,
// physics wheel contacts sit near x = ±23. A vehicle is drawn in layers:
//   lights → wheels / hover pods → running gear (swingarm, coil shock, fork) → drivetrain
//   (battery pack, motor, belt) → far limbs → bodywork (gradient, panels, livery, specular)
//   → rider (two-bone IK: hands stay on the bars, feet on the pegs) → screen / canopy / cage.
// The sprung part (everything but wheels) moves with the suspension so landings read physically.

import {
  BlurStyle, PaintStyle, Skia, StrokeCap, StrokeJoin, TileMode,
  type SkCanvas, type SkPaint, type SkPath, type SkRRect, type SkRect, type SkShader,
} from '@shopify/react-native-skia';
import { BIKES, type BikeDef, type BikeId } from '../data/bikes';

type V2 = [number, number];
type WheelKind = 'alloy' | 'aero' | 'ring' | 'wire' | 'fat' | 'pod';

interface Wheel {
  x: number;
  r: number;
  kind: WheelKind;
  knobs?: boolean;
}

interface Rig {
  hip: V2;
  peg: V2;
  grip: V2;
  /** hip → shoulder */
  torso: number;
  /** torso angle from vertical in degrees (+ = leaning forward) */
  lean: number;
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
  /** helmet radius */
  head: number;
}

interface Spec {
  rear: Wheel;
  front: Wheel;
  body: string;
  panel?: string;
  livery?: string;
  shine?: string;
  seat?: string;
  /** windscreen / canopy, translucent, drawn over the rider */
  screen?: string;
  /** frame tubes (sprung, dark strokes) */
  frame?: string;
  /** roll cage drawn over the rider */
  cage?: string;
  /** rear swingarm pivot and shock top mount */
  pivot?: V2;
  shock?: V2;
  /** steering head (top of the fork) and outer fork tube length */
  head?: V2;
  fork?: number;
  /** front trailing arm pivot + shock mount (buggy) */
  frontArm?: V2;
  frontShock?: V2;
  fender?: boolean;
  /** battery pack box: x, y, w, h */
  pack?: [number, number, number, number];
  motor?: V2;
  pipe?: string;
  pipeTip?: V2;
  thruster?: V2;
  lamp: V2;
  /** round headlight bucket radius (otherwise a slim LED lens) */
  lampRound?: number;
  tail: V2;
  /** roof light bar */
  lightBar?: V2;
  rig: Rig;
  /** rider sits inside the body (legs hidden, drawn before the bodywork) */
  enclosed?: boolean;
  /** steering wheel instead of handlebars */
  wheelRim?: V2;
  /** handlebar riser drawn from the steering head to the grip */
  bars?: boolean;
}

const GROUND = 19;

const w = (x: number, r: number, kind: WheelKind, knobs = false): Wheel => ({ x, r, kind, knobs });

const SPORT = (hip: V2, peg: V2, grip: V2, lean: number, head = 6.2): Rig => ({
  hip, peg, grip, torso: 15, lean, thigh: 11.5, shin: 11.5, upper: 9.5, fore: 9.5, head,
});

const SPECS: Record<BikeId, Spec> = {
  volt: {
    rear: w(-23, 12.5, 'alloy'),
    front: w(23, 12.5, 'alloy'),
    body:
      'M -41 -11 L -31 -14 L -18 -13 C -13 -13 -9 -15 -6 -18 L 7 -20 C 13 -20 18 -18 21 -15 L 26 -19 ' +
      'C 31 -19 36 -15 39 -10 C 40 -6 38 -2 34 0 L 27 1 L 21 -5 L 9 -7 L -5 -7 L -15 -6 L -24 -6 L -33 -6 Z',
    panel: 'M 12 -13 L 23 -13 L 31 -7 L 28 -1.5 L 22 -4.5 Z M -33 -10.6 L -22 -11.2 L -24 -7 L -32.6 -7 Z',
    livery: 'M -38 -10.5 L -20 -11.8 L -19.6 -10.2 L -37 -9 Z M 2 -17.4 L 18 -16 L 27.4 -11 L 26.6 -9.6 L 17.4 -14.4 L 2 -15.8 Z',
    shine: 'M -40 -11.4 L -31 -13.7 L -18 -12.7 M -5 -17.6 L 7 -19.5 C 13 -19.5 17 -18 20.4 -15.4 M 30 -18.2 C 34 -16.2 37 -13 38.6 -10',
    seat: 'M -24 -12.9 L -10 -13.1 C -8 -13.7 -6.6 -15.5 -5.6 -17.5 L -3.9 -17 C -5 -13.6 -7 -11.7 -10 -11.3 L -24 -11.3 Z',
    screen: 'M 24 -18 L 27.5 -25 C 30.5 -25 33 -22 34 -18.5 L 30 -15.5 Z',
    frame: 'M -6 -7 L 4 -15 M -18 -6 L -7 0',
    pivot: [-6, 1],
    shock: [-12, -7],
    head: [25, -15],
    fork: 9,
    fender: true,
    pack: [-9, -8, 20, 10],
    motor: [-3, 2.5],
    lamp: [38.6, -9.6],
    tail: [-41, -10.8],
    rig: SPORT([-9, -15.5], [-6, 1], [19, -17], 52),
  },
  dart: {
    rear: w(-23, 12.5, 'wire'),
    front: w(23, 12.5, 'wire'),
    body:
      'M -36 -13 C -36 -17 -31 -18 -26 -17 L -14 -15 L -8 -15 C -4 -19 6 -20 13 -18.5 C 17 -17.5 19 -15.5 18 -13.5 ' +
      'C 14 -11 4 -10.5 -4 -11 L -14 -11 L -30 -10 C -34 -10 -36 -11 -36 -13 Z',
    panel: 'M -24 -10.2 C -20 -11 -15.5 -11 -13 -9.4 L -14 -5 C -18 -4 -22 -5 -24 -7 Z',
    livery: 'M -6 -16.6 C 0 -18.3 8 -18.6 14 -17.3 L 14.6 -15.9 C 8 -17.1 0 -16.9 -5.4 -15.1 Z M -34.4 -14.6 L -26 -15.7 L -26 -14.4 L -34 -13.4 Z',
    shine: 'M -35.4 -14 C -35 -16.4 -31 -17.4 -26 -16.4 M -7 -16 C -3 -18.6 6 -19.4 13 -18',
    seat: 'M -26 -16.9 L -13.5 -15.1 L -9 -15.1 L -8.6 -13.7 L -14 -13.7 L -26 -15.3 Z',
    frame: 'M -14 -11 L -6 0 M -8 -11 L 0 -1 L -6 0 M 17 -15 L 0 -1 M -26 -10 L -14 -11',
    pivot: [-6, 0.5],
    shock: [-20, -11],
    head: [20, -16],
    fork: 10,
    fender: true,
    pack: [-6, -10, 13, 9],
    pipe: 'M 1 1 C -4 4 -14 4 -24 2 L -36 -0.5',
    pipeTip: [-36, -0.5],
    lamp: [25, -14],
    lampRound: 3.6,
    tail: [-36, -13.2],
    bars: true,
    rig: SPORT([-12, -17.5], [-6, 0], [17, -17.5], 46),
  },
  brute: {
    rear: w(-23, 14, 'aero'),
    front: w(26, 11.5, 'wire'),
    body:
      'M -6 -14 C -2 -19 8 -20 13 -17 C 15 -15.5 14 -13 11 -12.5 C 4 -11.5 -2 -11.5 -6 -12.5 Z ' +
      'M -41 -6 C -39 -13 -31 -16.5 -22 -14.5 L -16 -12.5 L -22 -10.5 C -28 -11 -33 -9 -36.5 -5 Z',
    panel: 'M -18 -12.4 L -7 -12.4 L -7.6 -5.6 L -18 -6.6 Z',
    livery: 'M -3 -15.6 C 2 -18.1 8 -18.4 12 -16.4 C 8 -16.5 3 -16 -2 -14 Z M -38.4 -7.4 C -36.6 -11.6 -31 -14 -24.6 -13.6 L -25 -12.4 C -30.6 -12.6 -35 -10.6 -37 -6.6 Z',
    shine: 'M -4 -15 C 0 -18.4 8 -19.2 12.5 -16.8 M -39.4 -8 C -37 -12.6 -31 -15.2 -23 -14',
    seat: 'M -23 -12.6 C -20 -16 -14 -15.4 -11 -13.2 L -6 -13.2 L -7 -11.2 L -21 -10.6 Z',
    frame: 'M 14 -16 L -4 -2 L -16 -4 L -14 -12 M -4 -2 L -9 -12',
    pivot: [-14, -3],
    shock: [-21, -12],
    head: [15, -18],
    fork: 13,
    pack: [-12, -10, 14, 9],
    motor: [-5, 1.5],
    pipe: 'M -4 -1 C -10 2 -22 3 -42 2',
    pipeTip: [-42, 2],
    lamp: [20, -15],
    lampRound: 3.4,
    tail: [-40, -8],
    bars: true,
    rig: { hip: [-15, -14], peg: [6, 0], grip: [11, -28], torso: 15, lean: 2, thigh: 12.5, shin: 12, upper: 10.5, fore: 10, head: 6.4 },
  },
  phantom: {
    rear: w(-23, 12.5, 'aero'),
    front: w(23, 12.5, 'aero'),
    body: 'M -42 -4 L -32 -15 L -16 -13 L -6 -20 L 12 -22 L 22 -17 L 28 -21 L 40 -12 L 36 -4 L 26 -1 L 18 -6 L 4 -8 L -12 -7 L -22 -3 Z',
    panel: 'M -30 -13 L -16 -12 L -22 -6 L -34 -6 Z M 6 -20 L 18 -19 L 12 -12 L 2 -12 Z M 26 -14 L 36 -11 L 33 -5 L 27 -4 Z',
    livery: 'M -38 -5 L -24 -6 L -16 -2 L -18 -1 L -25 -4.4 L -37 -3.6 Z M 4 -10 L 26 -12.4 L 26.4 -11 L 4.6 -8.6 Z',
    shine: 'M -41 -4.6 L -32 -14.6 L -16 -12.6 M -6 -19.6 L 12 -21.6 L 21.6 -16.8 M 28.4 -20.6 L 39.6 -12',
    seat: 'M -22 -14 L -9 -14.4 L -5 -18.6 L -3.6 -18 L -8 -12.4 L -22 -12.6 Z',
    screen: 'M 23 -18 L 26 -26 L 33 -20 L 29 -16 Z',
    pivot: [-8, 0],
    shock: [-14, -8],
    head: [26, -16],
    fork: 8,
    pack: [-10, -8, 22, 8],
    motor: [-4, 2],
    lamp: [39, -11.6],
    tail: [-41.4, -5],
    rig: SPORT([-10, -16.5], [-7, 1], [20, -17.5], 58),
  },
  comet: {
    rear: w(-23, 12.5, 'aero'),
    front: w(23, 12.5, 'aero'),
    body: 'M -44 -3 C -43 -13 -32 -17 -18 -15 L -6 -17 C 8 -23 28 -21 40 -10 C 44 -6 42 1 34 3 L -32 4 C -40 4 -44 1 -44 -3 Z',
    panel: 'M -36 3.4 C -35 -4 -12 -4 -11 3.4 Z M 11 3.4 C 12 -4 34 -4 35 3 Z',
    livery: 'M -43 -4.4 L 40 -4.4 L 41 -2.8 L -43 -2.6 Z M -40 -9 C -34 -13 -26 -14 -18 -13 L -18 -11.6 C -26 -12.4 -34 -11.4 -39.6 -7.6 Z',
    shine: 'M -43 -5.4 C -42 -12 -32 -16 -18 -14.4 M -4 -17.4 C 9 -22.6 27 -20.6 38.6 -10.6',
    screen: 'M -10 -16 C -8 -28 12 -30 21 -19 L 18 -16 Z',
    thruster: [-44, -4],
    lamp: [41.4, -7],
    tail: [-43.4, -0.5],
    enclosed: true,
    rig: { hip: [-5, -12], peg: [6, -2], grip: [10, -17], torso: 12, lean: 34, thigh: 10, shin: 10, upper: 8, fore: 8, head: 6.0 },
  },
  hornet: {
    rear: w(-24, 13.5, 'wire', true),
    front: w(25, 13.5, 'wire', true),
    body:
      'M -40 -18 L -22 -15.6 L -8 -14 C -4 -18 4 -21 12 -20 L 16 -17 L 10 -12 L 2 -10 L -6 -8 L -12 -10 L -22 -11.6 L -34 -14 Z ' +
      'M 17 -21 L 36 -16 L 34 -14 L 18 -18 Z',
    panel: 'M -26 -14.6 L -14 -13.2 L -15 -9.6 L -25 -10.8 Z M 2 -18 L 13 -19 L 15 -16.6 L 8 -11.6 L 0 -11 Z',
    livery: 'M -38 -17 L -24 -15.2 L -24.4 -14 L -37.6 -15.8 Z M 20 -19.6 L 34 -16 L 33.6 -15.2 L 20 -18.4 Z',
    shine: 'M -39.6 -18.4 L -22 -16 L -8 -14.4 M -4 -17.6 C 2 -20.6 8 -20.8 12 -20.2 M 17.4 -20.6 L 35.6 -15.8',
    seat: 'M -26 -16 L -6 -14.6 C -4 -16 -2.6 -17.6 -2 -18.6 L -0.6 -18 C -2 -15 -4 -13 -6.4 -12.8 L -26 -14.4 Z',
    frame: 'M -6 -8 L 0 0 L -8 2 M 0 0 L 14 -17',
    pivot: [-8, 1],
    shock: [-14, -12],
    head: [17, -19],
    fork: 11,
    pack: [-5, -10, 12, 10],
    motor: [-2, 1.5],
    pipe: 'M 0 -4 C -8 -12 -16 -15 -24 -15 L -36 -14',
    pipeTip: [-36, -14],
    lamp: [22, -16],
    tail: [-40, -17],
    bars: true,
    rig: { hip: [-6, -19.5], peg: [-4, 1], grip: [19, -25], torso: 14, lean: 40, thigh: 12, shin: 12.5, upper: 10, fore: 10, head: 6.6 },
  },
  specter: {
    rear: w(-23, 12.5, 'ring'),
    front: w(23, 12.5, 'ring'),
    body:
      'M -40 -8 C -34 -16 -16 -15 -2 -19 C 12 -23 30 -21 38 -11 C 39 -9 38 -7 36 -6 C 28 -3 16 -1 2 -1 ' +
      'C -10 -1 -22 -2 -30 -3 L -36 -2 C -39 -3 -41 -5 -40 -8 Z',
    panel: 'M -32 -6 C -22 -10 -10 -10 -2 -12 L -6 -5 C -16 -4.5 -24 -4.6 -32 -6 Z',
    livery:
      'M 0 -14 C 12 -17.5 24 -16.6 31 -12.6 L 30.4 -11.4 C 23.6 -15 12 -16 0.4 -12.8 Z ' +
      'M -38 -7.6 C -34 -11 -27 -12.4 -20 -12.4 L -20 -11.2 C -27 -11 -33 -9.8 -37.4 -6.4 Z',
    shine: 'M -39.4 -8.6 C -34 -15.4 -16 -14.6 -2 -18.6 C 12 -22.6 29 -20.6 37.4 -11.4',
    seat: 'M -18 -14.6 C -14 -15.4 -10 -16.2 -6.6 -17.6 L -5.4 -16.8 C -8 -14.2 -12 -13.2 -18 -13 Z',
    screen: 'M 20 -19.6 C 24 -25 30 -24 33 -19 L 29 -16.6 Z',
    frame: 'M -12 -3 L -21 3 M 12 -3 L 21 3',
    lamp: [37.6, -9.4],
    tail: [-40.4, -7],
    rig: SPORT([-10, -16.5], [-6, 0], [18, -18], 55),
  },
  mantis: {
    rear: w(-23, 12.5, 'pod'),
    front: w(23, 12.5, 'pod'),
    body: 'M -42 -6 L -34 -13 L -18 -12 L -6 -18 L 10 -19 L 22 -15 L 34 -16 L 42 -8 L 36 -3 L 20 -2 L 8 -6 L -8 -6 L -22 -2 L -36 -2 Z',
    panel: 'M -30 -10 L -18 -10 L -22 -4 L -33 -4 Z M 8 -16 L 20 -14 L 14 -8 L 4 -9 Z',
    livery: 'M 22 -12.4 L 38 -11.2 L 37.2 -9.8 L 22 -10.8 Z M -38 -6 L -24 -6.4 L -24 -5 L -37 -4.6 Z',
    shine: 'M -41.4 -6.4 L -34 -12.6 L -18 -11.6 M -5 -17.6 L 10 -18.6 L 21.6 -14.6 L 34 -15.6 L 41.4 -8.4',
    seat: 'M -20 -12.2 L -8 -12.6 L -5 -16.8 L -3.6 -16.2 L -7 -10.8 L -20 -10.8 Z',
    screen: 'M 20 -15.6 L 25 -21.4 L 31.4 -17.2 L 28 -15 Z',
    frame: 'M -18 -3 L -23 4 M 17 -3 L 22 4',
    pack: [-8, -8, 16, 6],
    thruster: [-42, -5],
    lamp: [41.4, -8.4],
    tail: [-42, -6.4],
    rig: SPORT([-10, -14.5], [-4, -1], [19, -15.5], 64),
  },
  titan: {
    rear: w(-24, 15, 'fat', true),
    front: w(25, 15, 'fat', true),
    body:
      'M -42 -14 L -36 -18 L -18 -16 L -12 -12 L 8 -12 L 14 -18 L 30 -18 L 40 -12 L 40 -7 L 34 -4 L 14 -4 ' +
      'L 8 -2 L -10 -2 L -16 -4 L -36 -4 L -42 -8 Z',
    panel: 'M -10 -11 L 7 -11 L 7 -3 L -9 -3 Z M 17 -16.6 L 29 -16.6 L 36 -11.6 L 19 -11.6 Z',
    livery: 'M -41 -9.6 L 39.6 -9.6 L 39.6 -8 L -41 -8 Z',
    shine: 'M -41.4 -14.4 L -36 -17.6 L -18 -15.6 L -12 -11.6 L 8 -11.6 L 14 -17.6 L 30 -17.6 L 39.6 -11.8',
    cage: 'M -16 -12 L -12 -31 L 6 -31 L 14 -16 M -12 -31 L -21 -16 M 6 -31 L 0 -12 M -14 -24 L 10 -24',
    pivot: [-8, -4],
    shock: [-18, -16],
    frontArm: [10, -5],
    frontShock: [18, -17],
    pack: [-36, -17, 15, 5],
    lamp: [40, -10],
    tail: [-42.4, -11],
    lightBar: [-3, -32.4],
    enclosed: true,
    wheelRim: [7, -17],
    rig: { hip: [-6, -12], peg: [10, -4], grip: [6, -18], torso: 12.5, lean: 8, thigh: 10, shin: 9.5, upper: 8, fore: 7.5, head: 6.2 },
  },
  nova: {
    rear: w(-23, 12.5, 'aero'),
    front: w(23, 12.5, 'alloy'),
    body:
      'M -42 -9 L -30 -14 L -16 -13 C -11 -13 -8 -15 -5 -19 L 8 -21 C 14 -21 19 -19 22 -16 L 28 -21 ' +
      'C 33 -21 38 -16 41 -10 C 42 -6 40 -2 36 0 L 28 1 L 22 -5 L 10 -7 L -4 -7 L -14 -5 L -24 -4 L -34 -5 Z',
    panel: 'M 12 -14 L 24 -14 L 33 -7 L 30 -1.5 L 23 -4 Z M -32 -11.6 L -22 -12 L -24 -7 L -33 -7 Z M 27 -6 L 36 -11 L 37.4 -9 L 29 -4 Z',
    livery: 'M -40 -9.2 L -18 -11 L -6 -6.6 L -7.4 -5.6 L -18.6 -9.6 L -39.4 -7.6 Z M 3 -18 L 19 -16.8 L 29 -11 L 28.2 -9.8 L 18.4 -15.2 L 3 -16.4 Z',
    shine: 'M -41 -9.4 L -30 -13.7 L -16 -12.7 M -4 -18.6 L 8 -20.5 C 14 -20.5 18 -19 21.4 -16.4 M 31 -20 C 35 -18 39 -14 40.6 -10',
    seat: 'M -24 -12.6 L -10 -13.1 C -8 -13.7 -6.6 -15.5 -5 -18.4 L -3.3 -18 C -4.6 -14 -7 -11.7 -10 -11.3 L -24 -11 Z',
    screen: 'M 25 -19 L 28.6 -26.4 C 32 -26.4 34.4 -23 35.4 -19.6 L 31 -16.4 Z',
    frame: 'M -6 -7 L 4 -16 M -18 -5 L -7 0',
    pivot: [-6, 1],
    shock: [-12, -7],
    head: [26, -16],
    fork: 9,
    fender: true,
    pack: [-9, -8, 20, 10],
    motor: [-3, 2.5],
    lamp: [40.6, -9.4],
    tail: [-42, -9.6],
    rig: SPORT([-9, -15.5], [-6, 1], [20, -18], 54),
  },
};

// helmet in unit space (radius 1, facing +x)
const HELMET = 'M -1 0.15 C -1.02 -0.62 -0.48 -1.02 0.08 -1.02 C 0.7 -1.02 1.08 -0.56 1.1 0.04 L 1.12 0.5 C 1.08 0.78 0.82 0.92 0.48 0.92 L -0.5 0.88 C -0.86 0.82 -1.02 0.55 -1 0.15 Z';
const VISOR = 'M 0.2 -0.46 C 0.55 -0.6 0.9 -0.5 1.07 -0.3 L 1.1 0.18 C 0.86 0.27 0.52 0.27 0.3 0.2 C 0.2 0.02 0.16 -0.24 0.2 -0.46 Z';
const STRIPE = 'M -0.92 -0.42 C -0.56 -0.94 0.22 -1.06 0.74 -0.74';
const SPOILER = 'M -0.9 -0.36 L -1.28 -0.56 L -1.08 -0.02 Z';

function scaleSvg(d: string, k: number): string {
  return d.replace(/-?\d*\.?\d+/g, (n) => (parseFloat(n) * k).toFixed(3));
}

interface Built {
  def: BikeDef;
  spec: Spec;
  body: SkPath;
  panel: SkPath | null;
  livery: SkPath | null;
  shine: SkPath | null;
  seat: SkPath | null;
  screen: SkPath | null;
  frame: SkPath | null;
  cage: SkPath | null;
  pipe: SkPath | null;
  bodyShader: SkShader;
  helmet: SkPath;
  visor: SkPath;
  stripe: SkPath;
  spoiler: SkPath;
  helmetShader: SkShader;
  visorShader: SkShader;
  beam: SkPath;
  beamShader: SkShader;
  pack: SkRRect | null;
  fins: SkPath | null;
  packCore: SkRect | null;
  tailRect: SkRect;
  rim: string;
  bright: string;
}

const cache = new Map<BikeId, Built>();

function svg(d: string): SkPath {
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error('bad vehicle path: ' + d.slice(0, 30));
  return p;
}

function opt(d?: string): SkPath | null {
  return d ? svg(d) : null;
}

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function mix(a: string, b: string, t: number): string {
  const A = hexRgb(a), B = hexRgb(b);
  const m = (i: number) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
  return `#${m(0)}${m(1)}${m(2)}`;
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function build(id: BikeId): Built {
  let b = cache.get(id);
  if (b) return b;
  const def = BIKES.find((x) => x.id === id) ?? BIKES[0];
  const spec = SPECS[def.id];
  const body = svg(spec.body);
  const bb = body.computeTightBounds();
  const bright = mix(def.body, '#ffffff', 0.45);
  const bodyShader = Skia.Shader.MakeLinearGradient(
    Skia.Point(0, bb.y), Skia.Point(0, bb.y + bb.height),
    [Skia.Color(bright), Skia.Color(def.body), Skia.Color(mix(def.body, def.body2, 0.7))],
    [0, 0.42, 1], TileMode.Clamp,
  );
  const hr = spec.rig.head;
  const helmetShader = Skia.Shader.MakeRadialGradient(
    Skia.Point(-0.3 * hr, -0.55 * hr), 1.75 * hr,
    [Skia.Color(mix(def.body, '#ffffff', 0.6)), Skia.Color(def.body), Skia.Color(def.body2)],
    [0, 0.45, 1], TileMode.Clamp,
  );
  const visorShader = Skia.Shader.MakeLinearGradient(
    Skia.Point(0, -0.6 * hr), Skia.Point(0, 0.3 * hr),
    [Skia.Color(mix(def.glow, '#ffffff', 0.35)), Skia.Color(def.glow), Skia.Color(mix(def.glow, '#05070d', 0.7))],
    [0, 0.4, 1], TileMode.Clamp,
  );
  const [lx, ly] = spec.lamp;
  const beam = Skia.PathBuilder.Make()
    .moveTo(lx, ly - 1.6).lineTo(lx + 52, ly - 12).lineTo(lx + 52, ly + 13).lineTo(lx, ly + 1.6).close().build();
  const beamShader = Skia.Shader.MakeLinearGradient(
    Skia.Point(lx, 0), Skia.Point(lx + 52, 0),
    [Skia.Color(rgba(mix(def.glow, '#ffffff', 0.5), 0.34)), Skia.Color(rgba(def.glow, 0))],
    null, TileMode.Clamp,
  );
  let pack: SkRRect | null = null, fins: SkPath | null = null, packCore: SkRect | null = null;
  if (spec.pack) {
    const [x, y, pw, ph] = spec.pack;
    pack = Skia.RRectXY(Skia.XYWHRect(x, y, pw, ph), 2, 2);
    const fb = Skia.PathBuilder.Make();
    for (let fx = x + 2.4; fx < x + pw - 1.5; fx += 2.6) fb.moveTo(fx, y + 1.4).lineTo(fx, y + ph - 3.6);
    fins = fb.build();
    packCore = Skia.XYWHRect(x + 1.6, y + ph - 2.8, pw - 3.2, 1.5);
  }
  b = {
    def, spec, body,
    panel: opt(spec.panel), livery: opt(spec.livery), shine: opt(spec.shine), seat: opt(spec.seat),
    screen: opt(spec.screen), frame: opt(spec.frame), cage: opt(spec.cage), pipe: opt(spec.pipe),
    bodyShader,
    helmet: svg(scaleSvg(HELMET, hr)), visor: svg(scaleSvg(VISOR, hr)),
    stripe: svg(scaleSvg(STRIPE, hr)), spoiler: svg(scaleSvg(SPOILER, hr)),
    helmetShader, visorShader, beam, beamShader, pack, fins, packCore,
    tailRect: Skia.XYWHRect(spec.tail[0] - 0.6, spec.tail[1] - 1, 2.4, 2),
    rim: def.rim ?? def.accent,
    bright,
  };
  cache.set(id, b);
  return b;
}

// Shared paints (mutated per draw; rendering is single-threaded).
let P: { fill: SkPaint; stroke: SkPaint; glow: SkPaint; soft: SkPaint; shade: SkPaint } | null = null;

function paints() {
  if (P) return P;
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeCap(StrokeCap.Round);
  stroke.setStrokeJoin(StrokeJoin.Round);
  const glow = Skia.Paint();
  glow.setAntiAlias(true);
  glow.setStyle(PaintStyle.Stroke);
  glow.setStrokeJoin(StrokeJoin.Round);
  glow.setStrokeCap(StrokeCap.Round);
  glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const soft = Skia.Paint();
  soft.setAntiAlias(true);
  soft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 8, true));
  const shade = Skia.Paint();
  shade.setAntiAlias(true);
  P = { fill, stroke, glow, soft, shade };
  return P;
}

const colorCache = new Map<string, Float32Array>();
export function col(hex: string): Float32Array {
  let c = colorCache.get(hex);
  if (!c) {
    c = Skia.Color(hex) as unknown as Float32Array;
    colorCache.set(hex, c);
  }
  return c;
}

function setCol(p: SkPaint, hex: string, alpha = 1) {
  p.setColor(col(hex) as never);
  p.setAlphaf(alpha);
}

function line(c: SkCanvas, p: SkPaint, x0: number, y0: number, x1: number, y1: number, width: number, hex: string, alpha = 1) {
  setCol(p, hex, alpha);
  p.setStrokeWidth(width);
  c.drawLine(x0, y0, x1, y1, p);
}

export interface BikePose {
  spin: number; // wheel rotation (rad)
  susp: number; // suspension compression (visual units, + = compressed)
  glow: number; // 0..1 extra glow (boost / perfect)
  quality: 'high' | 'low';
  /** rider lean in degrees (+ = forward over the bars) */
  lean?: number;
  /** rider crouch (visual units, + = lower) */
  crouch?: number;
  /** 0..1 throttle, drives motor glow, exhaust heat and thruster */
  throttle?: number;
  /** ground speed in units/s, drives wheel motion blur */
  speed?: number;
  /** seconds, for flicker and hover fields */
  time?: number;
  /** draw the headlight beam (default true) */
  beam?: boolean;
}

const SUIT = '#141a2b';
const SUIT_FAR = '#090c16';
const STEEL = '#aab4c4';
const DARK = '#080b13';

// ---------------------------------------------------------------- wheels

function drawWheel(c: SkCanvas, b: Built, wh: Wheel, spin: number, blur: number, hi: boolean) {
  const { fill, stroke, glow } = paints();
  const def = b.def;
  const ax = wh.x, ay = GROUND - wh.r;
  const tyre = wh.kind === 'fat' ? 5.4 : wh.kind === 'ring' ? 3.4 : 3.9;
  const ri = wh.r - tyre;
  const sharp = 1 - blur;

  if (wh.kind === 'ring') {
    // hubless: tyre is a ring, the centre stays open
    setCol(stroke, '#05070c');
    stroke.setStrokeWidth(tyre);
    c.drawCircle(ax, ay, wh.r - tyre / 2, stroke);
    setCol(stroke, '#3a4356', 0.6);
    stroke.setStrokeWidth(0.7);
    c.drawCircle(ax, ay, wh.r - 0.8, stroke);
    if (hi) {
      setCol(glow, def.glow, 0.85);
      glow.setStrokeWidth(4);
      c.drawCircle(ax, ay, ri, glow);
    }
    setCol(stroke, def.accent);
    stroke.setStrokeWidth(2);
    c.drawCircle(ax, ay, ri, stroke);
    // rotating light segments on the inner race
    setCol(stroke, def.glow, 0.85);
    stroke.setStrokeWidth(1.4);
    const rr = ri - 2.4;
    for (let k = 0; k < 6; k++) {
      const a = spin + (k * Math.PI) / 3;
      c.drawLine(ax + Math.cos(a) * rr, ay + Math.sin(a) * rr, ax + Math.cos(a + 0.42) * rr, ay + Math.sin(a + 0.42) * rr, stroke);
    }
    return;
  }

  // tyre + sidewall sheen
  setCol(fill, '#05070c');
  c.drawCircle(ax, ay, wh.r, fill);
  setCol(stroke, '#3a4356', 0.55);
  stroke.setStrokeWidth(0.7);
  c.drawCircle(ax, ay, wh.r - 0.9, stroke);
  if (wh.knobs) {
    setCol(stroke, '#05070c');
    stroke.setStrokeWidth(wh.kind === 'fat' ? 3.2 : 2.3);
    const n = wh.kind === 'fat' ? 14 : 16;
    for (let k = 0; k < n; k++) {
      const a = spin + (k * Math.PI * 2) / n;
      const ca = Math.cos(a), sa = Math.sin(a);
      c.drawLine(ax + ca * (wh.r - 0.4), ay + sa * (wh.r - 0.4), ax + ca * (wh.r + 1.3), ay + sa * (wh.r + 1.3), stroke);
    }
  }
  if (sharp > 0.25) {
    // tread marks make the rotation readable at low speed
    setCol(stroke, '#232a39', sharp * 0.9);
    stroke.setStrokeWidth(0.9);
    const n = wh.kind === 'fat' ? 12 : 16;
    for (let k = 0; k < n; k++) {
      const a = spin + ((k + 0.5) * Math.PI * 2) / n;
      const ca = Math.cos(a), sa = Math.sin(a);
      c.drawLine(ax + ca * (wh.r - tyre + 1.2), ay + sa * (wh.r - tyre + 1.2), ax + ca * (wh.r - 1.4), ay + sa * (wh.r - 1.4), stroke);
    }
  }

  // rim well
  setCol(fill, '#0c111c');
  c.drawCircle(ax, ay, ri, fill);

  // spokes
  const sa = 0.25 + 0.75 * sharp;
  if (wh.kind === 'alloy') {
    setCol(stroke, b.rim, sa);
    stroke.setStrokeWidth(1.4);
    for (let k = 0; k < 5; k++) {
      const a = spin + (k * Math.PI * 2) / 5;
      const hx = ax + Math.cos(a) * 2.2, hy = ay + Math.sin(a) * 2.2;
      c.drawLine(hx, hy, ax + Math.cos(a - 0.17) * (ri - 0.4), ay + Math.sin(a - 0.17) * (ri - 0.4), stroke);
      c.drawLine(hx, hy, ax + Math.cos(a + 0.17) * (ri - 0.4), ay + Math.sin(a + 0.17) * (ri - 0.4), stroke);
    }
  } else if (wh.kind === 'wire') {
    setCol(stroke, '#cfd6e2', sa * 0.85);
    stroke.setStrokeWidth(0.5);
    for (let k = 0; k < 18; k++) {
      const a = spin + (k * Math.PI * 2) / 18;
      const t = k % 2 ? 0.55 : -0.55;
      c.drawLine(ax + Math.cos(a) * 1.8, ay + Math.sin(a) * 1.8, ax + Math.cos(a + t) * ri, ay + Math.sin(a + t) * ri, stroke);
    }
  } else if (wh.kind === 'aero') {
    setCol(fill, mix(def.body2, '#000000', 0.2));
    c.drawCircle(ax, ay, ri, fill);
    setCol(stroke, def.body, 0.25);
    stroke.setStrokeWidth(0.8);
    c.drawCircle(ax, ay, ri * 0.62, stroke);
    setCol(stroke, def.accent, 0.35 + 0.55 * sharp);
    stroke.setStrokeWidth(2);
    for (let k = 0; k < 3; k++) {
      const a = spin + (k * Math.PI * 2) / 3;
      c.drawLine(ax + Math.cos(a) * ri * 0.4, ay + Math.sin(a) * ri * 0.4, ax + Math.cos(a + 0.35) * ri * 0.8, ay + Math.sin(a + 0.35) * ri * 0.8, stroke);
    }
  } else if (wh.kind === 'fat') {
    setCol(stroke, b.rim, sa);
    stroke.setStrokeWidth(2.4);
    for (let k = 0; k < 6; k++) {
      const a = spin + (k * Math.PI) / 3;
      c.drawLine(ax + Math.cos(a) * 2, ay + Math.sin(a) * 2, ax + Math.cos(a) * (ri - 0.6), ay + Math.sin(a) * (ri - 0.6), stroke);
    }
    setCol(stroke, '#2a3142');
    stroke.setStrokeWidth(1.4);
    c.drawCircle(ax, ay, ri - 0.8, stroke);
    setCol(fill, b.rim, sa);
    for (let k = 0; k < 10; k++) {
      const a = spin + (k * Math.PI) / 5;
      c.drawCircle(ax + Math.cos(a) * (ri - 0.8), ay + Math.sin(a) * (ri - 0.8), 0.5, fill);
    }
  }
  // motion blur disc
  if (blur > 0.05) {
    setCol(fill, b.rim, 0.26 * blur);
    c.drawCircle(ax, ay, ri, fill);
  }
  // brake disc + caliper
  if (wh.kind !== 'aero') {
    const rd = ri * 0.52;
    setCol(stroke, STEEL, 0.9);
    stroke.setStrokeWidth(1.3);
    c.drawCircle(ax, ay, rd, stroke);
    if (sharp > 0.3) {
      setCol(fill, '#05070c', sharp);
      for (let k = 0; k < 6; k++) {
        const a = -spin + (k * Math.PI) / 3;
        c.drawCircle(ax + Math.cos(a) * rd, ay + Math.sin(a) * rd, 0.38, fill);
      }
    }
    const ca = -2.25;
    line(c, stroke, ax + Math.cos(ca - 0.36) * rd, ay + Math.sin(ca - 0.36) * rd, ax + Math.cos(ca + 0.36) * rd, ay + Math.sin(ca + 0.36) * rd, 3, def.glow);
  }
  // rim lip + neon edge
  setCol(stroke, b.rim);
  stroke.setStrokeWidth(1.4);
  c.drawCircle(ax, ay, ri, stroke);
  if (hi) {
    setCol(glow, def.glow, 0.45);
    glow.setStrokeWidth(2.4);
    c.drawCircle(ax, ay, ri + 0.6, glow);
  }
  setCol(stroke, def.glow, 0.9);
  stroke.setStrokeWidth(0.7);
  c.drawCircle(ax, ay, ri + 1.1, stroke);
  // hub
  setCol(fill, '#1a2132');
  c.drawCircle(ax, ay, 2.5, fill);
  setCol(fill, def.glow);
  c.drawCircle(ax, ay, 1.2, fill);
}

function drawPod(c: SkCanvas, b: Built, wh: Wheel, susp: number, t: number, hi: boolean, throttle: number) {
  const { fill, stroke, soft } = paints();
  const def = b.def;
  const bob = Math.sin(t * 5.2 + wh.x * 0.3) * 0.6;
  const cy = GROUND - 8 + susp * 0.6 + bob;
  const x = wh.x;
  // plasma cushion
  const gap = GROUND - (cy + 4);
  if (hi) {
    setCol(soft, def.glow, 0.45 + 0.25 * throttle);
    c.drawOval(Skia.XYWHRect(x - 13, cy + 1, 26, gap + 5), soft);
  }
  stroke.setStrokeWidth(0.8);
  for (let k = 0; k < 3; k++) {
    const ph = (t * 2.4 + k / 3) % 1;
    const yy = cy + 4 + ph * gap;
    const ww = 14 + ph * 12;
    setCol(stroke, def.glow, (1 - ph) * 0.8);
    c.drawOval(Skia.XYWHRect(x - ww / 2, yy - 0.9, ww, 1.8), stroke);
  }
  setCol(fill, def.glow, 0.4 + 0.3 * throttle);
  c.drawOval(Skia.XYWHRect(x - 10, GROUND - 1, 20, 2), fill);
  // nacelle
  setCol(fill, '#0c111c');
  c.drawRRect(Skia.RRectXY(Skia.XYWHRect(x - 12.5, cy - 4.2, 25, 8.4), 4.2, 4.2), fill);
  setCol(stroke, def.body2);
  stroke.setStrokeWidth(1);
  c.drawRRect(Skia.RRectXY(Skia.XYWHRect(x - 12.5, cy - 4.2, 25, 8.4), 4.2, 4.2), stroke);
  line(c, stroke, x - 9, cy - 1.4, x + 8, cy - 1.4, 1.2, def.accent, 0.9);
  line(c, stroke, x - 9.5, cy + 3.4, x + 9.5, cy + 3.4, 1.6, def.glow, 0.95);
}

// ---------------------------------------------------------------- running gear

function drawCoil(c: SkCanvas, x0: number, y0: number, x1: number, y1: number, hex: string) {
  const { stroke } = paints();
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  line(c, stroke, x0, y0, x1, y1, 2.8, DARK);
  line(c, stroke, x0, y0, x1, y1, 1.1, STEEL);
  setCol(stroke, hex);
  stroke.setStrokeWidth(1);
  const n = 7;
  let px = x0 + dx * 0.12, py = y0 + dy * 0.12;
  for (let k = 1; k <= n; k++) {
    const f = 0.12 + (0.76 * k) / n;
    const side = k % 2 ? 2.1 : -2.1;
    const qx = x0 + dx * f + nx * side, qy = y0 + dy * f + ny * side;
    c.drawLine(px, py, qx, qy, stroke);
    px = qx;
    py = qy;
  }
}

/** tube with a dark outline, a coloured core and a thin highlight */
function tube(c: SkCanvas, x0: number, y0: number, x1: number, y1: number, width: number, hex: string) {
  const { stroke } = paints();
  line(c, stroke, x0, y0, x1, y1, width + 1.6, DARK);
  line(c, stroke, x0, y0, x1, y1, width, hex);
  line(c, stroke, x0, y0 - width * 0.22, x1, y1 - width * 0.22, Math.max(0.5, width * 0.25), '#ffffff', 0.3);
}

function drawRunningGear(c: SkCanvas, b: Built, susp: number) {
  const s = b.spec;
  const def = b.def;
  const ry = GROUND - s.rear.r, fy = GROUND - s.front.r;
  if (s.pivot) {
    const px = s.pivot[0], py = s.pivot[1] + susp;
    tube(c, px, py, s.rear.x, ry, 2.6, def.body2);
    if (s.shock) {
      const mx = px + (s.rear.x - px) * 0.42, my = py + (ry - py) * 0.42;
      drawCoil(c, mx, my, s.shock[0], s.shock[1] + susp, def.glow);
    }
  }
  if (s.frontArm) {
    const px = s.frontArm[0], py = s.frontArm[1] + susp;
    tube(c, px, py, s.front.x, fy, 2.6, def.body2);
    if (s.frontShock) {
      const mx = px + (s.front.x - px) * 0.55, my = py + (fy - py) * 0.55;
      drawCoil(c, mx, my, s.frontShock[0], s.frontShock[1] + susp, def.glow);
    }
  }
  if (s.head && s.fork) {
    const hx = s.head[0], hy = s.head[1] + susp;
    const dx = s.front.x - hx, dy = fy - hy;
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.min(s.fork, len - 2) / len;
    const ux = hx + dx * k, uy = hy + dy * k;
    // chrome stanchion slides into the outer tube
    const { stroke } = paints();
    line(c, stroke, ux, uy, s.front.x, fy, 3.4, DARK);
    line(c, stroke, ux, uy, s.front.x, fy, 2, '#dfe6f0');
    tube(c, hx, hy, ux, uy, 3, def.body2);
    line(c, stroke, ux - dx / len, uy - dy / len, ux + dx / len * 0.6, uy + dy / len * 0.6, 3.6, def.glow, 0.9);
  }
  if (s.fender) {
    const { stroke } = paints();
    const r = s.front.r + 2.2;
    setCol(stroke, DARK);
    stroke.setStrokeWidth(3.6);
    c.drawArc(Skia.XYWHRect(s.front.x - r, fy - r, r * 2, r * 2), -150, 105, false, stroke);
    setCol(stroke, def.body);
    stroke.setStrokeWidth(2);
    c.drawArc(Skia.XYWHRect(s.front.x - r, fy - r, r * 2, r * 2), -150, 105, false, stroke);
  }
}

function drawDrivetrain(c: SkCanvas, b: Built, throttle: number, hi: boolean) {
  const { fill, stroke, soft } = paints();
  const s = b.spec;
  const def = b.def;
  if (b.pack && b.fins && b.packCore) {
    setCol(fill, '#131a29');
    c.drawRRect(b.pack, fill);
    setCol(stroke, '#232b3d');
    stroke.setStrokeWidth(0.8);
    c.drawPath(b.fins, stroke);
    setCol(stroke, '#3a455c');
    stroke.setStrokeWidth(0.8);
    c.drawRRect(b.pack, stroke);
    setCol(fill, def.glow, 0.45 + 0.55 * throttle);
    c.drawRect(b.packCore, fill);
    if (hi && throttle > 0.05) {
      setCol(soft, def.glow, 0.55 * throttle);
      c.drawRect(b.packCore, soft);
    }
  }
  if (s.motor) {
    const [mx, my] = s.motor;
    // drive belt to the rear hub (wheel is unsprung, close enough visually)
    const ry = GROUND - s.rear.r - 0.5;
    line(c, stroke, mx, my - 3.2, s.rear.x, ry - 2.6, 1.3, '#05070c');
    line(c, stroke, mx, my + 3.2, s.rear.x, ry + 2.6, 1.3, '#05070c');
    setCol(fill, '#151c2b');
    c.drawCircle(mx, my, 4.6, fill);
    setCol(stroke, STEEL, 0.9);
    stroke.setStrokeWidth(1);
    c.drawCircle(mx, my, 4.6, stroke);
    setCol(stroke, def.glow, 0.55 + 0.45 * throttle);
    stroke.setStrokeWidth(1.2);
    c.drawCircle(mx, my, 2.4, stroke);
  }
  if (b.frame) {
    setCol(stroke, DARK);
    stroke.setStrokeWidth(3.4);
    c.drawPath(b.frame, stroke);
    setCol(stroke, def.body2);
    stroke.setStrokeWidth(1.8);
    c.drawPath(b.frame, stroke);
  }
  if (b.pipe && s.pipeTip) {
    setCol(stroke, DARK);
    stroke.setStrokeWidth(3.8);
    c.drawPath(b.pipe, stroke);
    setCol(stroke, '#8d97a8');
    stroke.setStrokeWidth(2.2);
    c.drawPath(b.pipe, stroke);
    setCol(stroke, '#e4e9f0', 0.5);
    stroke.setStrokeWidth(0.6);
    c.drawPath(b.pipe, stroke);
    const [tx, ty] = s.pipeTip;
    if (hi) {
      setCol(soft, '#ff9a3d', 0.2 + 0.5 * throttle);
      c.drawCircle(tx, ty, 4 + 3 * throttle, soft);
    }
    setCol(fill, mix('#ffb36b', def.glow, 0.3), 0.5 + 0.5 * throttle);
    c.drawCircle(tx, ty, 1.4, fill);
  }
}

function drawThruster(c: SkCanvas, b: Built, throttle: number, t: number, hi: boolean) {
  const s = b.spec;
  if (!s.thruster) return;
  const { fill, soft } = paints();
  const [tx, ty] = s.thruster;
  const flick = 0.85 + 0.15 * Math.sin(t * 61) + 0.1 * Math.sin(t * 23);
  const L = (5 + 15 * throttle) * flick;
  if (hi) {
    setCol(soft, b.def.glow, 0.5 + 0.4 * throttle);
    c.drawOval(Skia.XYWHRect(tx - L * 1.2, ty - 4, L * 1.25, 8), soft);
  }
  setCol(fill, b.def.glow, 0.9);
  c.drawOval(Skia.XYWHRect(tx - L, ty - 2.4, L + 1, 4.8), fill);
  setCol(fill, '#ffffff', 0.9);
  c.drawOval(Skia.XYWHRect(tx - L * 0.55, ty - 1.2, L * 0.55 + 1, 2.4), fill);
}

// ---------------------------------------------------------------- rider

// scratch (avoids allocations in the draw loop)
const J = {
  hx: 0, hy: 0, sx: 0, sy: 0, kx: 0, ky: 0, fx: 0, fy: 0, ex: 0, ey: 0, gx: 0, gy: 0, nx: 0, ny: 0,
  theta: 0, headTilt: 0,
};
const ikOut = [0, 0, 0, 0];

/** two-bone IK; writes joint (0,1) and end effector (2,3) */
function ik(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, sign: number) {
  const dx = bx - ax, dy = by - ay;
  let d = Math.hypot(dx, dy) || 0.001;
  const base = Math.atan2(dy, dx);
  const max = l1 + l2 - 0.05, min = Math.abs(l1 - l2) + 0.05;
  const reach = d > max ? max : d < min ? min : d;
  d = reach;
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const a = base + sign * Math.acos(cosA);
  ikOut[0] = ax + Math.cos(a) * l1;
  ikOut[1] = ay + Math.sin(a) * l1;
  ikOut[2] = ax + Math.cos(base) * d;
  ikOut[3] = ay + Math.sin(base) * d;
}

function solveRider(r: Rig, susp: number, lean: number, crouch: number) {
  J.hx = r.hip[0] - crouch * 0.25;
  J.hy = r.hip[1] + susp + crouch * 0.55;
  const th = ((r.lean + lean * 0.85) * Math.PI) / 180;
  J.theta = th;
  J.sx = J.hx + Math.sin(th) * r.torso;
  J.sy = J.hy - Math.cos(th) * r.torso;
  const nk = th - 0.42;
  J.nx = J.sx + Math.sin(nk) * (r.head + 1.4);
  J.ny = J.sy - Math.cos(nk) * (r.head + 1.4);
  J.headTilt = (r.lean + lean * 0.85 - 40) * 0.35;
  ik(J.hx, J.hy, r.peg[0], r.peg[1] + susp, r.thigh, r.shin, -1);
  J.kx = ikOut[0]; J.ky = ikOut[1]; J.fx = ikOut[2]; J.fy = ikOut[3];
  ik(J.sx, J.sy, r.grip[0], r.grip[1] + susp, r.upper, r.fore, 1);
  J.ex = ikOut[0]; J.ey = ikOut[1]; J.gx = ikOut[2]; J.gy = ikOut[3];
}

function limb(c: SkCanvas, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, w0: number, w1: number, hex: string, edge: string | null) {
  const { stroke } = paints();
  if (edge) {
    line(c, stroke, x0, y0, x1, y1, w0 + 1.7, edge, 0.6);
    line(c, stroke, x1, y1, x2, y2, w1 + 1.7, edge, 0.6);
  }
  line(c, stroke, x0, y0, x1, y1, w0, hex);
  line(c, stroke, x1, y1, x2, y2, w1, hex);
}

function drawFarLimbs(c: SkCanvas) {
  limb(c, J.hx + 1.4, J.hy - 0.8, J.kx + 1.4, J.ky - 0.8, J.fx + 1.2, J.fy - 0.6, 6, 5, SUIT_FAR, null);
  limb(c, J.sx + 1.2, J.sy - 0.6, J.ex + 1.4, J.ey - 0.8, J.gx + 1.2, J.gy - 0.6, 4.6, 4, SUIT_FAR, null);
}

function drawRider(c: SkCanvas, b: Built, hi: boolean, legs: boolean) {
  const { fill, stroke, shade } = paints();
  const def = b.def;
  const r = b.spec.rig;
  const edge = hi ? def.glow : null;
  // near leg + boot
  if (legs) {
    limb(c, J.hx, J.hy, J.kx, J.ky, J.fx, J.fy, 6.4, 5.2, SUIT, edge);
    line(c, stroke, J.kx, J.ky, J.kx, J.ky, 3.2, def.body2);
    line(c, stroke, J.fx - 1, J.fy - 0.6, J.fx + 3.6, J.fy + 0.6, 4, '#06080e');
    line(c, stroke, J.fx - 1.4, J.fy + 1.3, J.fx + 3.8, J.fy + 1.8, 1, def.glow, 0.9);
  }
  // torso with a stripe down the back of the jacket
  const ux = Math.sin(J.theta), uy = -Math.cos(J.theta);
  const bx = -Math.cos(J.theta), by = -Math.sin(J.theta);
  if (edge) line(c, stroke, J.hx, J.hy, J.sx, J.sy, 11.2, edge, 0.6);
  line(c, stroke, J.hx, J.hy, J.sx, J.sy, 9.6, SUIT);
  line(c, stroke, J.hx + ux * 2 + bx * 3, J.hy + uy * 2 + by * 3, J.sx - ux * 1.2 + bx * 3.2, J.sy - uy * 1.2 + by * 3.2, 1.5, def.body);
  line(c, stroke, J.hx + ux * 3 - bx * 3.2, J.hy + uy * 3 - by * 3.2, J.sx - bx * 3, J.sy - by * 3, 0.9, def.glow, 0.7);
  // neck
  line(c, stroke, J.sx, J.sy, J.nx, J.ny, 3.6, SUIT);
  // near arm + glove
  limb(c, J.sx, J.sy, J.ex, J.ey, J.gx, J.gy, 4.8, 4.2, SUIT, edge);
  setCol(fill, '#06080e');
  c.drawCircle(J.gx, J.gy, 2.5, fill);
  setCol(fill, def.body);
  c.drawCircle(J.gx - 0.6, J.gy - 0.7, 0.9, fill);
  // helmet
  c.save();
  c.translate(J.nx, J.ny);
  c.rotate(J.headTilt, 0, 0);
  if (edge) {
    setCol(stroke, edge, 0.6);
    stroke.setStrokeWidth(1.7);
    c.drawPath(b.helmet, stroke);
  }
  shade.setShader(b.helmetShader);
  shade.setAlphaf(1);
  c.drawPath(b.helmet, shade);
  setCol(fill, def.body2);
  c.drawPath(b.spoiler, fill);
  setCol(stroke, def.accent === '#1a1a1a' ? def.body2 : def.accent, 0.95);
  stroke.setStrokeWidth(1.1);
  c.drawPath(b.stripe, stroke);
  shade.setShader(b.visorShader);
  c.drawPath(b.visor, shade);
  shade.setShader(null);
  line(c, stroke, r.head * 0.42, -r.head * 0.36, r.head * 0.95, -r.head * 0.26, 0.8, '#ffffff', 0.85);
  setCol(stroke, '#04060b', 0.55);
  stroke.setStrokeWidth(0.7);
  c.drawPath(b.helmet, stroke);
  c.restore();
}

// ---------------------------------------------------------------- vehicle

/** Draw a vehicle in local space (caller sets the transform). */
export function drawBike(c: SkCanvas, id: BikeId, pose: BikePose): void {
  const b = build(id);
  const { def, spec } = b;
  const { fill, stroke, glow, soft, shade } = paints();
  const hi = pose.quality === 'high';
  const susp = pose.susp;
  const throttle = pose.throttle ?? 0;
  const t = pose.time ?? 0;
  const blur = Math.max(0, Math.min(0.85, ((pose.speed ?? 0) - 220) / 900));

  // under-glow and headlight beam
  if (hi) {
    setCol(soft, def.glow, 0.2 + pose.glow * 0.35);
    c.drawOval(Skia.XYWHRect(-36, 10, 72, 16), soft);
    if (pose.beam !== false) {
      c.save();
      c.translate(0, susp);
      shade.setShader(b.beamShader);
      shade.setAlphaf(1);
      c.drawPath(b.beam, shade);
      shade.setShader(null);
      c.restore();
    }
  }

  // thruster sits behind everything
  c.save();
  c.translate(0, susp);
  drawThruster(c, b, throttle, t, hi);
  c.restore();

  // wheels / pods
  if (spec.rear.kind === 'pod') {
    drawPod(c, b, spec.rear, susp, t, hi, throttle);
    drawPod(c, b, spec.front, susp, t + 0.37, hi, throttle);
  } else {
    drawWheel(c, b, spec.rear, pose.spin, blur, hi);
    drawWheel(c, b, spec.front, pose.spin * (spec.rear.r / spec.front.r), blur, hi);
  }

  drawRunningGear(c, b, susp);

  solveRider(spec.rig, susp, pose.lean ?? 0, pose.crouch ?? 0);

  c.save();
  c.translate(0, susp);
  drawDrivetrain(c, b, throttle, hi);
  c.restore();

  // far limbs peek out behind the bodywork
  if (!spec.enclosed) drawFarLimbs(c);
  if (spec.enclosed) drawRider(c, b, hi, false);

  c.save();
  c.translate(0, susp);
  // neon silhouette glow
  if (hi) {
    setCol(glow, def.glow, 0.5 + pose.glow * 0.5);
    glow.setStrokeWidth(3.2);
    c.drawPath(b.body, glow);
  }
  // bodywork
  shade.setShader(b.bodyShader);
  shade.setAlphaf(1);
  c.drawPath(b.body, shade);
  shade.setShader(null);
  if (b.panel) {
    setCol(fill, def.body2, 0.95);
    c.drawPath(b.panel, fill);
  }
  if (b.livery) {
    setCol(fill, def.accent);
    c.drawPath(b.livery, fill);
  }
  setCol(stroke, '#03050a', 0.6);
  stroke.setStrokeWidth(0.9);
  c.drawPath(b.body, stroke);
  if (b.shine) {
    setCol(stroke, '#ffffff', 0.7);
    stroke.setStrokeWidth(1);
    c.drawPath(b.shine, stroke);
  }
  if (b.seat) {
    setCol(fill, '#0d111c');
    c.drawPath(b.seat, fill);
    setCol(stroke, '#3a4458', 0.9);
    stroke.setStrokeWidth(0.6);
    c.drawPath(b.seat, stroke);
  }
  // foot pegs
  if (!spec.enclosed) line(c, stroke, spec.rig.peg[0] - 2, spec.rig.peg[1] + 1.4, spec.rig.peg[0] + 2.4, spec.rig.peg[1] + 1.4, 1.6, STEEL);
  // handlebar / riser
  if (spec.head && !spec.enclosed) {
    const [gx, gy] = spec.rig.grip;
    const [hx, hy] = spec.head;
    line(c, stroke, hx, hy, gx, gy, spec.bars ? 2.4 : 1.8, DARK);
    line(c, stroke, hx, hy, gx, gy, spec.bars ? 1.2 : 0.9, STEEL);
  }
  c.restore();

  if (!spec.enclosed) drawRider(c, b, hi, true);

  c.save();
  c.translate(0, susp);
  if (spec.wheelRim) {
    const [wx, wy] = spec.wheelRim;
    line(c, stroke, wx + 1, wy + 1, wx + 7, wy + 6, 1.6, STEEL);
    setCol(stroke, DARK);
    stroke.setStrokeWidth(2);
    c.drawOval(Skia.XYWHRect(wx - 1.4, wy - 3.6, 2.8, 7.2), stroke);
  }
  if (b.cage) {
    setCol(stroke, DARK);
    stroke.setStrokeWidth(3.2);
    c.drawPath(b.cage, stroke);
    setCol(stroke, mix(def.body2, '#ffffff', 0.15));
    stroke.setStrokeWidth(1.8);
    c.drawPath(b.cage, stroke);
    setCol(stroke, '#ffffff', 0.3);
    stroke.setStrokeWidth(0.5);
    c.drawPath(b.cage, stroke);
  }
  if (spec.lightBar) {
    const [lbx, lby] = spec.lightBar;
    setCol(fill, DARK);
    c.drawRRect(Skia.RRectXY(Skia.XYWHRect(lbx - 6, lby - 1.6, 12, 3.2), 1, 1), fill);
    setCol(fill, '#fffbe6');
    for (let k = 0; k < 4; k++) c.drawCircle(lbx - 4.2 + k * 2.8, lby, 0.9, fill);
    if (hi) {
      setCol(soft, def.glow, 0.5);
      c.drawOval(Skia.XYWHRect(lbx - 8, lby - 3, 16, 6), soft);
    }
  }
  if (b.screen) {
    setCol(fill, mix(def.glow, '#0a1020', 0.35), 0.42);
    c.drawPath(b.screen, fill);
    setCol(stroke, mix(def.glow, '#ffffff', 0.5), 0.75);
    stroke.setStrokeWidth(0.7);
    c.drawPath(b.screen, stroke);
  }
  // lights
  const [lx, ly] = spec.lamp;
  if (spec.lampRound) {
    setCol(fill, DARK);
    c.drawCircle(lx - 1, ly, spec.lampRound + 0.8, fill);
    setCol(fill, '#c9d2df');
    c.drawCircle(lx - 1, ly, spec.lampRound, fill);
    setCol(fill, '#fffbe8');
    c.drawCircle(lx - 0.2, ly, spec.lampRound * 0.65, fill);
  } else {
    line(c, stroke, lx - 2.4, ly + 0.4, lx + 0.6, ly - 0.4, 2.2, '#fffbe8');
  }
  if (hi) {
    setCol(soft, mix(def.glow, '#ffffff', 0.6), 0.75);
    c.drawCircle(lx + 1, ly, 5, soft);
  }
  setCol(fill, '#ff2d55', 0.75 + 0.25 * (1 - throttle));
  c.drawRect(b.tailRect, fill);
  if (hi) {
    setCol(soft, '#ff2d55', 0.35 + 0.35 * (1 - throttle));
    c.drawCircle(spec.tail[0], spec.tail[1], 4, soft);
  }
  c.restore();
}

/** Wheel geometry for debris and dust emitters. */
export function bikeWheels(id: BikeId): { rear: Wheel; front: Wheel } {
  const s = SPECS[id] ?? SPECS.volt;
  return { rear: s.rear, front: s.front };
}
