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

  setViewport(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
    // show ~700 world units across on phones; tablets get a little more height instead
    this.baseZoom = Math.min(w / 700, h / 1080);
    this.ax = w * 0.33;
    this.ay = h * 0.56;
  }

  addTrauma(t: number): void {
    this.trauma = clamp(this.trauma + t, 0, 1);
  }

  snap(w: World): void {
    this.x = w.bike.x;
    this.y = w.bike.y;
    this.zoom = this.baseZoom;
  }

  update(w: World, dt: number): void {
    const b = w.bike;
    this.t += dt;
    const speed = b.mode === 'crashed' ? 0 : b.speed;
    // look ahead horizontally with speed, vertically when falling
    this.lead = approach(this.lead, clamp(b.vx * 0.16, -60, 190), 2.2, dt);
    const air = b.mode === 'air' || (b.mode === 'finished' && !b.grounded);
    this.leadY = approach(this.leadY, air ? clamp(b.vy * 0.12, -90, 170) : 0, 2.5, dt);
    const tx = b.x + this.lead;
    const ty = b.y + this.leadY;
    this.x = approach(this.x, tx, 7.5, dt);
    this.y = approach(this.y, ty, air ? 3.6 : 5.2, dt);
    // never let the bike leave the screen vertically
    const halfH = (this.viewH * 0.42) / this.zoom;
    if (b.y < this.y - halfH) this.y = b.y + halfH;
    if (b.y > this.y + halfH * 0.75) this.y = b.y - halfH * 0.75;

    const targetOut = clamp((speed - 600) / 900, 0, 0.6) * 0.22 + (air ? clamp(b.airTime * 0.12, 0, 0.12) : 0);
    this.zoomOut = approach(this.zoomOut, targetOut, 1.6, dt);
    this.zoom = this.baseZoom * (1 - this.zoomOut);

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
