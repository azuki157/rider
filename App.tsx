import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTypeface } from '@shopify/react-native-skia';
import { Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { GameCanvas } from './src/game/GameCanvas';
import { GameSession } from './src/game/session';
import { Renderer } from './src/render/Renderer';
import { THEMES, type WorldId } from './src/render/themes';

// Temporary harness: straight into an endless run (menus come next).
export default function App() {
  const typeface = useTypeface(Orbitron_800ExtraBold);
  const params = typeof window !== 'undefined' && window.location ? new URLSearchParams(window.location.search) : null;
  const world = (params?.get('world') as WorldId) || 'aurora';
  const demo = params?.get('demo') === '1';
  const [seed] = useState(() => Number(params?.get('seed')) || 7);
  const renderer = useMemo(() => {
    const r = new Renderer();
    r.setTheme(THEMES[world]);
    return r;
  }, [world]);
  const session = useMemo(
    () => new GameSession({ mode: demo ? 'demo' : 'endless', world, bike: (params?.get('bike') as never) || 'volt', trail: 'stream', seed, tutorial: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, seed, demo],
  );
  renderer.setTypeface(typeface);
  return (
    <View style={styles.root}>
      <GameCanvas session={session} renderer={renderer} interactive={!demo} showHud onFrame={fpsProbe} />
    </View>
  );
}

let frames = 0;
let acc = 0;
function fpsProbe(dt: number) {
  frames++;
  acc += dt;
  if (acc > 1) {
    (globalThis as { __fps?: number }).__fps = Math.round(frames / acc);
    frames = 0;
    acc = 0;
  }
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: '#05060f' } });
