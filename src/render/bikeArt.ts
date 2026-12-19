// Procedural vector art for the bikes. Paths are authored in bike-local space:
// origin = centre of mass, x forward, y down, wheels touch the ground at y = 19.
// Rear/front wheel centres sit around x = -23 / +23 (physics wheelbase).

import { BlurStyle, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkCanvas, type SkPaint, type SkPath } from '@shopify/react-native-skia';
import { BIKES, type BikeDef, type BikeId } from '../data/bikes';

interface Wheel {
  x: number;
  r: number;
  kind: 'spoke' | 'disc' | 'ring' | 'knobby';
}

interface BikeShape {
  rear: Wheel;
  front: Wheel;
  /** main fairing / frame fill */
  body: string;
  /** secondary panels (darker tone) */
  panel: string;
  /** thin accent lines (stroked) */
  lines: string;
  /** mechanical strokes: fork, swingarm, exhaust (stroked, thicker) */
  mech: string;
  /** rider silhouette (filled dark) */
  rider: string;
  helmet: [number, number, number];
  visor: string;
  lamp: [number, number];
}

const GROUND = 19;

function wheel(x: number, r: number, kind: Wheel['kind'] = 'spoke'): Wheel {
  return { x, r, kind };
}

// Rider pose shared by most bikes (leaning into the bars).
const RIDER_SPORT =
  'M -15 -11 C -12 -18 -4 -26 6 -29 L 12 -27 C 14 -24 13 -21 9 -19 L 20 -15 L 19 -11 L 6 -14 ' +
  'C 2 -12 -1 -9 -2 -6 L 3 2 L 0 5 L -7 -3 C -10 -5 -13 -7 -15 -11 Z';
const RIDER_UPRIGHT =
  'M -16 -10 C -15 -20 -10 -30 -2 -33 L 4 -32 C 6 -29 5 -26 2 -24 L 14 -19 L 13 -15 L 0 -19 ' +
  'C -2 -14 -3 -10 -3 -6 L 2 3 L -1 6 L -9 -2 C -12 -4 -15 -6 -16 -10 Z';

