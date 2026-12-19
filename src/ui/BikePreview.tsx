// Large animated bike shown in the garage: idles on a glowing pedestal with spinning wheels
// and a gentle suspension bob. Drawn with Skia into a picture each frame (JS thread rAF).

import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { BlurStyle, Canvas, PaintStyle, Picture, Skia, type SkPicture } from '@shopify/react-native-skia';
import { useSharedValue } from 'react-native-reanimated';
import { drawBike, col } from '../render/bikeArt';
import { bikeById, type BikeId } from '../data/bikes';

const isWeb = Platform.OS === 'web';

function blank(): SkPicture {
  const r = Skia.PictureRecorder();
  r.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
  return r.finishRecordingAsPicture();
}

export function BikePreview({ bike, locked, quality = 'high' }: { bike: BikeId; locked?: boolean; quality?: 'high' | 'low' }) {
  const pic = useSharedValue<SkPicture>(blank());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const live = useRef({ bike, locked, quality, swap: 0 });
  // a short "drop in" when the bike changes
  if (live.current.bike !== bike) live.current.swap = 1;
  live.current.bike = bike;
  live.current.locked = locked;
  live.current.quality = quality;

  useEffect(() => {
    if (!size.w) return;
    const rec = Skia.PictureRecorder();
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    const glow = Skia.Paint();
    glow.setAntiAlias(true);
    glow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 18, true));
    const old: SkPicture[] = [];
    let raf = 0;
    let t = 0;
    let last = 0;
    let alive = true;
    const frame = (now: number) => {
      if (!alive) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      t += dt;
      const L = live.current;
      L.swap = Math.max(0, L.swap - dt * 3.2);
      const { w, h } = size;
      const c = rec.beginRecording(Skia.XYWHRect(0, 0, w, h));
      const def = bikeById(L.bike);
      const scale = Math.min(w / 130, h / 80);
      const cx = w / 2;
      const ground = h * 0.74;
      // pedestal glow + ring
      glow.setColor(col(def.glow) as never);
      glow.setAlphaf(L.locked ? 0.12 : 0.32 + 0.08 * Math.sin(t * 2));
      c.drawOval(Skia.XYWHRect(cx - scale * 60, ground - scale * 5, scale * 120, scale * 14), glow);
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeWidth(2);
      paint.setColor(col(def.glow) as never);
      paint.setAlphaf(L.locked ? 0.25 : 0.7);
      c.drawOval(Skia.XYWHRect(cx - scale * 52, ground - scale * 1, scale * 104, scale * 9), paint);
      paint.setAlphaf(0.25);
      c.drawOval(Skia.XYWHRect(cx - scale * 66, ground - scale * 3, scale * 132, scale * 13), paint);
      paint.setStyle(PaintStyle.Fill);
      // bike
      const drop = L.swap * L.swap * 60;
      c.save();
      c.translate(cx, ground - scale * 12.5 - drop);
      c.scale(scale, scale);
      const bob = Math.sin(t * 3.1) * 0.9;
      // idle with a throttle blip every few seconds
      const rev = Math.pow(Math.max(0, Math.sin(t * 1.25)), 6);
      drawBike(c, L.bike, {
        spin: t * (5 + rev * 9), susp: 1.5 + bob - rev * 1.2, glow: 0.4 + 0.3 * Math.sin(t * 2.2), quality: L.quality,
        throttle: 0.25 + rev * 0.75, time: t, lean: rev * 6, beam: true,
      });
      c.restore();
      if (L.locked) {
        paint.setColor(col('#05060f') as never);
        paint.setAlphaf(0.55);
        c.drawRect(Skia.XYWHRect(0, 0, w, h), paint);
      }
      const p = rec.finishRecordingAsPicture();
      pic.value = p;
      if (isWeb) {
        old.push(p);
        if (old.length > 3) old.shift()!.dispose();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [size, pic]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setSize({ w: Math.round(width), h: Math.round(height) });
  };

  return (
    <View style={styles.root} onLayout={onLayout} pointerEvents="none">
      {size.w > 0 && (
        <Canvas style={StyleSheet.absoluteFill}>
          <Picture picture={pic} />
        </Canvas>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ root: { width: '100%', height: '100%' } });
