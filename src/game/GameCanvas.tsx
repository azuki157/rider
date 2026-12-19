// Hosts the Skia canvas and drives the frame loop. The loop runs on the JS thread with
// requestAnimationFrame: simulate -> record an SkPicture -> publish it through a shared value.
// React state is never touched per frame.

import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Canvas, Picture, Skia, type SkPicture } from '@shopify/react-native-skia';
import { useSharedValue } from 'react-native-reanimated';
import type { GameSession } from './session';
import type { Renderer } from '../render/Renderer';

interface Props {
  session: GameSession;
  renderer: Renderer;
  /** accept touch input (false for the menu demo) */
  interactive: boolean;
  showHud: boolean;
  /** stop simulating (pause) – the last frame stays on screen */
  frozen?: boolean;
  /** optional per-frame hook (e.g. fps meter) */
  onFrame?: (dt: number) => void;
}

const isWeb = Platform.OS === 'web';

function emptyPicture(): SkPicture {
  const r = Skia.PictureRecorder();
  r.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
  return r.finishRecordingAsPicture();
}

export function GameCanvas({ session, renderer, interactive, showHud, frozen, onFrame }: Props) {
  const picture = useSharedValue<SkPicture>(emptyPicture());
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const live = useRef({ session, frozen: !!frozen, showHud, onFrame });
  live.current = { session, frozen: !!frozen, showHud, onFrame };

  useEffect(() => {
    if (!size) return;
    renderer.resize(size.w, size.h);
    session.setViewport(size.w, size.h);
  }, [size, renderer, session]);

  useEffect(() => {
    if (!size) return;
    let raf = 0;
    let last = 0;
    let alive = true;
    let frozenDrawn: GameSession | null = null;
    const old: SkPicture[] = [];
    const frame = (now: number) => {
      if (!alive) return;
      const L = live.current;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      // paused: the last frame stays on screen, no need to redraw it (saves battery)
      if (L.frozen && frozenDrawn === L.session) {
        raf = requestAnimationFrame(frame);
        return;
      }
      frozenDrawn = L.frozen ? L.session : null;
      if (!L.frozen) L.session.update(dt);
      const pic = renderer.render(L.session, L.frozen ? 0 : dt, L.showHud);
      picture.value = pic;
      if (isWeb) {
        // CanvasKit objects live in the WASM heap: free pictures a few frames later
        old.push(pic);
        if (old.length > 3) old.shift()!.dispose();
      }
      L.onFrame?.(dt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [size, renderer, picture]);

  // keyboard support on web (space / arrow up / mouse)
  useEffect(() => {
    if (!isWeb || !interactive || typeof window === 'undefined') return;
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        live.current.session.setHolding(true);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') live.current.session.setHolding(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [interactive]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setSize({ w: Math.round(width), h: Math.round(height) });
  };

  const press = (h: boolean) => () => {
    if (interactive) live.current.session.setHolding(h);
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={onLayout}
      onStartShouldSetResponder={() => interactive}
      onMoveShouldSetResponder={() => false}
      onResponderTerminationRequest={() => false}
      onResponderGrant={press(true)}
      onResponderRelease={press(false)}
      onResponderTerminate={press(false)}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}