const SHAPES: Record<BikeId, BikeShape> = {
  volt: {
    rear: wheel(-23, 12.5),
    front: wheel(23, 12.5),
    body: 'M -38 -6 L -24 -11 L -8 -10 L 0 -17 L 15 -18 L 24 -14 L 31 -22 L 37 -9 L 31 0 L 13 6 L -7 6 L -17 -1 L -31 -1 Z',
    panel: 'M -6 -9 L 1 -15 L 14 -16 L 20 -12 L 12 -4 L -2 -3 Z',
    lines: 'M -33 -5 L -10 -7 M 4 -6 L 24 -4',
    mech: 'M -4 3 L -23 6.5 M 28 -12 L 23 6.5 M -20 1 L -36 3',
    rider: RIDER_SPORT,
    helmet: [11, -31, 6.4],
    visor: 'M 12 -33 L 18 -31 L 17 -28 L 12 -29 Z',
    lamp: [36, -10],
  },
  dart: {
    rear: wheel(-23, 12.5),
    front: wheel(23, 12.5),
    body: 'M -36 -9 L -30 -13 L -10 -13 L -4 -17 L 14 -17 L 20 -12 L 14 -5 L -2 -2 L -16 -3 Z',
    panel: 'M -34 -10 L -12 -12 L -14 -8 L -33 -7 Z',
    lines: 'M -2 -15 L 13 -15 M 30 -14 L 30 -8',
    mech: 'M -6 0 L -23 6.5 M 22 -13 L 23 6.5 M -2 -2 L 8 4 L 16 1 M -18 2 L -38 0 M 20 -14 L 26 -16',
    rider: RIDER_SPORT,
    helmet: [11, -31, 6.2],
    visor: 'M 12 -33 L 17 -31 L 16 -28 L 12 -29 Z',
    lamp: [28, -12],
  },
  brute: {
    rear: wheel(-23, 14, 'disc'),
    front: wheel(25, 11),
    body: 'M -40 -4 L -34 -10 L -18 -9 L -8 -15 L 8 -16 L 14 -12 L 8 -6 L -4 -4 L -16 2 L -30 2 Z',
    panel: 'M -8 -14 L 7 -15 L 11 -12 L 6 -8 L -6 -8 Z',
    lines: 'M -36 -6 L -20 -7',
    mech: 'M -12 2 L -23 5 M 13 -16 L 25 8 M 11 -22 L 15 -16 M 6 -22 L 16 -22 M -14 4 L -40 8 M -6 0 L 4 6',
    rider: RIDER_UPRIGHT,
    helmet: [1, -35, 6.6],
    visor: 'M 2 -37 L 8 -35 L 7 -32 L 2 -33 Z',
    lamp: [17, -14],
  },
  phantom: {
    rear: wheel(-23, 12.5, 'disc'),
    front: wheel(23, 12.5, 'disc'),
    body: 'M -40 -2 L -30 -13 L -8 -11 L 2 -20 L 20 -19 L 26 -13 L 38 -16 L 34 -4 L 24 2 L 10 7 L -10 7 L -22 0 Z',
    panel: 'M -28 -11 L -12 -10 L -18 -4 L -32 -4 Z M 4 -18 L 18 -17 L 10 -10 L 0 -10 Z',
    lines: 'M -36 -3 L -22 -3 L -14 3 M 2 -6 L 26 -9',
    mech: 'M -4 4 L -23 6.5 M 27 -10 L 23 6.5',
    rider: RIDER_SPORT,
    helmet: [11, -31, 6.4],
    visor: 'M 11 -34 L 18 -31 L 16 -28 L 11 -29 Z',
    lamp: [36, -12],
  },
  comet: {
    rear: wheel(-23, 12.5, 'disc'),
    front: wheel(23, 12.5, 'disc'),
    body: 'M -42 -2 C -40 -14 -28 -16 -16 -14 L -4 -16 C 10 -22 30 -20 40 -8 C 42 -2 38 4 28 6 L -20 7 C -32 7 -42 4 -42 -2 Z',
    panel: 'M -38 -3 C -34 -10 -26 -11 -18 -10 L -18 4 L -32 4 C -36 3 -38 0 -38 -3 Z M 14 -14 C 24 -14 32 -10 34 -6 L 22 -4 Z',
    lines: 'M -14 -2 L 20 -2 M -14 2 L 16 2',
    mech: '',
    rider: RIDER_SPORT,
    helmet: [10, -30, 6.4],
    visor: 'M 11 -32 L 17 -30 L 16 -27 L 11 -28 Z',
    lamp: [39, -6],
  },
  hornet: {
    rear: wheel(-24, 13, 'knobby'),
    front: wheel(25, 13, 'knobby'),
    body: 'M -38 -16 L -20 -14 L -8 -12 L 2 -18 L 14 -18 L 18 -12 L 8 -6 L -6 -4 L -18 -6 Z',
    panel: 'M 18 -22 L 36 -18 L 34 -14 L 20 -16 Z M -4 -10 L 4 -6 L -2 -2 L -8 -6 Z',
    lines: 'M -34 -15 L -20 -13 M 4 -16 L 12 -16',
    mech: 'M -6 -2 L -24 6 M 16 -16 L 25 6 M 14 -20 L 20 -24 M -10 -6 L -30 -10',
    rider: RIDER_UPRIGHT,
    helmet: [2, -36, 6.8],
    visor: 'M 3 -38 L 10 -36 L 9 -33 L 3 -34 Z',
    lamp: [21, -17],
  },
  specter: {
    rear: wheel(-23, 12.5, 'ring'),
    front: wheel(23, 12.5, 'ring'),
    body: 'M -36 -8 C -30 -16 -12 -14 0 -18 C 14 -22 30 -20 36 -10 C 30 -4 16 -2 0 -2 C -14 -2 -28 -2 -36 -8 Z',
    panel: 'M -30 -8 C -22 -12 -10 -11 -2 -12 L -6 -6 C -16 -6 -24 -6 -30 -8 Z',
    lines: 'M 2 -12 C 14 -15 24 -14 30 -11',
    mech: 'M -12 -4 L -23 6.5 M 18 -6 L 23 6.5',
    rider: RIDER_SPORT,
    helmet: [10, -31, 6.4],
    visor: 'M 11 -33 L 17 -31 L 16 -28 L 11 -29 Z',
    lamp: [35, -11],
  },
  nova: {
    rear: wheel(-23, 12.5, 'disc'),
    front: wheel(23, 12.5),
    body: 'M -40 -8 L -26 -12 L -10 -11 L -2 -19 L 16 -20 L 26 -15 L 34 -24 L 40 -10 L 33 1 L 14 7 L -8 7 L -18 0 L -32 -1 Z',
    panel: 'M -38 -8 L -26 -11 L -22 -6 L -34 -4 Z M 0 -17 L 15 -18 L 22 -13 L 6 -11 Z',
    lines: 'M -30 -4 L -10 -6 L 0 -2 L 28 -3 M 32 -18 L 37 -10',
    mech: 'M -4 3 L -23 6.5 M 29 -12 L 23 6.5 M -20 1 L -38 4',
    rider: RIDER_SPORT,
    helmet: [11, -32, 6.4],
    visor: 'M 12 -34 L 18 -32 L 17 -29 L 12 -30 Z',
    lamp: [39, -11],
  },
};

