// World tabs and the eight levels of the selected world, laid out along a zig-zag route.

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { GemCounter, Header, Press, Stars } from '../kit';
import { store, totalStars, useSave } from '../../data/store';
import { THEMES, WORLD_ORDER, type WorldId } from '../../render/themes';
import { WORLD_STARS, levelUnlocked, worldUnlocked } from '../../data/progression';
import { levelsForWorld } from '../../data/levelCatalog';
import type { LevelDef } from '../../data/levels';
import { uiFeedback } from '../../game/feedback';

interface Props {
  onBack: () => void;
  onPlay: (level: LevelDef) => void;
  onWorldPreview: (world: WorldId) => void;
}

export function LevelsScreen({ onBack, onPlay, onWorldPreview }: Props) {
  const levels = useSave((s) => s.levels);
  const gems = useSave((s) => s.gems);
  const stars = useSave(totalStars);
  const initial = store.get().world;
  const [world, setWorld] = useState<WorldId>(initial);
  const save = store.get();
  const open = worldUnlocked(save, world);
  const theme = THEMES[world];
  const list = levelsForWorld(world);
  const worldStars = list.reduce((n, l) => n + (levels[l.id]?.stars ?? 0), 0);

  const pick = (w: WorldId) => {
    setWorld(w);
    onWorldPreview(w);
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,6,15,0.72)' }]} pointerEvents="none" />
      <Header title="LEVELS" onBack={onBack} right={<GemCounter value={gems} />} />

      <View style={styles.tabs}>
        {WORLD_ORDER.map((w) => {
          const th = THEMES[w];
          const sel = w === world;
          const unlocked = worldUnlocked(save, w);
          return (
            <Press key={w} onPress={() => pick(w)} sound="toggle" style={styles.tabOuter}>
              <View style={[styles.tab, { borderColor: sel ? th.track : 'rgba(140,160,220,0.25)', backgroundColor: sel ? 'rgba(20,30,70,0.95)' : 'rgba(10,14,34,0.8)' }]}>
                <View style={[styles.tabSwatch, { backgroundColor: th.track, opacity: unlocked ? 1 : 0.3 }]} />
                {unlocked ? null : <MaterialCommunityIcons name="lock" size={14} color={C.dim} style={{ position: 'absolute', right: 6, top: 6 }} />}
                <Text style={[styles.tabText, { color: sel ? C.text : C.dim }]} numberOfLines={1}>
                  {th.name.split(' ')[1]?.toUpperCase() ?? th.name.toUpperCase()}
                </Text>
              </View>
            </Press>
          );
        })}
      </View>

      <Animated.View key={world + '-title'} entering={FadeInDown.duration(300)} style={styles.worldHead}>
        <Text style={[styles.worldName, { color: theme.hud }]}>{theme.name.toUpperCase()}</Text>
        <Text style={styles.tagline}>{theme.tagline}</Text>
        <View style={styles.worldStars}>
          <MaterialCommunityIcons name="star-four-points" size={15} color={C.gold} />
          <Text style={styles.worldStarsText}>
            {worldStars} / {list.length * 3}
          </Text>
        </View>
      </Animated.View>

      {open ? (
        <ScrollView contentContainerStyle={styles.route} showsVerticalScrollIndicator={false}>
          {list.map((l, i) => {
            const rec = levels[l.id];
            const unlocked = levelUnlocked(save, l);
            const left = i % 2 === 0;
            return (
              <Animated.View key={l.id} entering={FadeInUp.delay(40 * i).duration(320)} style={[styles.nodeRow, { justifyContent: left ? 'flex-start' : 'flex-end' }]}>
                <LevelNode
                  level={l}
                  stars={rec?.stars ?? 0}
                  best={rec?.best ?? 0}
                  done={!!rec?.done}
                  unlocked={unlocked}
                  color={theme.track}
                  onPress={() => {
                    if (unlocked) onPlay(l);
                    else uiFeedback('deny');
                  }}
                />
              </Animated.View>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.locked}>
          <MaterialCommunityIcons name="lock" size={54} color={C.gold} />
          <Text style={styles.lockedTitle}>WORLD LOCKED</Text>
          <Text style={styles.lockedText}>
            Collect {WORLD_STARS[world]} stars to open {theme.name}.{'\n'}You have {stars}.
          </Text>
        </View>
      )}
    </View>
  );
}

function LevelNode({ level, stars, best, done, unlocked, color, onPress }: { level: LevelDef; stars: number; best: number; done: boolean; unlocked: boolean; color: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} sound={unlocked ? 'tap' : 'none'} style={styles.node}>
      <View style={[styles.nodeCard, { borderColor: unlocked ? color : 'rgba(140,160,220,0.2)' }]}>
        <LinearGradient colors={unlocked ? ['rgba(28,40,90,0.96)', 'rgba(8,12,30,0.96)'] : ['rgba(16,20,40,0.9)', 'rgba(8,10,22,0.9)']} style={StyleSheet.absoluteFill} />
      </View>
      <View style={styles.nodeContent}>
        <View style={[styles.nodeIndex, { backgroundColor: unlocked ? color : 'rgba(140,160,220,0.18)' }]}>
          {unlocked ? <Text style={styles.nodeIndexText}>{level.index}</Text> : <MaterialCommunityIcons name="lock" size={18} color={C.dim} />}
        </View>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={[styles.nodeName, { color: unlocked ? C.text : C.faint }]} numberOfLines={1}>
            {level.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3 }}>
            <Stars n={stars} size={14} gap={1} />
            {done && <Text style={styles.nodeBest}>BEST {best}</Text>}
          </View>
        </View>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', paddingHorizontal: 12, marginTop: 4 },
  tabOuter: { flex: 1, marginHorizontal: 4 },
  tab: { height: 50, borderRadius: 10, borderWidth: 1.5, justifyContent: 'flex-end', padding: 7, overflow: 'hidden' },
  tabSwatch: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  tabText: { fontFamily: F.bold, fontSize: 10, letterSpacing: 1 },
  worldHead: { alignItems: 'center', marginTop: 16 },
  worldName: { fontFamily: F.heading, fontSize: 22, letterSpacing: 2.5 },
  tagline: { fontFamily: F.body, color: C.dim, fontSize: 15, marginTop: 2 },
  worldStars: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  worldStarsText: { fontFamily: F.bold, color: C.gold, fontSize: 13, marginLeft: 5, letterSpacing: 1 },
  route: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 40 },
  nodeRow: { flexDirection: 'row', height: 80 },
  node: { width: '84%', height: 70 },
  nodeCard: { ...StyleSheet.absoluteFill, borderRadius: 12, borderWidth: 1.5, overflow: 'hidden', transform: [{ skewX: '-8deg' }] },
  nodeContent: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  nodeIndex: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', transform: [{ skewX: '-8deg' }] },
  nodeIndexText: { fontFamily: F.display, fontSize: 18, color: '#04101a' },
  nodeName: { fontFamily: F.heading, fontSize: 14, letterSpacing: 1 },
  nodeBest: { fontFamily: F.bold, color: C.dim, fontSize: 10, letterSpacing: 1, marginLeft: 8 },
  locked: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 80 },
  lockedTitle: { fontFamily: F.heading, color: C.text, fontSize: 20, letterSpacing: 2, marginTop: 12 },
  lockedText: { fontFamily: F.body, color: C.dim, fontSize: 17, textAlign: 'center', marginTop: 8 },
});
