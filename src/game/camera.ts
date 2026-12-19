// Cinematic follow camera: leads in the direction of travel, zooms out with speed and height,
// and supports trauma-based screen shake.

import { approach, clamp, hash2 } from '../engine/math';
import type { World } from '../engine/world';

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  baseZoom = 1;
  viewW = 390;
  viewH = 844;
  /** screen anchor of the camera target */
  ax = 0;
  ay = 0;
  shakeX = 0;
  shakeY = 0;
  private trauma = 0;
  private t = 0;
  private lead = 0;
  private leadY = 0;
  private zoomOut = 0;
  private punch = 0;
  private frameX = 0;

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    // show ~620 world units across on phones; tablets get a little more height instead
    this.baseZoom = Math.min(w / 620, h / 1000);
    this.ax = w * 0.33;
    this.ay = h * 0.56;
  }

  /** short zoom-in punch (impact emphasis) */
  kick(amount: number): void {
    this.punch = Math.max(this.punch, amount);
  }

  addTrauma(t: number): void {
    this.trauma = clamp(this.trauma + t, 0, 1);
  }

  snap(w: World): void {
    this.x = w.bike.x;
    this.y = w.bike.y;
    this.zoom = this.baseZoom;
  }

  /**
   * @param land predicted touchdown point while airborne: the camera frames the bike and the
   * landing zone together, so long drops never hide where the rider is going to land.
   */
  update(w: World, dt: number, land?: { x: number; y: number } | null): void {
    const b = w.bike;
    this.t += dt;
    const speed = b.mode === 'crashed' ? 0 : b.speed;
    // look ahead horizontally with speed, vertically when falling
    this.lead = approach(this.lead, clamp(b.vx * 0.16, -60, 190), 2.2, dt);
    const air = b.mode === 'air' || (b.mode === 'finished' && !b.grounded);
    let frame = 0;
    let fx = 0, fy = 0;
    if (air && land) {
      // aim between the bike and the touchdown point, and zoom out just enough that both stay
      // in view (the anchor sits left of centre and a little low, hence the uneven weights)
      const dx = Math.max(0, land.x - b.x), dy = land.y - b.y;
      fx = Math.max(0, dx * 0.35 - this.lead);
      fy = dy > 0 ? dy * 0.6 : dy * 0.4;
      const zx = dx > 1 ? (this.viewW * 0.75) / (dx + 60) : 99;
      const zy = Math.abs(dy) > 1 ? (this.viewH * 0.68) / (Math.abs(dy) + 80) : 99;
      frame = clamp(1 - Math.min(zx, zy) / this.baseZoom, 0, 0.45);
    }
    // landing prediction is ballistic and stable, so the framing can track it briskly
    this.frameX = approach(this.frameX, fx, land ? 5 : 3.2, dt);
    this.leadY = approach(this.leadY, air ? (land ? fy : clamp(b.vy * 0.12, -90, 170)) : 0, land ? 5.5 : 2.5, dt);
    const tx = b.x + this.lead + this.frameX;
    const ty = b.y + this.leadY;
    this.x = approach(this.x, tx, 7.5, dt);
    this.y = approach(this.y, ty, air ? (land ? 7 : 3.6) : 5.2, dt);

    const targetOut = clamp((speed - 600) / 900, 0, 0.6) * 0.22 + (air ? clamp(b.airTime * 0.12, 0, 0.12) : 0);
    const want = Math.max(targetOut, frame);
    // pull back quickly to reveal a landing, settle back in gently
    this.zoomOut = approach(this.zoomOut, want, want > this.zoomOut ? (land ? 4.5 : 1.6) : 1.6, dt);
    this.zoom = this.baseZoom * (1 - this.zoomOut);

    // never let the bike leave the screen vertically (keeps a small margin at the top)
    const up = (this.ay - this.viewH * 0.07) / this.zoom;
    const down = (this.viewH * 0.9 - this.ay) / this.zoom;
    if (b.y < this.y - up) this.y = b.y + up;
    if (b.y > this.y + down) this.y = b.y - down;
    // and, when a landing is known, keep the touchdown point on screen too
    if (land) {
      const lx = (this.viewW * 0.93 - this.ax) / this.zoom;
      const ly = (this.viewH * 0.9 - this.ay) / this.zoom;
      if (land.x > this.x + lx) this.x = Math.min(land.x - lx, b.x + (this.ax - this.viewW * 0.05) / this.zoom);
      if (land.y > this.y + ly) this.y = Math.min(land.y - ly, b.y + up);
    }

    this.punch = approach(this.punch, 0, 7, dt);
    this.zoom *= 1 + this.punch;

    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma * 22;
    const k = this.t * 38;
    this.shakeX = (hash2(Math.floor(k), 1) - 0.5) * 2 * s;
    this.shakeY = (hash2(Math.floor(k), 7) - 0.5) * 2 * s;
  }

  /** Visible world rectangle (with margin). */
  bounds(margin = 80): { x0: number; y0: number; x1: number; y1: number } {
    const z = this.zoom;
    return {
      x0: this.x - this.ax / z - margin,
      x1: this.x + (this.viewW - this.ax) / z + margin,
      y0: this.y - this.ay / z - margin,
      y1: this.y + (this.viewH - this.ay) / z + margin,
    };
  }

  toScreenX(wx: number): number {
    return (wx - this.x) * this.zoom + this.ax + this.shakeX;
  }
  toScreenY(wy: number): number {
    return (wy - this.y) * this.zoom + this.ay + this.shakeY;
  }
}
