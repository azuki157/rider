// Screen-space backdrop: sky gradient, stars, world landmark, parallax silhouettes, haze and
// ambient weather. Geometry is generated once per (theme, viewport) and reused every frame.

import {
  BlurStyle, PaintStyle, PointMode, Skia, TileMode, StrokeCap,
  type SkCanvas, type SkMaskFilter, type SkPaint, type SkPath, type SkPathBuilder, type SkPoint, type SkShader,
} from '@shopify/react-native-skia';
import { Rng, approach, clamp } from '../engine/math';
import type { Camera } from '../game/camera';
import type { Theme } from './themes';
import { col } from './bikeArt';

interface Layer {
  fill: SkPath;
  rim: SkPath;
  detail: SkPath | null;
  lights: SkPath | null;
  tileW: number;
  factor: number;
  color: string;
  rimColor: string;
}

interface Flake {
  x: number;
  y: number;
  z: number; // depth 0.3..1
  p: number; // phase
}

export class Background {
  private theme: Theme | null = null;
  private w = 0;
  private h = 0;
  private sky: SkShader | null = null;
  private haze: SkShader | null = null;
  private vignette: SkShader | null = null;
  private stars: SkPoint[][] = [];
  private layers: Layer[] = [];
  private flakes: Flake[] = [];
  private landmark: { a: SkPath; b: SkPath; shaderA: SkShader | null; shaderB: SkShader | null } | null = null;
  private fill: SkPaint;
  private stroke: SkPaint;
  private soft: SkPaint;
  private glow: SkPaint;
  private auroraBlur: SkMaskFilter;
  private points: SkPaint;
  private refY = 0;
  private refInit = false;
  quality: 'high' | 'low' = 'high';

