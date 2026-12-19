// In-run chrome: pause button and the pause menu. The score HUD itself is drawn in the game canvas.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { C, F } from '../theme';
import { IconButton, NeonButton, Toggle } from '../kit';
import { store, useSave } from '../../data/store';
import { audio } from '../../audio/AudioManager';

export function PauseButton({ onPress }: { onPress: () => void }) {
  return (
    <View style={styles.pauseBtn} pointerEvents="box-none">
      <IconButton icon="pause" onPress={onPress} size={44} label="Pause" />
    </View>
  );
}

interface PauseProps {
  title: string;
  sub?: string;
  onResume: () => void;
  onRestart: () => void;
  onQuit: () => void;
}

export function PauseMenu({ title, sub, onResume, onRestart, onQuit }: PauseProps) {
  const sfx = useSave((s) => s.settings.sfx);
  const music = useSave((s) => s.settings.music);
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={styles.backdrop}>
      <Animated.View entering={ZoomIn.springify().damping(16)} style={styles.card}>
        <Text style={styles.paused}>PAUSED</Text>
        <Text style={styles.title}>{title}</Text>
        {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        <View style={{ height: 22 }} />
        <NeonButton label="RESUME" tone="lime" size="lg" icon="play" onPress={onResume} style={styles.btn} />
        <NeonButton label="RESTART" tone="cyan" size="md" icon="restart" onPress={onRestart} style={styles.btn} />
        <NeonButton label="QUIT" tone="ghost" size="md" icon="home" sound="back" onPress={onQuit} style={styles.btn} />
        <View style={styles.toggles}>
          <View style={styles.toggleItem}>
            <Text style={styles.toggleLabel}>SFX</Text>
            <Toggle
              value={sfx}
              onChange={(v) => {
                store.update((d) => {
                  d.settings.sfx = v;
                });
                audio.setSfxEnabled(v);
              }}
            />
          </View>
          <View style={styles.toggleItem}>
            <Text style={styles.toggleLabel}>MUSIC</Text>
            <Toggle
              value={music}
              onChange={(v) => {
                store.update((d) => {
                  d.settings.music = v;
                });
                audio.setMusicEnabled(v);
              }}
            />
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pauseBtn: { position: 'absolute', left: 14, top: 10 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(3,4,12,0.72)', alignItems: 'center', justifyContent: 'center' },
  card: { alignItems: 'center', paddingHorizontal: 28, paddingVertical: 26 },
  paused: { fontFamily: F.display, color: C.text, fontSize: 40, letterSpacing: 4 },
  title: { fontFamily: F.bold, color: C.cyan, fontSize: 13, letterSpacing: 2.5, marginTop: 6 },
  sub: { fontFamily: F.body, color: C.dim, fontSize: 16, marginTop: 4 },
  btn: { minWidth: 230, marginBottom: 12 },
  toggles: { flexDirection: 'row', marginTop: 14 },
  toggleItem: { alignItems: 'center', marginHorizontal: 14 },
  toggleLabel: { fontFamily: F.bold, color: C.dim, fontSize: 10, letterSpacing: 2, marginBottom: 6 },
});
