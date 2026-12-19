// Records one frame of the game into an SkPicture. Runs on the JS thread; the picture is handed
// to the UI thread through a shared value, so React never re-renders during gameplay.

import {
  BlurStyle, PaintStyle, Skia, StrokeCap, StrokeJoin, TileMode,
  type SkCanvas, type SkFont, type SkPaint, type SkPath, type SkPicture, type SkShader, type SkTypeface,
} from '@shopify/react-native-skia';
import { TAU, clamp, easeOutBack, hash2, smoothstep } from '../engine/math';
import { samplePiece, newSample, type Piece } from '../engine/track';
import { TUNING as T } from '../engine/tuning';
import type { GameSession } from '../game/session';
import { PK } from '../game/fx';
import { Background } from './background';
import { col, drawBike } from './bikeArt';
import { placeProps, propSet, type PlacedProp } from './decor';
import { THEMES, type Theme } from './themes';
import { bikeById, type TrailId } from '../data/bikes';

interface PieceCache {
  line: SkPath;
  fill: SkPath | null;
  shader: SkShader | null;
  props: PlacedProp[] | null;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const GEM_PATH = 'M 0 -13 L 9 -3 L 0 13 L -9 -3 Z';
const GEM_FACETS = 'M -9 -3 L 9 -3 M 0 -13 L -3 -3 L 0 13 M 0 -13 L 3 -3 L 0 13';
const CHEVRON = 'M -9 -7 L 1 0 L -9 7 L -5 7 L 5 0 L -5 -7 Z';

export class Renderer {
  private bg = new Background();
  private theme: Theme = THEMES.aurora;
  private w = 0;
  private h = 0;
  insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  quality: 'high' | 'low' = 'high';
  private display: SkTypeface | null = null;
  private fonts = new Map<number, SkFont>();
  private recorder = Skia.PictureRecorder();
  private sample = newSample();

  private fill: SkPaint;
  private stroke: SkPaint;
  private glowStroke: SkPaint;
  private soft: SkPaint;
  private add: SkPaint;
  private text: SkPaint;
  private gemPath: SkPath;
  private gemFacets: SkPath;
  private chevron: SkPath;
  private spikes: SkPath;
  private shard: SkPath = Skia.Path.MakeFromSVGString('M -1 -0.4 L 1 0 L -0.4 0.6 Z')!;
  private lastCamX = 0;
  private frameShaders: SkShader[] = [];