interface BuiltBike {
  def: BikeDef;
  shape: BikeShape;
  body: SkPath;
  panel: SkPath;
  lines: SkPath | null;
  mech: SkPath | null;
  rider: SkPath;
  visor: SkPath;
  helmet: SkPath;
  /** body outline used for the glow */
  silhouette: SkPath;
  /** rider + helmet outline (glow follows the rider's lean) */
  riderSil: SkPath;
}

const cache = new Map<BikeId, BuiltBike>();

function svg(d: string): SkPath {
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error('bad bike path: ' + d.slice(0, 30));
  return p;
}

function build(id: BikeId): BuiltBike {
  let b = cache.get(id);
  if (b) return b;
  const def = BIKES.find((x) => x.id === id) ?? BIKES[0];
  const shape = SHAPES[def.id];
  const helmet = Skia.PathBuilder.Make().addCircle(shape.helmet[0], shape.helmet[1], shape.helmet[2]).build();
  const silhouette = svg(shape.body);
  const riderSil = Skia.PathBuilder.MakeFromPath(svg(shape.rider))
    .addCircle(shape.helmet[0], shape.helmet[1], shape.helmet[2])
    .build();
  b = {
    def,
    shape,
    body: svg(shape.body),
    panel: svg(shape.panel),
    lines: shape.lines ? svg(shape.lines) : null,
    mech: shape.mech ? svg(shape.mech) : null,
    rider: svg(shape.rider),
    visor: svg(shape.visor),
    helmet,
    silhouette,
    riderSil,
  };
  cache.set(id, b);
  return b;
}

// Shared paints (mutated per draw; the renderer is single-threaded).
let P: {
  fill: SkPaint;
  stroke: SkPaint;
  glow: SkPaint;
  soft: SkPaint;
} | null = null;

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
  glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const soft = Skia.Paint();
  soft.setAntiAlias(true);
  soft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 8, true));
  P = { fill, stroke, glow, soft };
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

export interface BikePose {
  spin: number; // wheel rotation (rad)
  susp: number; // suspension compression (visual units)
  glow: number; // 0..1 extra glow (boost / perfect)
  quality: 'high' | 'low';
  /** rider lean in degrees (+ = forward over the bars) */
  lean?: number;
  /** rider crouch (visual units, + = lower) */
  crouch?: number;
}

/** hip pivot of the rider in bike space */
const HIP_X = -3;
const HIP_Y = -5;

function drawWheel(c: SkCanvas, w: Wheel, cy: number, def: BikeDef, spin: number, quality: string) {
  const p = paints();
  const { stroke, fill, glow } = p;
  // tyre
  setCol(stroke, '#05070d');
  stroke.setStrokeWidth(4.6);
  c.drawCircle(w.x, cy, w.r - 2.1, stroke);
  if (w.kind === 'ring') {
    if (quality === 'high') {
      setCol(glow, def.glow, 0.9);
      glow.setStrokeWidth(4);
      c.drawCircle(w.x, cy, w.r - 2, glow);
    }
    setCol(stroke, def.accent);
    stroke.setStrokeWidth(2.2);
    c.drawCircle(w.x, cy, w.r - 2, stroke);
    setCol(stroke, def.glow, 0.45);
    stroke.setStrokeWidth(1);
    c.drawCircle(w.x, cy, w.r - 6, stroke);
    return;
  }
  // neon rim
  setCol(stroke, def.glow);
  stroke.setStrokeWidth(1.6);
  c.drawCircle(w.x, cy, w.r - 4.4, stroke);
  if (w.kind === 'knobby') {
    setCol(stroke, '#1b1f2b');
    stroke.setStrokeWidth(2.2);
    for (let i = 0; i < 10; i++) {
      const a = spin + (i * Math.PI) / 5;
      const ca = Math.cos(a), sa = Math.sin(a);
      c.drawLine(w.x + ca * (w.r - 0.6), cy + sa * (w.r - 0.6), w.x + ca * (w.r + 1.3), cy + sa * (w.r + 1.3), stroke);
    }
  }
  if (w.kind === 'disc') {
    setCol(fill, def.body2, 0.85);
    c.drawCircle(w.x, cy, w.r - 5.4, fill);
    setCol(stroke, def.accent, 0.8);
    stroke.setStrokeWidth(1.4);
    const a = spin;
    for (let i = 0; i < 3; i++) {
      const aa = a + (i * Math.PI * 2) / 3;
      c.drawLine(w.x + Math.cos(aa) * 2.5, cy + Math.sin(aa) * 2.5, w.x + Math.cos(aa) * (w.r - 6), cy + Math.sin(aa) * (w.r - 6), stroke);
    }
  } else {
    setCol(stroke, def.accent, 0.75);
    stroke.setStrokeWidth(1.1);
    for (let i = 0; i < 5; i++) {
      const a = spin + (i * Math.PI * 2) / 5;
      c.drawLine(w.x, cy, w.x + Math.cos(a) * (w.r - 5), cy + Math.sin(a) * (w.r - 5), stroke);
    }
  }
  setCol(fill, def.glow);
  c.drawCircle(w.x, cy, 2.4, fill);
}

