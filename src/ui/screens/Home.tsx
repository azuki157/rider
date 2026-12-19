// Main menu, over the live attract-mode ride. World picker for endless runs, the big RIDE button
// and the routes to levels, garage, missions and settings.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { GemCounter, IconButton, NeonButton, Press, Stars } from '../kit';
import { Logo } from '../Logo';
import { store, totalStars, useSave } from '../../data/store';
import { THEMES, WORLD_ORDER, type WorldId } from '../../render/themes';
import { WORLD_STARS, claimGift, giftReady, GIFT_COOLDOWN, worldUnlocked } from '../../data/progression';
import { rankTitle } from '../../data/missions';
import { bikeById } from '../../data/bikes';
import { uiFeedback } from '../../game/feedback';

interface Props {
  onRide: (world: WorldId) => void;
  onLevels: () => void;
  onGarage: () => void;
  onMissions: () => void;
  onSettings: () => void;
  onWorldPreview: (world: WorldId) => void;
  onGift: (amount: number) => void;
}

export function HomeScreen({ onRide, onLevels, onGarage, onMissions, onSettings, onWorldPreview, onGift }: Props) {
  const gems = useSave((s) => s.gems);
  const world = useSave((s) => s.world);
  const best = useSave((s) => s.bestEndless[s.world]);
  const stars = useSave(totalStars);
  const rank = useSave((s) => s.missions.rank);
  const missionsDone = useSave((s) => s.missions.slots.filter((m) => m.done).length);
  const bike = useSave((s) => s.bike);
  const lastGift = useSave((s) => s.lastGift);
  const save = store.get();
  const unlocked = worldUnlocked(save, world);
  const theme = THEMES[world];

  // re-render once a minute so the gift timer stays fresh
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const gift = giftReady({ ...save, lastGift }, now);
  const giftIn = Math.max(0, GIFT_COOLDOWN - (now - lastGift));

  const cycle = (dir: number) => {
    const i = WORLD_ORDER.indexOf(world);
    const next = WORLD_ORDER[(i + dir + WORLD_ORDER.length) % WORLD_ORDER.length];
    store.update((d) => {
      d.world = next;
    });
    onWorldPreview(next);
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <LinearGradient pointerEvents="none" colors={['rgba(5,6,15,0.85)', 'rgba(5,6,15,0)']} style={[styles.shade, { top: 0, height: 260 }]} />
      <LinearGradient pointerEvents="none" colors={['rgba(5,6,15,0)', 'rgba(5,6,15,0.92)']} style={[styles.shade, { bottom: 0, height: 380 }]} />

      <Animated.View entering={FadeInDown.duration(380)} style={styles.topBar}>
        <IconButton icon="cog" onPress={onSettings} label="Settings" />
        <Press onPress={onMissions} style={styles.rankChip}>
          <MaterialCommunityIcons name="shield-star" size={18} color={C.violet} />
          <Text style={styles.rankText}>
            RANK {rank} · {rankTitle(rank)}
          </Text>
        </Press>
        <GemCounter value={gems} />
      </Animated.View>

      <Animated.View entering={FadeIn.delay(80).duration(600)} style={styles.logo} pointerEvents="none">
        <Logo size={48} />
      </Animated.View>

      <View style={{ flex: 1 }} pointerEvents="box-none" />

      <Animated.View entering={FadeInUp.delay(120).duration(420)} style={styles.worldRow}>
        <IconButton icon="chevron-left" onPress={() => cycle(-1)} size={42} label="Previous world" />
        <View style={styles.worldInfo}>
          <Text style={[styles.worldName, { color: theme.hud }]}>{theme.name.toUpperCase()}</Text>
          {unlocked ? (
            <Text style={styles.best}>
              BEST <Text style={{ color: C.text }}>{best}</Text>
            </Text>
          ) : (
            <View style={styles.lockRow}>
              <MaterialCommunityIcons name="lock" size={14} color={C.gold} />
              <Text style={[styles.best, { color: C.gold, marginLeft: 4 }]}>
                {stars}/{WORLD_STARS[world]}
              </Text>
              <MaterialCommunityIcons name="star-four-points" size={13} color={C.gold} style={{ marginLeft: 3 }} />
              <Text style={[styles.best, { marginLeft: 6 }]}>TO UNLOCK</Text>
            </View>
          )}
        </View>
        <IconButton icon="chevron-right" onPress={() => cycle(1)} size={42} label="Next world" />
      </Animated.View>

      <Animated.View entering={FadeInUp.delay(180).duration(420)} style={styles.rideWrap}>
        {unlocked ? (
          <NeonButton label="RIDE" sub="ENDLESS RUN" tone="lime" size="xl" icon="play" pulse onPress={() => onRide(world)} style={{ minWidth: 250 }} />
        ) : (
          <NeonButton label="LOCKED" sub="EARN STARS IN LEVELS" tone="ghost" size="xl" icon="lock" onPress={onLevels} style={{ minWidth: 250 }} />
        )}
      </Animated.View>

      <Animated.View entering={FadeInUp.delay(240).duration(420)} style={styles.tiles}>
        <Tile icon="map-marker-path" label="LEVELS" info={<Stars n={1} max={1} size={12} />} infoText={`${stars}/96`} onPress={onLevels} color={C.cyan} />
        <Tile icon="motorbike" label="GARAGE" infoText={bikeById(bike).name.toUpperCase()} onPress={onGarage} color={C.magenta} />
        <Tile icon="target" label="MISSIONS" infoText={`${missionsDone}/3`} onPress={onMissions} color={C.violet} />
      </Animated.View>

      <Animated.View entering={FadeInUp.delay(300).duration(420)} style={styles.giftRow}>
        {gift ? (
          <GiftButton
            onPress={() => {
              const n = claimGift();
              if (n > 0) {
                uiFeedback('reward');
                onGift(n);
              }
            }}
          />
        ) : (
          <View style={styles.giftWait}>
            <MaterialCommunityIcons name="gift-outline" size={16} color={C.dim} />
            <Text style={styles.giftWaitText}>FREE GIFT IN {formatDur(giftIn)}</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

function formatDur(ms: number): string {
  const m = Math.ceil(ms / 60000);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}H ${String(m % 60).padStart(2, '0')}M` : `${m}M`;
}

function Tile({ icon, label, infoText, info, onPress, color }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; infoText: string; info?: React.ReactNode; onPress: () => void; color: string }) {
  return (
    <Press onPress={onPress} style={styles.tileOuter}>
      <View style={[styles.tile, { borderColor: color + '88' }]}>
        <LinearGradient colors={['rgba(30,40,86,0.95)', 'rgba(8,11,28,0.95)']} style={StyleSheet.absoluteFill} />
        <View style={[styles.tileBar, { backgroundColor: color }]} />
      </View>
      <View style={styles.tileContent}>
        <MaterialCommunityIcons name={icon} size={30} color={color} />
        <Text style={styles.tileLabel}>{label}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {info}
          <Text style={styles.tileInfo} numberOfLines={1}>
            {infoText}
          </Text>
        </View>
      </View>
    </Press>
  );
}

function GiftButton({ onPress }: { onPress: () => void }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withSequence(withTiming(1, { duration: 140 }), withTiming(-1, { duration: 140 }), withTiming(0, { duration: 140 }), withTiming(0, { duration: 1400 })), -1);
  }, [t]);
  const a = useAnimatedStyle(() => ({ transform: [{ rotate: `${t.value * 10}deg` }] }));
  return (
    <Press onPress={onPress} sound="none" style={styles.gift}>
      <Animated.View style={a}>
        <MaterialCommunityIcons name="gift" size={22} color={C.gold} />
      </Animated.View>
      <Text style={styles.giftText}>FREE GIFT READY</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', left: 0, right: 0 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 },
  rankChip: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 34, borderRadius: 17,
    backgroundColor: 'rgba(8,10,26,0.7)', borderWidth: 1, borderColor: 'rgba(167,123,255,0.45)',
  },
  rankText: { fontFamily: F.bold, color: C.text, fontSize: 11, letterSpacing: 1.5, marginLeft: 6 },
  logo: { alignItems: 'center', marginTop: 26 },
  worldRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22 },
  worldInfo: { alignItems: 'center', flex: 1 },
  worldName: { fontFamily: F.heading, fontSize: 20, letterSpacing: 2.5, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
  best: { fontFamily: F.bold, color: C.dim, fontSize: 12, letterSpacing: 2, marginTop: 4 },
  lockRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  rideWrap: { alignItems: 'center', marginTop: 18, marginBottom: 22 },
  tiles: { flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 12 },
  tileOuter: { width: 108, height: 112, marginHorizontal: 6 },
  tile: { ...StyleSheet.absoluteFill, borderRadius: 14, borderWidth: 1.5, overflow: 'hidden', transform: [{ skewX: '-8deg' }] },
  tileBar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3 },
  tileContent: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { fontFamily: F.heading, color: C.text, fontSize: 12, letterSpacing: 1.5, marginTop: 6 },
  tileInfo: { fontFamily: F.body, color: C.dim, fontSize: 14, marginTop: 2, marginLeft: 3 },
  giftRow: { alignItems: 'center', marginTop: 16, marginBottom: 14, minHeight: 40 },
  gift: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,200,61,0.14)', borderWidth: 1.5, borderColor: C.gold,
  },
  giftText: { fontFamily: F.heading, color: C.gold, fontSize: 12, letterSpacing: 1.5, marginLeft: 8 },
  giftWait: { flexDirection: 'row', alignItems: 'center', height: 40 },
  giftWaitText: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 1.5, marginLeft: 6 },
});