  constructor() {
    const mk = () => {
      const p = Skia.Paint();
      p.setAntiAlias(true);
      return p;
    };
    this.fill = mk();
    this.stroke = mk();
    this.stroke.setStyle(PaintStyle.Stroke);
    this.stroke.setStrokeCap(StrokeCap.Round);
    this.stroke.setStrokeJoin(StrokeJoin.Round);
    this.glowStroke = mk();
    this.glowStroke.setStyle(PaintStyle.Stroke);
    this.glowStroke.setStrokeCap(StrokeCap.Round);
    this.glowStroke.setStrokeJoin(StrokeJoin.Round);
    this.glowStroke.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 7, false));
    this.soft = mk();
    this.soft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 9, true));
    this.add = mk();
    this.text = mk();
    this.gemPath = Skia.Path.MakeFromSVGString(GEM_PATH)!;
    this.gemFacets = Skia.Path.MakeFromSVGString(GEM_FACETS)!;
    this.chevron = Skia.Path.MakeFromSVGString(CHEVRON)!;
    // plasma mine spike ring
    const sp = Skia.PathBuilder.Make();
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 0.5) / n) * TAU;
      const a2 = ((i + 1) / n) * TAU;
      const r0 = 0.78, r1 = 1.28;
      if (i === 0) sp.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
      sp.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
      sp.lineTo(Math.cos(a2) * r0, Math.sin(a2) * r0);
    }
    sp.close();
    this.spikes = sp.build();
  }

  setTypeface(display: SkTypeface | null): void {
    if (display === this.display) return;
    this.display = display;
    this.fonts.clear();
  }

  private font(size: number): SkFont | null {
    if (!this.display) return null;
    const k = Math.round(size);
    let f = this.fonts.get(k);
    if (!f) {
      f = Skia.Font(this.display, k);
      this.fonts.set(k, f);
    }
    return f;
  }

  setTheme(theme: Theme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    if (this.w) this.bg.configure(theme, this.w, this.h);
  }

  resize(w: number, h: number): void {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.bg.configure(this.theme, w, h);
  }

  setQuality(q: 'high' | 'low'): void {
    this.quality = q;
    this.bg.quality = q;
  }

  private colorOf(slot: number, s: GameSession): string {
    switch (slot) {
      case 0: return this.theme.track;
      case 1: return this.theme.accent;
      case 2: return bikeById(s.cfg.bike).glow;
      case 3: return '#ffffff';
      case 4: return '#ffd94d';
      case 5: return '#ff3b5c';
      default: return bikeById(s.cfg.bike).body;
    }
  }

  // ---------------------------------------------------------------- frame

  render(s: GameSession, dt: number, showHud = true): SkPicture {
    const c = this.recorder.beginRecording(Skia.XYWHRect(0, 0, this.w, this.h));
    const cam = s.camera;
    const time = s.time;
    const camDX = (cam.x - this.lastCamX) * cam.zoom;
    this.lastCamX = cam.x;

    this.bg.drawBack(c, cam, time, dt);

    c.save();
    c.translate(cam.ax + cam.shakeX, cam.ay + cam.shakeY);
    c.scale(cam.zoom, cam.zoom);
    c.translate(-cam.x, -cam.y);
    this.drawWorld(c, s);
    c.restore();

    this.bg.drawFront(c, cam, time, dt, camDX);
    this.drawScreenFx(c, s);
    if (showHud) this.drawHud(c, s);
    const pic = this.recorder.finishRecordingAsPicture();
    // the picture keeps its own references: per-frame shaders can be released now
    for (const sh of this.frameShaders) sh.dispose();
    this.frameShaders.length = 0;
    return pic;
  }

  // ---------------------------------------------------------------- world

  private cacheFor(p: Piece): PieceCache {
    let cache = p.cache as PieceCache | undefined;
    if (cache) return cache;
    const lb = Skia.PathBuilder.Make();
    lb.moveTo(p.xs[0], p.ys[0]);
    for (let i = 1; i < p.n; i++) lb.lineTo(p.xs[i], p.ys[i]);
    const line = lb.build();
    let fill: SkPath | null = null;
    const shader: SkShader | null = null;
    if (p.solid) {
      const fb = Skia.PathBuilder.Make();
      const bottom = p.maxY + 4000;
      fb.moveTo(p.xs[0], bottom);
      for (let i = 0; i < p.n; i++) fb.lineTo(p.xs[i], p.ys[i]);
      fb.lineTo(p.xs[p.n - 1], bottom);
      fb.close();
      fill = fb.build();
    }
    cache = { line, fill, shader, props: null };
    p.cache = cache;
    return cache;
  }

  private drawWorld(c: SkCanvas, s: GameSession) {
    const w = s.world;
    const th = this.theme;
    const bnd = s.camera.bounds(120);
    const visible: Piece[] = [];
    for (const p of w.track.pieces) {
      if (p.maxX < bnd.x0 || p.minX > bnd.x1 || p.maxY < bnd.y0 || p.minY > bnd.y1 + 4000) continue;
      visible.push(p);
    }
    const { fill, stroke, glowStroke, soft } = this;
    const hi = this.quality === 'high';

    // scenery props stand behind the ground surface
    this.drawProps(c, s, visible);

    // ground mass: one world-space depth gradient shared by every piece (no seams)
    const refY = s.camera.y;
    const depth = Skia.Shader.MakeLinearGradient(
      Skia.Point(0, refY - 80), Skia.Point(0, refY + 760),
      [col(th.groundTop), col(th.groundBottom)], null, TileMode.Clamp,
    );
    this.frameShaders.push(depth);
    fill.setShader(depth);
    fill.setAlphaf(1);
    for (const p of visible) {
      const cache = this.cacheFor(p);
      if (cache.fill) c.drawPath(cache.fill, fill);
    }
    fill.setShader(null);

    // neon contour strata inside the ground
    stroke.setColor(col(th.track) as never);
    for (const p of visible) {
      if (!p.solid) continue;
      const cache = this.cacheFor(p);
      for (let i = 0; i < STRATA.length; i++) {
        const [off, a] = STRATA[i];
        stroke.setAlphaf(a);
        stroke.setStrokeWidth(1.6);
        c.save();
        c.translate(0, off);
        c.drawPath(cache.line, stroke);
        c.restore();
      }
    }

    // lit cliff edges where the ground ends at a gap
    this.drawCliffs(c, visible);

    // inner rim light under the surface
    for (const p of visible) {
      if (!p.solid) continue;
      const cache = this.cacheFor(p);
      stroke.setColor(col(th.track) as never);
      for (const [off, wdt, a] of RIM_BANDS) {
        stroke.setAlphaf(a);
        stroke.setStrokeWidth(wdt);
        c.save();
        c.translate(0, off);
        c.drawPath(cache.line, stroke);
        c.restore();
      }
    }

    // gate markers (endless sections)
    stroke.setStrokeCap(StrokeCap.Round);
    for (const g of w.ents.gates) {
      if (g.x < bnd.x0 || g.x > bnd.x1) continue;
      const gy = w.track.groundYAt(g.x);
      if (gy === null) continue;
      stroke.setColor(col(th.track) as never);
      stroke.setAlphaf(g.passed ? 0.15 : 0.4);
      stroke.setStrokeWidth(2);
      c.drawLine(g.x, gy, g.x, gy - 70, stroke);
      fill.setColor(col(g.passed ? th.track : th.trackCore) as never);
      fill.setAlphaf(g.passed ? 0.3 : 0.9);
      c.drawCircle(g.x, gy - 72, 3.5, fill);
    }

    // neon track: glow pass, colour pass, core pass (batched per pass)
    if (hi) {
      for (const p of visible) {
        const cache = this.cacheFor(p);
        glowStroke.setColor(col(p.accent ? th.accent : th.track) as never);
        glowStroke.setAlphaf(0.55);
        glowStroke.setStrokeWidth(18);
        c.drawPath(cache.line, glowStroke);
      }
    }
    for (const p of visible) {
      const cache = this.cacheFor(p);
      stroke.setColor(col(p.accent ? th.accent : th.track) as never);
      stroke.setAlphaf(hi ? 0.85 : 1);
      stroke.setStrokeWidth(hi ? 8 : 9);
      c.drawPath(cache.line, stroke);
    }
    for (const p of visible) {
      const cache = this.cacheFor(p);
      stroke.setColor(col(th.trackCore) as never);
      stroke.setAlphaf(1);
      stroke.setStrokeWidth(3);
      c.drawPath(cache.line, stroke);
    }

    this.drawBoosts(c, s, bnd);
    this.drawLandingMarker(c, s);
    this.drawFinish(c, s);
    this.drawGems(c, s, bnd);
    this.drawMines(c, s, bnd);
    this.drawTrail(c, s);

    // bike
    const b = w.bike;
    if (b.mode !== 'crashed') {
      c.save();
      c.translate(b.x, b.y);
      c.rotate(((b.angle + b.landBlend) * 180) / Math.PI, 0, 0);
      // throttle squat: the chassis rears up a touch around the rear contact patch
      if (b.pitch > 0.002) c.rotate((-b.pitch * 180) / Math.PI, -23, 19);
      // vehicles are drawn 10 % larger around the tyre contact line so their detail reads on phones
      c.translate(0, 19);
      c.scale(1.1, 1.1);
      c.translate(0, -19);
      drawBike(c, s.cfg.bike, {
        spin: b.wheelSpin,
        susp: clamp(b.suspX * 0.012, -2, 5),
        glow: Math.max(s.bikeGlow, s.boostFx * 0.6, w.overdrive > 0 ? 0.8 : 0),
        quality: this.quality,
        lean: s.lean,
        crouch: s.crouch + clamp(b.suspX * 0.01, 0, 3),
        throttle: s.throttleFx,
        speed: b.mode === 'ground' ? b.speed : 0,
        time: s.time,
      });
      c.restore();
      if (w.overdrive > 0) this.drawOverdriveAura(c, s);
      // live flip counter
      if (s.airFlips > 0 && b.mode === 'air') {
        const f = this.font(26);
        if (f) {
          const label = `×${s.airFlips}`;
          this.text.setColor(col(th.accent) as never);
          this.text.setAlphaf(0.95);
          c.drawText(label, b.x + 34, b.y - 40, this.text, f);
        }
      }
    }

    this.drawParticles(c, s, soft);
    this.drawDebris(c, s);
    this.drawPopups(c, s);
  }

  private drawProps(c: SkCanvas, s: GameSession, visible: Piece[]) {
    const th = this.theme;
    const set = propSet(th.id);
    const { fill, stroke, soft } = this;
    const hi = this.quality === 'high';
    const bnd = s.camera.bounds(100);
    const t = s.time;
    for (const p of visible) {
      if (!p.solid || p.kind !== 'ground') continue;
      const cache = this.cacheFor(p);
      if (!cache.props) cache.props = placeProps(p, set.length);
      for (const pr of cache.props) {
        if (pr.x < bnd.x0 || pr.x > bnd.x1) continue;
        const def = set[pr.kind];
        c.save();
        c.translate(pr.x, pr.y + 3);
        c.rotate(pr.a * 18, 0, 0); // mostly upright, follows the slope a little
        c.scale(pr.flip ? -pr.scale : pr.scale, pr.scale);
        fill.setColor(col(th.groundTop) as never);
        fill.setAlphaf(1);
        c.drawPath(def.path, fill);
        stroke.setColor(col(th.track) as never);
        stroke.setAlphaf(0.32);
        stroke.setStrokeWidth(1.4 / pr.scale);
        c.drawPath(def.path, stroke);
        for (const [lx, ly] of def.lights) {
          const on = def.blink ? (Math.sin(t * 3 + pr.seed) > -0.2 ? 1 : 0.15) : 0.75 + 0.25 * Math.sin(t * 2 + pr.seed);
          const lc = def.accentLight ? th.accent : th.trackCore;
          if (hi) {
            soft.setColor(col(lc) as never);
            soft.setAlphaf(0.55 * on);
            c.drawCircle(lx, ly, 7, soft);
          }
          fill.setColor(col(lc) as never);
          fill.setAlphaf(on);
          c.drawCircle(lx, ly, 2.2, fill);
        }
        c.restore();
      }
    }
  }

  /** Touchdown bracket on the track: gold = perfect, track colour = safe, red = crash. */
  private drawLandingMarker(c: SkCanvas, s: GameSession) {
    if (s.landShow < 0.02) return;
    const b = s.world.bike;
    const L = s.land;
    // where the nose will settle if released now (spin decays exponentially)
    const settle = b.angle + (b.holding && b.spinDelay <= 0 ? 0 : b.omega / T.spinDamp);
    let err = (settle - L.a) % TAU;
    if (err > Math.PI) err -= TAU;
    if (err < -Math.PI) err += TAU;
    const e = Math.abs(err);
    const color = e <= T.perfectWindow ? '#ffd94d' : e <= T.landTolerance * 0.92 ? this.theme.trackCore : '#ff3b5c';
    const { stroke, glowStroke } = this;
    const a = s.landShow * (0.75 + 0.25 * Math.sin(s.time * 14));
    c.save();
    c.translate(L.x, L.y);
    c.rotate((L.a * 180) / Math.PI, 0, 0);
    // keep a constant on-screen size while the camera pulls back on big jumps
    const k = Math.max(1, s.camera.baseZoom / s.camera.zoom);
    c.scale(k, k);
    if (this.quality === 'high') {
      glowStroke.setColor(col(color) as never);
      glowStroke.setAlphaf(0.7 * a);
      glowStroke.setStrokeWidth(8);
      c.drawLine(-26, -8, 26, -8, glowStroke);
    }
    stroke.setColor(col(color) as never);
    stroke.setAlphaf(a);
    stroke.setStrokeWidth(3);
    // [ ___ ] bracket hovering just above the surface
    c.drawLine(-28, -18, -28, -8, stroke);
    c.drawLine(-28, -8, -14, -8, stroke);
    c.drawLine(28, -18, 28, -8, stroke);
    c.drawLine(28, -8, 14, -8, stroke);
    // tilt tick: shows the bike's settle angle relative to the slope
    c.save();
    c.translate(0, -8);
    c.rotate((err * 180) / Math.PI, 0, 0);
    c.drawLine(-9, 0, 9, 0, stroke);
    c.restore();
    c.restore();
  }

  private drawCliffs(c: SkCanvas, visible: Piece[]) {
    const th = this.theme;
    const { stroke, glowStroke } = this;
    const hi = this.quality === 'high';
    stroke.setColor(col(th.track) as never);
    for (const p of visible) {
      if (!p.solid) continue;
      for (const end of [0, 1]) {
        if (end === 0 ? p.prev : p.next) continue;
        const i = end === 0 ? 0 : p.n - 1;
        const x = p.xs[i], y = p.ys[i];
        if (hi) {
          glowStroke.setColor(col(th.track) as never);
          glowStroke.setAlphaf(0.3);
          glowStroke.setStrokeWidth(10);
          c.drawLine(x, y + 4, x, y + 160, glowStroke);
        }
        for (let k = 0; k < 7; k++) {
          stroke.setAlphaf(0.75 * (1 - k / 7) * (1 - k / 7));
          stroke.setStrokeWidth(3);
          c.drawLine(x, y + 4 + k * 60, x, y + 4 + (k + 1) * 60, stroke);
        }
      }
    }
  }

  private drawOverdriveAura(c: SkCanvas, s: GameSession) {
    const w = s.world;
    const b = w.bike;
    const th = this.theme;
    const { stroke, soft, glowStroke } = this;
    const hi = this.quality === 'high';
    // fade in, blink in the last 1.5 s
    const left = w.overdrive;
    let k = clamp((T.overdriveTime - left) / 0.25, 0, 1);
    if (left < 1.5) k *= 0.55 + 0.45 * Math.sign(Math.sin(left * 18));
    if (hi) {
      soft.setColor(col(th.accent) as never);
      soft.setAlphaf(0.3 * k);
      c.drawCircle(b.x, b.y - 4, 44, soft);
    }
    // electric arcs crawling around the bike
    const frame = Math.floor(s.time * 30);
    for (let a = 0; a < 3; a++) {
      const base = s.time * (2.2 + a * 0.7) + a * 2.1;
      let px = 0, py = 0;
      for (let j = 0; j <= 6; j++) {
        const ang = base + j * 0.22;
        const r = 30 + 14 * hash2(frame + j * 13, a * 7 + 1);
        const x = b.x + Math.cos(ang) * r * 1.25;
        const y = b.y - 6 + Math.sin(ang) * r;
        if (j > 0) {
          if (hi) {
            glowStroke.setColor(col(th.accent) as never);
            glowStroke.setAlphaf(0.6 * k);
            glowStroke.setStrokeWidth(5);
            c.drawLine(px, py, x, y, glowStroke);
          }
          stroke.setColor(col('#ffffff') as never);
          stroke.setAlphaf(0.9 * k);
          stroke.setStrokeWidth(1.6);
          c.drawLine(px, py, x, y, stroke);
        }
        px = x;
        py = y;
      }
    }
  }

  private drawBoosts(c: SkCanvas, s: GameSession, bnd: { x0: number; x1: number }) {
    const { fill, soft } = this;
    const th = this.theme;
    const t = s.time;
    for (const bp of s.world.ents.boosts) {
      const p = bp.piece;
      if (p.maxX < bnd.x0 || p.minX > bnd.x1) continue;
      let k = 0;
      for (let d = bp.s0 + 12; d < bp.s1 - 6; d += 24, k++) {
        const sm = samplePiece(p, d, this.sample);
        const nx = Math.sin(sm.a), ny = -Math.cos(sm.a);
        const x = sm.x + nx * 10, y = sm.y + ny * 10;
        const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 12 - k * 1.1));
        c.save();
        c.translate(x, y);
        c.rotate((sm.a * 180) / Math.PI, 0, 0);
        if (this.quality === 'high') {
          soft.setColor(col(th.accent) as never);
          soft.setAlphaf(0.35 * pulse);
          c.drawCircle(0, 0, 10, soft);
        }
        fill.setColor(col(th.accent) as never);
        fill.setAlphaf(pulse);
        c.drawPath(this.chevron, fill);
        c.restore();
      }
    }
  }

  private drawFinish(c: SkCanvas, s: GameSession) {
    const f = s.world.ents.finish;
    if (!f) return;
    const { fill, stroke, soft } = this;
    const th = this.theme;
    const gy = s.world.track.groundYAt(f.x) ?? f.y;
    const H = 260;
    const t = s.time;
    // light curtain
    for (let i = 0; i < 6; i++) {
      const y = gy - (i + ((t * 1.2) % 1)) * (H / 6);
      fill.setColor(col(th.accent) as never);
      fill.setAlphaf(0.08 + 0.1 * (1 - i / 6));
      c.drawRect(Skia.XYWHRect(f.x - 26, y - 4, 52, 8), fill);
    }
    for (const dx of [-30, 30]) {
      if (this.quality === 'high') {
        soft.setColor(col(th.accent) as never);
        soft.setAlphaf(0.6);
        c.drawRect(Skia.XYWHRect(f.x + dx - 4, gy - H, 8, H), soft);
      }
      stroke.setColor(col('#ffffff') as never);
      stroke.setAlphaf(1);
      stroke.setStrokeWidth(4);
      c.drawLine(f.x + dx, gy, f.x + dx, gy - H, stroke);
    }
    stroke.setColor(col(th.accent) as never);
    stroke.setStrokeWidth(5);
    c.drawLine(f.x - 34, gy - H, f.x + 34, gy - H, stroke);
    const font = this.font(28);
    if (font) {
      const label = 'FINISH';
      const wdt = font.measureText(label).width;
      this.text.setColor(col('#ffffff') as never);
      this.text.setAlphaf(1);
      c.drawText(label, f.x - wdt / 2, gy - H - 14, this.text, font);
    }
  }

  private drawGems(c: SkCanvas, s: GameSession, bnd: { x0: number; x1: number; y0: number; y1: number }) {
    const { fill, stroke, soft } = this;
    const t = s.time;
    const hi = this.quality === 'high';
    for (const g of s.world.ents.gems) {
      if (g.x < bnd.x0 || g.x > bnd.x1 || g.y < bnd.y0 || g.y > bnd.y1) continue;
      if (g.taken && g.takenT > 0.35) continue;
      const bob = Math.sin(t * 3 + g.phase) * 4;
      const spin = Math.cos(t * 2.4 + g.phase);
      let scale = 1;
      let alpha = 1;
      let yOff = bob;
      if (g.taken) {
        const k = g.takenT / 0.35;
        scale = 1 + k * 0.9;
        alpha = 1 - k;
        yOff -= k * 30;
      }
      c.save();
      c.translate(g.x, g.y + yOff);
      if (hi) {
        soft.setColor(col('#ffc93c') as never);
        soft.setAlphaf(0.5 * alpha);
        c.drawCircle(0, 0, 15 * scale, soft);
      }
      c.scale((0.35 + 0.65 * Math.abs(spin)) * scale, scale);
      fill.setColor(col(spin > 0 ? '#ffd94d' : '#ffb21f') as never);
      fill.setAlphaf(alpha);
      c.drawPath(this.gemPath, fill);
      stroke.setColor(col('#fff7d1') as never);
      stroke.setAlphaf(0.9 * alpha);
      stroke.setStrokeWidth(1.1);
      c.drawPath(this.gemFacets, stroke);
      c.restore();
    }
  }

  private drawMines(c: SkCanvas, s: GameSession, bnd: { x0: number; x1: number; y0: number; y1: number }) {
    const { fill, stroke, soft } = this;
    const t = s.time;
    for (const m of s.world.ents.mines) {
      if (m.x < bnd.x0 - 60 || m.x > bnd.x1 + 60 || m.y < bnd.y0 - 60 || m.y > bnd.y1 + 60) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 6 + m.phase * 3);
      if (this.quality === 'high') {
        soft.setColor(col('#ff2d55') as never);
        soft.setAlphaf(0.45 + pulse * 0.25);
        c.drawCircle(m.x, m.y, m.r * 1.5, soft);
      }
      c.save();
      c.translate(m.x, m.y);
      c.rotate(((t * 90 + m.phase * 40) % 360), 0, 0);
      c.scale(m.r, m.r);
      fill.setColor(col('#ff3b5c') as never);
      fill.setAlphaf(1);
      c.drawPath(this.spikes, fill);
      c.restore();
      fill.setColor(col('#1a0610') as never);
      c.drawCircle(m.x, m.y, m.r * 0.72, fill);
      stroke.setColor(col('#ff8aa0') as never);
      stroke.setAlphaf(0.9);
      stroke.setStrokeWidth(1.6);
      c.drawCircle(m.x, m.y, m.r * 0.72, stroke);
      fill.setColor(col('#ffe3e8') as never);
      fill.setAlphaf(0.7 + 0.3 * pulse);
      c.drawCircle(m.x, m.y, m.r * (0.22 + 0.08 * pulse), fill);
    }
  }

  private drawTrail(c: SkCanvas, s: GameSession) {
    const n = s.trailN;
    if (n < 3) return;
    const style: TrailId = s.cfg.trail;
    const bike = bikeById(s.cfg.bike);
    const { stroke } = this;
    const len = s.trailX.length;
    const speed = s.world.bike.speed;
    const od = s.world.overdrive > 0;
    const vis = od ? 1 : clamp((speed - 250) / 500, 0, 1);
    if (vis <= 0.01) return;
    stroke.setStrokeCap(StrokeCap.Round);
    let px = s.trailX[s.trailHead];
    let py = s.trailY[s.trailHead];
    for (let i = 1; i < n; i++) {
      const idx = (s.trailHead - i + len) % len;
      const x = s.trailX[idx];
      const y = s.trailY[idx];
      const k = 1 - i / n;
      if (style === 'pulse' && i % 3 === 1) {
        px = x;
        py = y;
        continue;
      }
      let color = bike.glow;
      if (od) color = (i + Math.floor(s.time * 24)) % 4 === 0 ? '#ffffff' : this.theme.accent;
      else if (style === 'prism') color = PRISM[(i + Math.floor(s.time * 20)) % PRISM.length];
      else if (style === 'flame') color = i < n * 0.3 ? '#fff3c4' : i < n * 0.6 ? '#ff9a3c' : '#ff3d6e';
      stroke.setColor(col(color) as never);
      stroke.setAlphaf(k * 0.85 * vis);
      stroke.setStrokeWidth(((style === 'spark' ? 3 : 9) * k + 1) * (od ? 1.35 : 1));
      c.drawLine(px, py, x, y, stroke);
      if (style === 'spark' && i % 4 === 0) {
        this.fill.setColor(col('#ffffff') as never);
        this.fill.setAlphaf(k * vis);
        c.drawCircle(x + Math.sin(i * 7.1 + s.time * 30) * 6, y + Math.cos(i * 5.3 + s.time * 26) * 6, 1.8 * k + 0.6, this.fill);
      }
      px = x;
      py = y;
    }
  }

  private drawParticles(c: SkCanvas, s: GameSession, soft: SkPaint) {
    const { fill, stroke } = this;
    void soft;
    stroke.setStrokeCap(StrokeCap.Round);
    let lastColor = -1;
    for (const p of s.fx.parts) {
      if (!p.alive) continue;
      const k = p.life / p.max;
      if (p.color !== lastColor) {
        const hex = this.colorOf(p.color, s);
        fill.setColor(col(hex) as never);
        stroke.setColor(col(hex) as never);
        lastColor = p.color;
      }
      switch (p.kind) {
        case PK.Spark: {
          stroke.setAlphaf(k);
          stroke.setStrokeWidth(p.size * (0.5 + 0.5 * k));
          const sc = 0.035;
          c.drawLine(p.x, p.y, p.x - p.vx * sc, p.y - p.vy * sc, stroke);
          break;
        }
        case PK.Dot:
          fill.setAlphaf(k);
          c.drawCircle(p.x, p.y, p.size * (0.4 + 0.6 * k), fill);
          break;
        case PK.Ring: {
          const e = 1 - k;
          stroke.setAlphaf(k * 0.9);
          stroke.setStrokeWidth(3 * k + 0.5);
          c.drawCircle(p.x, p.y, p.size * (0.25 + 0.75 * smoothstep(0, 1, e)), stroke);
          break;
        }
        case PK.Shard:
          fill.setAlphaf(k);
          c.save();
          c.translate(p.x, p.y);
          c.rotate((p.rot * 180) / Math.PI, 0, 0);
          c.drawRect(Skia.XYWHRect(-p.size, -p.size * 0.3, p.size * 2, p.size * 0.6), fill);
          c.restore();
          break;
      }
    }
  }

  private drawDebris(c: SkCanvas, s: GameSession) {
    const debris = s.fx.debris;
    if (!debris.length) return;
    const bike = bikeById(s.cfg.bike);
    const { fill, stroke } = this;
    for (const d of debris) {
      const a = clamp(d.life / 0.6, 0, 1);
      if (a <= 0) continue;
      c.save();
      c.translate(d.x, d.y);
      c.rotate((d.rot * 180) / Math.PI, 0, 0);
      if (d.kind === 'wheel') {
        stroke.setColor(col('#05070d') as never);
        stroke.setAlphaf(a);
        stroke.setStrokeWidth(4.6);
        c.drawCircle(0, 0, d.size - 2.1, stroke);
        stroke.setColor(col(bike.glow) as never);
        stroke.setStrokeWidth(1.6);
        c.drawCircle(0, 0, d.size - 4.4, stroke);
        for (let i = 0; i < 5; i++) {
          const ang = (i * TAU) / 5;
          c.drawLine(0, 0, Math.cos(ang) * (d.size - 5), Math.sin(ang) * (d.size - 5), stroke);
        }
      } else if (d.kind === 'helmet') {
        fill.setColor(col('#0b0f1c') as never);
        fill.setAlphaf(a);
        c.drawCircle(0, 0, d.size, fill);
        fill.setColor(col(bike.accent) as never);
        c.drawRect(Skia.XYWHRect(0, -3, d.size, 4), fill);
      } else {
        fill.setColor(col(bike.body) as never);
        fill.setAlphaf(a);
        const p = this.shard;
        c.scale(d.size, d.size);
        c.drawPath(p, fill);
        stroke.setColor(col(bike.glow) as never);
        stroke.setAlphaf(a * 0.8);
        stroke.setStrokeWidth(1 / d.size);
        c.drawPath(p, stroke);
      }
      c.restore();
    }
  }

  private drawPopups(c: SkCanvas, s: GameSession) {
    for (const p of s.fx.popups) {
      const k = p.t / p.max;
      const appear = easeOutBack(clamp(p.t / 0.22, 0, 1));
      const alpha = 1 - smoothstep(0.65, 1, k);
      const y = p.y - k * 60;
      const big = this.font(p.big ? 40 : 28);
      const small = this.font(16);
      if (!big || !small) continue;
      const color = this.colorOf(p.color, s);
      c.save();
      c.translate(p.x, y);
      c.scale(appear, appear);
      const tw = big.measureText(p.text).width;
      // dark outline for legibility
      this.stroke.setColor(col('#05060f') as never);
      this.stroke.setAlphaf(alpha * 0.6);
      this.text.setColor(col(color) as never);
      this.text.setAlphaf(alpha);
      c.drawText(p.text, -tw / 2, 0, this.text, big);
      if (p.sub) {
        const sw = small.measureText(p.sub).width;
        this.text.setColor(col('#ffffff') as never);
        this.text.setAlphaf(alpha * 0.9);
        c.drawText(p.sub, -sw / 2, 22, this.text, small);
      }
      c.restore();
    }
  }

  // ------------------------------------------------------- screen space

  private drawScreenFx(c: SkCanvas, s: GameSession) {
    const { fill, stroke } = this;
    const b0 = s.world.bike;
    const speedFx = Math.max(s.boostFx, clamp((b0.speed - 800) / 260, 0, 1) * 0.6, s.world.overdrive > 0 ? 0.55 : 0);
    // OVERDRIVE: pulsing neon frame around the screen
    if (s.world.overdrive > 0) {
      const pulse = 0.6 + 0.4 * Math.sin(s.time * 9);
      const gs = this.quality === 'high' ? this.glowStroke : stroke;
      gs.setColor(col(this.theme.accent) as never);
      gs.setAlphaf(0.45 * pulse);
      gs.setStrokeWidth(14);
      c.drawRect(Skia.XYWHRect(0, 0, this.w, this.h), gs);
    }
    // speed streaks while fast: short, faded, kept away from the centre of the screen
    if (speedFx > 0.05) {
      stroke.setColor(col(this.theme.trackCore) as never);
      stroke.setStrokeCap(StrokeCap.Round);
      const b = s.world.bike;
      const ang = Math.atan2(b.vy, b.vx);
      const dx = Math.cos(ang), dy = Math.sin(ang);
      for (let i = 0; i < 12; i++) {
        const seed = i * 97.13;
        const lane = (Math.sin(seed) * 0.5 + 0.5);
        const y = lane < 0.5 ? lane * this.h * 0.5 : this.h * 0.5 + lane * this.h * 0.5;
        const span = this.w + 240;
        const x = this.w + 120 - ((s.time * (1500 + i * 110) + seed * 50) % span);
        const len = 50 + (i % 3) * 30;
        stroke.setAlphaf(0.14 * speedFx);
        stroke.setStrokeWidth(1.2);
        c.drawLine(x, y, x + dx * len, y + dy * len, stroke);
      }
    }
    if (s.fx.flash > 0) {
      fill.setColor(col('#ffffff') as never);
      fill.setAlphaf(s.fx.flash * 0.55);
      c.drawRect(Skia.XYWHRect(0, 0, this.w, this.h), fill);
    }
  }

  /** OVERDRIVE charge meter: slanted segments under the score; drains while OVERDRIVE runs. */
  private drawCharge(c: SkCanvas, s: GameSession, y: number) {
    const w = s.world;
    const th = this.theme;
    const { fill } = this;
    const segs = 10;
    const segW = Math.min(16, this.w * 0.036);
    const gap = 4;
    const total = segs * segW + (segs - 1) * gap;
    const x0 = (this.w - total) / 2;
    const od = w.overdrive > 0;
    const value = od ? w.overdrive / T.overdriveTime : w.charge;
    const ready = !od && w.charge > 0.8;
    const pulse = 0.5 + 0.5 * Math.sin(s.time * (od ? 10 : 7));
    const on = od ? th.accent : th.track;
    for (let i = 0; i < segs; i++) {
      const f = clamp(value * segs - i, 0, 1);
      const x = x0 + i * (segW + gap);
      c.save();
      c.translate(x, y);
      c.skew(-0.35, 0);
      fill.setColor(col('#ffffff') as never);
      fill.setAlphaf(0.13);
      c.drawRect(Skia.XYWHRect(0, 0, segW, 7), fill);
      if (f > 0) {
        if (this.quality === 'high' && (od || ready)) {
          this.soft.setColor(col(on) as never);
          this.soft.setAlphaf(0.5 * pulse);
          c.drawRect(Skia.XYWHRect(0, 0, segW * f, 7), this.soft);
        }
        fill.setColor(col(on) as never);
        fill.setAlphaf(od ? 0.95 : 0.6 + 0.4 * f * (ready ? pulse : 1));
        c.drawRect(Skia.XYWHRect(0, 0, segW * f, 7), fill);
      }
      c.restore();
    }
    if (od) {
      const f = this.font(15);
      if (f) {
        const label = 'OVERDRIVE ×2';
        const tw = f.measureText(label).width;
        this.text.setColor(col(th.accent) as never);
        this.text.setAlphaf(0.75 + 0.25 * pulse);
        c.drawText(label, (this.w - tw) / 2, y + 26, this.text, f);
      }
    }
  }

  private drawHud(c: SkCanvas, s: GameSession) {
    const th = this.theme;
    const top = this.insets.top + 14;
    const w = this.w;
    const stats = s.world.stats;
    const scoreFont = this.font(Math.min(64, w * 0.15) * (1 + s.scorePop * 0.18));
    if (scoreFont) {
      const label = String(stats.score);
      const tw = scoreFont.measureText(label).width;
      const y = top + Math.min(64, w * 0.15);
      if (this.quality === 'high') {
        this.soft.setColor(col(th.hud) as never);
        this.soft.setAlphaf(0.35 + s.scorePop * 0.4);
        c.drawText(label, w / 2 - tw / 2, y, this.soft, scoreFont);
      }
      this.text.setColor(col('#ffffff') as never);
      this.text.setAlphaf(1);
      c.drawText(label, w / 2 - tw / 2, y, this.text, scoreFont);
    }
    // gems (top right)
    const gemFont = this.font(22);
    if (gemFont) {
      const label = String(stats.gems);
      const tw = gemFont.measureText(label).width;
      const x = w - this.insets.right - 18 - tw;
      const y = top + 30;
      this.text.setColor(col('#ffffff') as never);
      this.text.setAlphaf(1);
      c.drawText(label, x, y, this.text, gemFont);
      c.save();
      c.translate(x - 16, y - 8);
      const gs = 0.85 * (1 + s.gemPop * 0.35);
      c.scale(gs, gs);
      this.fill.setColor(col('#ffd94d') as never);
      this.fill.setAlphaf(1);
      c.drawPath(this.gemPath, this.fill);
      c.restore();
    }
    // level progress bar
    const fin = s.world.ents.finish;
    if (fin && s.cfg.mode === 'level') {
      const p = clamp((s.world.bike.x - s.world.startX) / (fin.x - s.world.startX), 0, 1);
      const bw = w * 0.42;
      const x = (w - bw) / 2;
      const y = top + Math.min(64, w * 0.15) + 18;
      this.fill.setColor(col('#ffffff') as never);
      this.fill.setAlphaf(0.15);
      c.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, bw, 5), 3, 3), this.fill);
      this.fill.setColor(col(th.track) as never);
      this.fill.setAlphaf(0.95);
      c.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, Math.max(5, bw * p), 5), 3, 3), this.fill);
    }
    this.drawCharge(c, s, top + Math.min(64, w * 0.15) + (fin && s.cfg.mode === 'level' ? 34 : 18));

    // hint
    if (s.hint && s.hintT > 0) {
      const f = this.font(Math.min(20, w * 0.05));
      if (f) {
        const a = clamp(s.hintT / 0.4, 0, 1) * (0.75 + 0.25 * Math.sin(s.time * 5));
        const tw = f.measureText(s.hint).width;
        const y = this.h - this.insets.bottom - this.h * 0.18;
        this.fill.setColor(col('#05060f') as never);
        this.fill.setAlphaf(0.45 * a);
        c.drawRRect(Skia.RRectXY(Skia.XYWHRect(w / 2 - tw / 2 - 18, y - 26, tw + 36, 40), 20, 20), this.fill);
        this.text.setColor(col('#ffffff') as never);
        this.text.setAlphaf(a);
        c.drawText(s.hint, w / 2 - tw / 2, y, this.text, f);
      }
    }
  }
}

/** [y offset, alpha] of thin contour lines inside the ground */
const STRATA: [number, number][] = [
  [80, 0.16],
  [150, 0.1],
  [245, 0.065],
  [370, 0.04],
];

/** [y offset, width, alpha] of translucent bands under the surface (fake inner glow) */
const RIM_BANDS: [number, number, number][] = [
  [10, 20, 0.1],
  [26, 34, 0.05],
  [50, 48, 0.025],
];

const PRISM = ['#ff5f6d', '#ffc371', '#fff36b', '#6bff8f', '#4fd8ff', '#7b6bff', '#e06bff'];

/** Air-time & orientation helpers for debugging overlays. */
export function speedOf(s: GameSession): number {
  return s.world.bike.speed / T.maxSpeed;
}
