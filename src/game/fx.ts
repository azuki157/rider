// Particle and debris simulation (render-agnostic, pooled, allocation-free per frame).

import type { Track } from '../engine/track';

export const enum PK {
  Spark = 0, // stretched streak along velocity
  Dot = 1, // soft glowing dot
  Ring = 2, // expanding ring
  Shard = 3, // spinning triangle
}

export interface Particle {
  alive: boolean;
  kind: PK;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  /** palette slot: 0 track, 1 accent, 2 bike glow, 3 white, 4 gem, 5 danger, 6 bike body */
  color: number;
  drag: number;
  grav: number;
  rot: number;
  rotV: number;
}

export interface Debris {
  kind: 'wheel' | 'shard' | 'helmet';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotV: number;
  size: number;
  life: number;
  rest: boolean;
}

export interface Popup {
  text: string;
  sub: string;
  x: number;
  y: number;
  t: number;
  max: number;
  color: number;
  big: boolean;
}

const MAX = 700;

export class Fx {
  parts: Particle[] = [];
  debris: Debris[] = [];
  popups: Popup[] = [];
  /** flash overlay 0..1 and its colour slot */
  flash = 0;
  flashColor = 3;
  private cursor = 0;
  density = 1;

  constructor() {
    for (let i = 0; i < MAX; i++) {
      this.parts.push({
        alive: false, kind: PK.Dot, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, color: 0,
        drag: 0, grav: 0, rot: 0, rotV: 0,
      });
    }
  }

  reset(): void {
    for (const p of this.parts) p.alive = false;
    this.debris.length = 0;
    this.popups.length = 0;
    this.flash = 0;
  }

  spawn(kind: PK, x: number, y: number, vx: number, vy: number, life: number, size: number, color: number, drag = 2, grav = 0): Particle {
    // round-robin pool: overwrites the oldest when saturated
    const p = this.parts[this.cursor];
    this.cursor = (this.cursor + 1) % MAX;
    p.alive = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.max = life;
    p.size = size;
    p.color = color;
    p.drag = drag;
    p.grav = grav;
    p.rot = Math.random() * 6.28;
    p.rotV = (Math.random() - 0.5) * 14;
    return p;
  }

  burst(x: number, y: number, n: number, speed: number, color: number, opts: { spread?: number; dir?: number; life?: number; size?: number; kind?: PK; grav?: number; drag?: number } = {}): void {
    const count = Math.max(1, Math.round(n * this.density));
    const spread = opts.spread ?? Math.PI * 2;
    const dir = opts.dir ?? 0;
    for (let i = 0; i < count; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const s = speed * (0.35 + Math.random() * 0.75);
      this.spawn(
        opts.kind ?? PK.Spark, x, y, Math.cos(a) * s, Math.sin(a) * s,
        (opts.life ?? 0.5) * (0.6 + Math.random() * 0.6), (opts.size ?? 3) * (0.6 + Math.random() * 0.7),
        color, opts.drag ?? 3, opts.grav ?? 600,
      );
    }
  }

  ring(x: number, y: number, size: number, color: number, life = 0.45): void {
    this.spawn(PK.Ring, x, y, 0, 0, life, size, color, 0, 0);
  }

  popup(text: string, sub: string, x: number, y: number, color: number, big = false): void {
    this.popups.push({ text, sub, x, y, t: 0, max: big ? 1.25 : 1.0, color, big });
    if (this.popups.length > 6) this.popups.shift();
  }

  explode(x: number, y: number, vx: number, vy: number, angle: number): void {
    this.flash = 1;
    this.flashColor = 3;
    this.burst(x, y, 60, 900, 2, { life: 0.9, size: 4, grav: 900, drag: 1.5 });
    this.burst(x, y, 30, 600, 5, { life: 1.1, size: 5, kind: PK.Dot, grav: 200 });
    this.burst(x, y, 24, 420, 3, { life: 0.6, size: 3, grav: 400 });
    this.ring(x, y, 150, 2, 0.6);
    this.ring(x, y, 90, 3, 0.35);
    const c = Math.cos(angle), s = Math.sin(angle);
    const kick = (k: number) => (Math.random() - 0.5) * k;
    const push = (kind: Debris['kind'], lx: number, ly: number, size: number) => {
      this.debris.push({
        kind,
        x: x + lx * c - ly * s,
        y: y + lx * s + ly * c,
        vx: vx * 0.55 + kick(520) + lx * 6,
        vy: vy * 0.35 - 380 + kick(360) + ly * 4,
        rot: angle,
        rotV: kick(26),
        size,
        life: 2.4,
        rest: false,
      });
    };
    push('wheel', -23, 6, 12.5);
    push('wheel', 23, 6, 12.5);
    push('helmet', 10, -30, 6.4);
    for (let i = 0; i < 7; i++) push('shard', kick(60), kick(30) - 6, 5 + Math.random() * 8);
  }

  update(dt: number, track: Track | null): void {
    for (const p of this.parts) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.rotV * dt;
    }
    for (const d of this.debris) {
      d.life -= dt;
      if (d.rest) continue;
      d.vy += 1900 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.rotV * dt;
      if (track) {
        const gy = track.groundYAt(d.x);
        if (gy !== null && d.y + d.size * 0.6 > gy && d.y - gy < 60 && d.vy > 0) {
          d.y = gy - d.size * 0.6;
          d.vy = -d.vy * 0.42;
          d.vx *= 0.72;
          d.rotV = d.kind === 'wheel' ? d.vx / d.size : d.rotV * 0.6;
          if (Math.abs(d.vy) < 60 && Math.abs(d.vx) < 30) d.rest = true;
        }
      }
    }
    if (this.debris.length && this.debris.every((d) => d.life <= 0)) this.debris.length = 0;
    for (const p of this.popups) p.t += dt;
    while (this.popups.length && this.popups[0].t > this.popups[0].max) this.popups.shift();
    this.flash = Math.max(0, this.flash - dt * 3.2);
  }
}