/** Draw a bike in local space (caller sets the transform). */
export function drawBike(c: SkCanvas, id: BikeId, pose: BikePose): void {
  const b = build(id);
  const { def, shape } = b;
  const { fill, stroke, glow, soft } = paints();
  const hi = pose.quality === 'high';

  // under-glow
  if (hi) {
    setCol(soft, def.glow, 0.22 + pose.glow * 0.35);
    c.drawOval(Skia.XYWHRect(-34, 8, 68, 16), soft);
  }

  // wheels (bottom fixed on the ground, body above moves with suspension)
  drawWheel(c, shape.rear, GROUND - shape.rear.r, def, pose.spin, pose.quality);
  drawWheel(c, shape.front, GROUND - shape.front.r, def, pose.spin * (shape.rear.r / shape.front.r), pose.quality);

  c.save();
  c.translate(0, pose.susp);

  if (b.mech) {
    setCol(stroke, '#0a0d16');
    stroke.setStrokeWidth(3.6);
    c.drawPath(b.mech, stroke);
    setCol(stroke, def.body2);
    stroke.setStrokeWidth(1.8);
    c.drawPath(b.mech, stroke);
  }

  // neon silhouette glow
  if (hi) {
    setCol(glow, def.glow, 0.55 + pose.glow * 0.45);
    glow.setStrokeWidth(3.2);
    c.drawPath(b.silhouette, glow);
  }

  // rider (leans and crouches around the hip)
  c.save();
  const lean = pose.lean ?? 0;
  const crouch = pose.crouch ?? 0;
  if (crouch) c.translate(0, crouch);
  if (lean) c.rotate(lean, HIP_X, HIP_Y);
  if (hi) {
    setCol(glow, def.glow, 0.45 + pose.glow * 0.45);
    glow.setStrokeWidth(2.6);
    c.drawPath(b.riderSil, glow);
  }
  setCol(fill, '#0b0f1c');
  c.drawPath(b.rider, fill);
  c.drawPath(b.helmet, fill);
  setCol(stroke, def.glow, 0.85);
  stroke.setStrokeWidth(1);
  c.drawPath(b.rider, stroke);
  c.drawPath(b.helmet, stroke);
  setCol(fill, def.accent);
  c.drawPath(b.visor, fill);
  c.restore();

  // body
  setCol(fill, def.body);
  c.drawPath(b.body, fill);
  setCol(fill, def.body2);
  c.drawPath(b.panel, fill);
  if (b.lines) {
    setCol(stroke, def.accent, 0.95);
    stroke.setStrokeWidth(1.2);
    c.drawPath(b.lines, stroke);
  }
  setCol(stroke, '#ffffff', 0.55);
  stroke.setStrokeWidth(0.8);
  c.drawPath(b.body, stroke);

  // headlight
  setCol(fill, '#ffffff');
  c.drawCircle(shape.lamp[0], shape.lamp[1], 1.8, fill);
  if (hi) {
    setCol(soft, def.glow, 0.7);
    c.drawCircle(shape.lamp[0] + 2, shape.lamp[1], 5, soft);
  }
  c.restore();
}

/** Wheel geometry for debris and dust emitters. */
export function bikeWheels(id: BikeId): { rear: Wheel; front: Wheel } {
  const s = SHAPES[id] ?? SHAPES.volt;
  return { rear: s.rear, front: s.front };
}