  constructor() {
    this.fill = Skia.Paint();
    this.fill.setAntiAlias(true);
    this.stroke = Skia.Paint();
    this.stroke.setAntiAlias(true);
    this.stroke.setStyle(PaintStyle.Stroke);
    this.stroke.setStrokeCap(StrokeCap.Round);
    this.soft = Skia.Paint();
    this.soft.setAntiAlias(true);
    this.soft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 30, true));
    this.glow = Skia.Paint();
    this.glow.setAntiAlias(true);
    this.glow.setStyle(PaintStyle.Stroke);
    this.glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 6, true));
    this.auroraBlur = Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 10, true);
    this.points = Skia.Paint();
    this.points.setAntiAlias(true);
    this.points.setStyle(PaintStyle.Stroke);
    this.points.setStrokeCap(StrokeCap.Round);
  }

  configure(theme: Theme, w: number, h: number): void {
    if (this.theme === theme && this.w === w && this.h === h) return;
    this.theme = theme;
    this.w = w;
    this.h = h;
    const rng = new Rng(theme.id.length * 977 + 13);
    this.sky = Skia.Shader.MakeLinearGradient(
      Skia.Point(0, 0), Skia.Point(0, h),
      theme.sky.map((c) => Skia.Color(c)), theme.skyStops, TileMode.Clamp,
    );
    this.haze = Skia.Shader.MakeLinearGradient(
      Skia.Point(0, h * 0.42), Skia.Point(0, h * 0.8),
      [Skia.Color(theme.haze + '00'), Skia.Color(theme.haze + '55'), Skia.Color(theme.haze + '00')],
      [0, 0.55, 1], TileMode.Clamp,
    );
    this.vignette = Skia.Shader.MakeRadialGradient(
      Skia.Point(w / 2, h * 0.5), Math.max(w, h) * 0.75,
      [Skia.Color('#00000000'), Skia.Color('#00000000'), Skia.Color('#000000aa')],
      [0, 0.6, 1], TileMode.Clamp,
    );
    // stars in 3 brightness groups
    this.stars = [[], [], []];
    for (let i = 0; i < theme.stars; i++) {
      const y = Math.pow(rng.next(), 1.6) * h * 0.75;
      this.stars[i % 3].push(Skia.Point(rng.next() * w, y));
    }
    this.layers = theme.layers.map((L, i) => this.buildLayer(theme, L, i, rng));
    this.landmark = this.buildLandmark(theme, rng);
    this.flakes = [];
    const n = theme.ambient === 'rain' ? 70 : theme.ambient === 'motes' ? 50 : 60;
    for (let i = 0; i < n; i++) this.flakes.push({ x: rng.next() * w, y: rng.next() * h, z: 0.3 + rng.next() * 0.7, p: rng.next() * 6.28 });
  }

  private buildLayer(theme: Theme, L: Theme['layers'][number], idx: number, rng: Rng): Layer {
    const h = this.h;
    const tileW = Math.max(this.w * 1.6, 700);
    const scale = h / 844;
    const height = L.height * scale;
    const base = h * L.base;
    const fill = Skia.PathBuilder.Make();
    const rim = Skia.PathBuilder.Make();
    let detail: SkPathBuilder | null = null;
    let lights: SkPathBuilder | null = null;
    const bottom = h * 2.2;
    const style = theme.landmark;
    if (style === 'skyline') {
      // city blocks
      lights = Skia.PathBuilder.Make();
      fill.moveTo(0, bottom);
      let x = 0;
      while (x < tileW) {
        const bw = (24 + rng.next() * 46) * scale * (1 - idx * 0.12);
        const bh = height * (0.35 + rng.next() * 0.65);
        const top = base - bh;
        fill.lineTo(x, top);
        // occasional spire
        if (rng.chance(0.18)) {
          fill.lineTo(x + bw * 0.45, top);
          fill.lineTo(x + bw * 0.5, top - 30 * scale);
          fill.lineTo(x + bw * 0.55, top);
        }
        fill.lineTo(x + bw, top);
        rim.moveTo(x, top);
        rim.lineTo(x + bw, top);
        // windows
        const cols = Math.floor(bw / (7 * scale));
        const rows = Math.floor(bh / (9 * scale));
        for (let r = 1; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (rng.chance(0.22)) lights.addRect(Skia.XYWHRect(x + 3 * scale + c * 7 * scale, top + r * 9 * scale, 3 * scale, 4 * scale));
          }
        }
        x += bw + rng.next() * 6 * scale;
      }
      fill.lineTo(tileW, base);
      fill.lineTo(tileW, bottom);
      fill.close();
    } else {
      // ridge line: mountains (rough) / dunes (smooth) / floating rocks (nebula)
      const steps = style === 'sun' ? 28 : 40;
      const pts: [number, number][] = [];
      const seeds = [rng.range(0, 6), rng.range(0, 6), rng.range(0, 6)];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = t * tileW;
        // periodic so tiles join seamlessly
        const a = t * Math.PI * 2;
        let y =
          Math.sin(a * 2 + seeds[0]) * 0.45 + Math.sin(a * 3 + seeds[1]) * 0.3 + Math.sin(a * 5 + seeds[2]) * 0.18;
        if (L.rough > 0.4 && style !== 'planet') {
          // jagged peaks
          y += (i % 2 === 0 ? 1 : -1) * L.rough * 0.25 * (0.5 + Math.abs(Math.sin(a * 7 + seeds[0])));
        }
        pts.push([x, base - height * (0.55 + y * 0.45)]);
      }
      pts[pts.length - 1][1] = pts[0][1];
      if (style === 'planet') {
        // floating asteroids instead of a ground line
        detail = Skia.PathBuilder.Make();
        for (let k = 0; k < 7; k++) {
          const cx = rng.next() * tileW;
          const cy = base - height * rng.range(0.2, 1.4);
          const r = rng.range(14, 46) * scale * (1 + idx * 0.25);
          const sides = rng.int(6, 9);
          for (let sI = 0; sI <= sides; sI++) {
            const ang = (sI / sides) * Math.PI * 2;
            const rr = r * rng.range(0.7, 1.1);
            const px = cx + Math.cos(ang) * rr, py = cy + Math.sin(ang) * rr * 0.75;
            if (sI === 0) fill.moveTo(px, py);
            else fill.lineTo(px, py);
          }
          fill.close();
          rim.addArc(Skia.XYWHRect(cx - r, cy - r * 0.75, r * 2, r * 1.5), 200, 110);
        }
        // a low dusty band
        fill.moveTo(0, bottom);
        for (const [x, y] of pts) fill.lineTo(x, y + height * 0.8);
        fill.lineTo(tileW, bottom);
        fill.close();
      } else {
        fill.moveTo(0, bottom);
        for (const [x, y] of pts) fill.lineTo(x, y);
        fill.lineTo(tileW, bottom);
        fill.close();
        rim.moveTo(pts[0][0], pts[0][1]);
        for (const [x, y] of pts) rim.lineTo(x, y);
        if (style === 'aurora') {
          // low-poly facets: lighter triangles hanging from each peak
          detail = Skia.PathBuilder.Make();
          for (let i = 1; i < pts.length - 1; i++) {
            if (pts[i][1] < pts[i - 1][1] && pts[i][1] < pts[i + 1][1]) {
              const [px, py] = pts[i];
              detail.moveTo(px, py);
              detail.lineTo(px + 26 * scale, py + height * 0.32);
              detail.lineTo(px - 8 * scale, py + height * 0.22);
              detail.close();
            }
          }
        }
      }
    }
    return {
      fill: fill.build(), rim: rim.build(), detail: detail ? detail.build() : null, lights: lights ? lights.build() : null,
      tileW, factor: L.factor, color: L.color, rimColor: L.rim,
    };
  }

  private buildLandmark(theme: Theme, rng: Rng) {
    const w = this.w, h = this.h;
    const a = Skia.PathBuilder.Make();
    const b = Skia.PathBuilder.Make();
    let shaderA: SkShader | null = null;
    let shaderB: SkShader | null = null;
    if (theme.landmark === 'aurora') {
      // two curtains of light (bands), shaded top->bottom
      for (let k = 0; k < 2; k++) {
        const p = k === 0 ? a : b;
        const y0 = h * (0.16 + k * 0.1);
        const amp = h * 0.05;
        const thick = h * (0.16 - k * 0.04);
        const ph = rng.range(0, 6);
        p.moveTo(-40, y0);
        for (let i = 0; i <= 24; i++) {
          const x = -40 + (i / 24) * (w * 2 + 80);
          p.lineTo(x, y0 + Math.sin(i * 0.55 + ph) * amp + Math.sin(i * 1.3 + ph) * amp * 0.3);
        }
        for (let i = 24; i >= 0; i--) {
          const x = -40 + (i / 24) * (w * 2 + 80);
          p.lineTo(x, y0 + thick + Math.sin(i * 0.55 + ph + 0.4) * amp * 1.2);
        }
        p.close();
      }
      shaderA = Skia.Shader.MakeLinearGradient(Skia.Point(0, h * 0.1), Skia.Point(0, h * 0.36),
        [Skia.Color('#3cffc400'), Skia.Color('#3cffc4aa'), Skia.Color('#2be0ff22')], [0, 0.55, 1], TileMode.Clamp);
      shaderB = Skia.Shader.MakeLinearGradient(Skia.Point(0, h * 0.22), Skia.Point(0, h * 0.42),
        [Skia.Color('#b46bff00'), Skia.Color('#b46bff88'), Skia.Color('#ff6bd400')], [0, 0.5, 1], TileMode.Clamp);
    } else if (theme.landmark === 'sun') {
      const r = Math.min(w * 0.42, h * 0.2);
      const cx = w * 0.62, cy = h * 0.5;
      a.addCircle(cx, cy, r);
      // horizontal cut-outs on the lower half
      for (let i = 0; i < 6; i++) {
        const y = cy + r * 0.12 + i * r * 0.15;
        const t = 2 + i * 1.6;
        b.addRect(Skia.XYWHRect(cx - r - 2, y, r * 2 + 4, t));
      }
      shaderA = Skia.Shader.MakeLinearGradient(Skia.Point(0, cy - r), Skia.Point(0, cy + r),
        [Skia.Color('#fff2a8'), Skia.Color('#ffb347'), Skia.Color('#ff3d77')], [0, 0.45, 1], TileMode.Clamp);
    } else if (theme.landmark === 'skyline') {
      const r = Math.min(w * 0.22, h * 0.11);
      a.addCircle(w * 0.72, h * 0.22, r);
      shaderA = Skia.Shader.MakeRadialGradient(Skia.Point(w * 0.68, h * 0.2), r * 1.2,
        [Skia.Color('#ffe6f6'), Skia.Color('#ff9ad0'), Skia.Color('#b34aa0')], [0, 0.6, 1], TileMode.Clamp);
      // beams of distant searchlights
      for (let i = 0; i < 3; i++) {
        const x = w * (0.15 + i * 0.32);
        b.moveTo(x, h * 0.72);
        b.lineTo(x - w * 0.12 + i * 20, 0);
        b.lineTo(x - w * 0.06 + i * 20, 0);
        b.close();
      }
      shaderB = Skia.Shader.MakeLinearGradient(Skia.Point(0, h * 0.72), Skia.Point(0, 0),
        [Skia.Color('#7d3cff44'), Skia.Color('#7d3cff00')], [0, 1], TileMode.Clamp);
    } else {
      const r = Math.min(w * 0.3, h * 0.14);
      const cx = w * 0.7, cy = h * 0.24;
      a.addCircle(cx, cy, r);
      b.addOval(Skia.XYWHRect(cx - r * 1.9, cy - r * 0.32, r * 3.8, r * 0.64));
      shaderA = Skia.Shader.MakeLinearGradient(Skia.Point(cx - r, cy - r), Skia.Point(cx + r, cy + r),
        [Skia.Color('#9fd8ff'), Skia.Color('#6a4cff'), Skia.Color('#1a0b3a')], [0, 0.5, 1], TileMode.Clamp);
    }
    return { a: a.build(), b: b.build(), shaderA, shaderB };
  }

  /** Draw the sky and far scenery (behind the track). */
  drawBack(c: SkCanvas, cam: Camera, time: number, dt: number): void {
    const t = this.theme!;
    const w = this.w, h = this.h;
    const { fill, stroke, soft, points } = this;
    if (!this.refInit) {
      this.refY = cam.y;
      this.refInit = true;
    }
    this.refY = approach(this.refY, cam.y, 0.35, dt);
    const dy = clamp((cam.y - this.refY) * cam.zoom, -h * 0.5, h * 0.5);

    fill.setShader(this.sky);
    fill.setAlphaf(1);
    c.drawRect(Skia.XYWHRect(0, 0, w, h), fill);
    fill.setShader(null);

    // stars (gentle twinkle per group)
    const sOff = -dy * 0.03;
    c.save();
    c.translate(0, sOff);
    for (let g = 0; g < 3; g++) {
      if (!this.stars[g].length) continue;
      points.setColor(col('#ffffff') as never);
      points.setAlphaf(0.35 + 0.35 * (0.5 + 0.5 * Math.sin(time * (0.7 + g * 0.5) + g * 2)));
      points.setStrokeWidth(g === 0 ? 2.2 : 1.4);
      c.drawPoints(PointMode.Points, this.stars[g], points);
    }
    c.restore();

    // landmark
    const L = this.landmark!;
    const lOff = -dy * 0.06;
    c.save();
    c.translate(0, lOff);
    if (t.landmark === 'aurora') {
      const sway = Math.sin(time * 0.15) * w * 0.25 - ((cam.x * cam.zoom * 0.02) % w);
      c.save();
      c.translate(sway - w * 0.3, 0);
      fill.setShader(L.shaderA);
      fill.setAlphaf(0.75 + 0.25 * Math.sin(time * 0.6));
      if (this.quality === 'high') fill.setMaskFilter(this.auroraBlur);
      c.drawPath(L.a, fill);
      fill.setShader(L.shaderB);
      fill.setAlphaf(0.6 + 0.3 * Math.sin(time * 0.43 + 1));
      c.drawPath(L.b, fill);
      fill.setMaskFilter(null);
      fill.setShader(null);
      c.restore();
    } else if (t.landmark === 'sun') {
      soft.setColor(col('#ff7a4a') as never);
      soft.setAlphaf(0.55);
      const r = Math.min(w * 0.42, h * 0.2);
      c.drawCircle(w * 0.62, h * 0.5, r * 1.25, soft);
      fill.setShader(L.shaderA);
      c.drawPath(L.a, fill);
      fill.setShader(null);
      fill.setColor(col(t.sky[2]) as never);
      fill.setAlphaf(1);
      c.drawPath(L.b, fill);
    } else if (t.landmark === 'skyline') {
      fill.setShader(L.shaderB);
      fill.setAlphaf(0.6 + 0.4 * Math.sin(time * 0.5));
      c.save();
      c.rotate(Math.sin(time * 0.3) * 6, w * 0.5, h * 0.72);
      c.drawPath(L.b, fill);
      c.restore();
      soft.setColor(col('#ff8acb') as never);
      soft.setAlphaf(0.45);
      c.drawCircle(w * 0.72, h * 0.22, Math.min(w * 0.22, h * 0.11) * 1.3, soft);
      fill.setShader(L.shaderA);
      fill.setAlphaf(1);
      c.drawPath(L.a, fill);
      fill.setShader(null);
    } else {
      // nebula clouds
      if (this.quality === 'high') {
        soft.setColor(col('#ff4fd8') as never);
        soft.setAlphaf(0.18);
        c.drawCircle(w * 0.2, h * 0.3, w * 0.45, soft);
        soft.setColor(col('#4f7bff') as never);
        soft.setAlphaf(0.2);
        c.drawCircle(w * 0.85, h * 0.45, w * 0.5, soft);
      }
      fill.setShader(L.shaderA);
      fill.setAlphaf(1);
      c.drawPath(L.a, fill);
      fill.setShader(null);
      stroke.setColor(col('#c9b6ff') as never);
      stroke.setAlphaf(0.55);
      stroke.setStrokeWidth(3);
      c.drawPath(L.b, stroke);
    }
    c.restore();

    // haze band
    fill.setShader(this.haze);
    fill.setAlphaf(1);
    c.save();
    c.translate(0, -dy * 0.1);
    c.drawRect(Skia.XYWHRect(0, 0, w, h * 1.5), fill);
    c.restore();
    fill.setShader(null);

    // parallax layers
    for (const ly of this.layers) {
      const off = (cam.x * cam.zoom * ly.factor) % ly.tileW;
      const oy = -dy * ly.factor * 1.6;
      for (let k = -1; k <= Math.ceil(w / ly.tileW) + 1; k++) {
        const x = k * ly.tileW - off;
        if (x > w || x + ly.tileW < 0) continue;
        c.save();
        c.translate(x, oy);
        fill.setColor(col(ly.color) as never);
        fill.setAlphaf(1);
        c.drawPath(ly.fill, fill);
        if (ly.detail) {
          fill.setColor(col(ly.rimColor) as never);
          fill.setAlphaf(t.landmark === 'planet' ? 0.08 : 0.12);
          c.drawPath(ly.detail, fill);
        }
        if (ly.lights) {
          fill.setColor(col(ly.rimColor) as never);
          fill.setAlphaf(0.55);
          c.drawPath(ly.lights, fill);
        }
        stroke.setColor(col(ly.rimColor) as never);
        stroke.setAlphaf(0.5);
        stroke.setStrokeWidth(1.4);
        c.drawPath(ly.rim, stroke);
        c.restore();
      }
    }
  }

  /** Weather in front of the world, vignette on top. */
  drawFront(c: SkCanvas, cam: Camera, time: number, dt: number, camDX: number): void {
    const t = this.theme!;
    const w = this.w, h = this.h;
    const { fill, stroke } = this;
    const amb = t.ambient;
    const color = amb === 'snow' ? '#e8fbff' : amb === 'embers' ? '#ffb36b' : amb === 'rain' ? '#c9a0ff' : '#d8c8ff';
    stroke.setColor(col(color) as never);
    fill.setColor(col(color) as never);
    for (const f of this.flakes) {
      // advance
      if (amb === 'snow') {
        f.y += (30 + 50 * f.z) * dt;
        f.x += Math.sin(time * 0.8 + f.p) * 14 * dt - camDX * f.z * 0.6;
      } else if (amb === 'embers') {
        f.y -= (14 + 30 * f.z) * dt;
        f.x += Math.sin(time * 1.3 + f.p) * 20 * dt - camDX * f.z * 0.6;
      } else if (amb === 'rain') {
        f.y += (520 + 380 * f.z) * dt;
        f.x += -120 * dt - camDX * f.z * 0.6;
      } else {
        f.y += Math.sin(time * 0.4 + f.p) * 6 * dt;
        f.x += -camDX * f.z * 0.6 + 6 * dt;
      }
      if (f.y > h + 10) f.y -= h + 20;
      if (f.y < -10) f.y += h + 20;
      if (f.x < -10) f.x += w + 20;
      if (f.x > w + 10) f.x -= w + 20;
      const a = (0.25 + 0.45 * f.z) * (amb === 'motes' ? 0.5 + 0.5 * Math.sin(time * 2 + f.p) : 1);
      if (amb === 'rain') {
        stroke.setAlphaf(a * 0.6);
        stroke.setStrokeWidth(1 * f.z + 0.4);
        c.drawLine(f.x, f.y, f.x - 5 * f.z, f.y + 22 * f.z, stroke);
      } else {
        fill.setAlphaf(a);
        c.drawCircle(f.x, f.y, (amb === 'snow' ? 1.6 : 1.2) + f.z * 1.6, fill);
      }
    }
    fill.setShader(this.vignette);
    fill.setAlphaf(1);
    c.drawRect(Skia.XYWHRect(0, 0, w, h), fill);
    fill.setShader(null);
  }
}
