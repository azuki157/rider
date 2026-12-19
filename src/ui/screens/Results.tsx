// End-of-run screen: crash / level complete. Animates score, stars, gems, mission progress and
// unlocks, then offers a one-tap retry (or the next level).

import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { Bar, GemIcon, NeonButton, Panel, useCountUp } from '../kit';
import type { RunResult } from '../../game/session';
import type { RunReward } from '../../data/progression';
import type { LevelDef } from '../../data/levels';
import { missionText } from '../../data/missions';
import { THEMES } from '../../render/themes';
import { bikeById } from '../../data/bikes';
import { audio } from '../../audio/AudioManager';
import { haptic } from '../../game/feedback';

interface Props {
  result: RunResult;
  reward: RunReward;
  level?: LevelDef;
  hasNext: boolean;
  onRetry: () => void;
  onNext: () => void;
  onHome: () => void;
  onLevels: () => void;
}

export function ResultsScreen({ result, reward, level, hasNext, onRetry, onNext, onHome, onLevels }: Props) {
  const won = result.mode === 'level' && result.finished;
  const isLevel = result.mode === 'level';
  const [target, setTarget] = useState(0);
  const score = useCountUp(target, 700);

  useEffect(() => {
    const t1 = setTimeout(() => setTarget(result.score), 260);
    const t2 = setTimeout(() => {
      if (reward.newBest) {
        audio.play('newBest');
        haptic.success();
      }
    }, 1000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [result.score, reward.newBest]);

  const heading = won ? 'LEVEL CLEAR' : isLevel ? 'CRASHED' : reward.newBest ? 'NEW BEST' : 'WIPEOUT';
  const color = won ? C.lime : reward.newBest ? C.gold : C.magenta;

  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.backdrop}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Animated.Text entering={ZoomIn.springify().damping(12)} style={[styles.heading, { color, textShadowColor: color }]}>
          {heading}
        </Animated.Text>
        <Animated.Text entering={FadeInDown.delay(120)} style={styles.where}>
          {isLevel && level ? `${THEMES[level.world].name.toUpperCase()} · ${level.index} · ${level.name}` : `${THEMES[result.world].name.toUpperCase()} · ENDLESS`}
        </Animated.Text>

        {isLevel && (
          <View style={styles.starsRow}>
            {[0, 1, 2].map((i) => (
              <BigStar key={i} on={i < reward.stars} delay={420 + i * 260} fresh={i >= reward.prevStars} />
            ))}
          </View>
        )}

        <Text style={styles.scoreLabel}>SCORE</Text>
        <Text style={styles.score}>{score}</Text>
        <Text style={styles.best}>
          {reward.newBest ? 'PERSONAL RECORD' : `BEST ${reward.best}`}
          {isLevel && level ? `   ·   ★★★ AT ${level.targetScore}` : ''}
        </Text>
        {isLevel && !won && (
          <View style={styles.progressWrap}>
            <Bar value={result.progress} color={C.magenta} style={{ flex: 1 }} />
            <Text style={styles.progressText}>{Math.round(result.progress * 100)}%</Text>
          </View>
        )}

        <Animated.View entering={FadeInUp.delay(300).duration(320)} style={styles.statRow}>
          <Stat icon="rotate-left" value={result.flips} label="FLIPS" />
          <Stat icon="target" value={result.perfects} label="PERFECT" />
          <Stat icon="sync" value={result.loops} label="LOOPS" />
          <Stat icon="map-marker-distance" value={Math.floor(result.distance / 30)} label="METRES" />
        </Animated.View>

        <Animated.View entering={FadeInUp.delay(420).duration(320)}>
          <Panel style={styles.rewards} accent={C.gold}>
            <RewardLine label="GEMS COLLECTED" value={reward.gemsCollected} />
            {reward.bonus > 0 && <RewardLine label="LEVEL BONUS" value={reward.bonus} />}
            {reward.missionGems > 0 && <RewardLine label="MISSIONS" value={reward.missionGems} />}
            {reward.rankGems > 0 && <RewardLine label={`RANK ${reward.rankUp} REACHED`} value={reward.rankGems} highlight />}
            <View style={styles.totalLine}>
              <Text style={styles.totalLabel}>TOTAL</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <GemIcon size={18} />
                <Text style={styles.totalValue}>+{reward.totalGems}</Text>
              </View>
            </View>
          </Panel>
        </Animated.View>

        {reward.missions.some((m) => m.completed || m.slot.progress > m.before) && (
          <Animated.View entering={FadeInUp.delay(520).duration(320)}>
            <Panel style={styles.rewards} accent={C.violet}>
              <Text style={styles.section}>MISSIONS</Text>
              {reward.missions
                .filter((m) => m.completed || m.slot.progress > m.before)
                .map((m, i) => (
                  <View key={i} style={styles.missionRow}>
                    <MaterialCommunityIcons name={m.completed ? 'check-decagram' : 'progress-clock'} size={18} color={m.completed ? C.lime : C.cyan} />
                    <Text style={[styles.missionText, m.completed && { color: C.lime }]} numberOfLines={2}>
                      {missionText(m.slot)}
                    </Text>
                    <Text style={styles.missionProg}>{m.completed ? 'DONE' : `${fmt(m.slot.progress)}/${fmt(m.slot.target)}`}</Text>
                  </View>
                ))}
            </Panel>
          </Animated.View>
        )}

        {(reward.unlockedWorlds.length > 0 || reward.unlockedBikes.length > 0) && (
          <Animated.View entering={ZoomIn.delay(700).springify()}>
            <Panel style={styles.rewards} accent={C.lime}>
              {reward.unlockedWorlds.map((w) => (
                <Text key={w} style={styles.unlock}>
                  NEW WORLD UNLOCKED · {THEMES[w].name.toUpperCase()}
                </Text>
              ))}
              {reward.unlockedBikes.map((b) => (
                <Text key={b} style={styles.unlock}>
                  NEW BIKE · {bikeById(b).name.toUpperCase()}
                </Text>
              ))}
            </Panel>
          </Animated.View>
        )}

        <Animated.View entering={FadeInUp.delay(380).duration(320)} style={styles.buttons}>
          {won && hasNext ? (
            <>
              <NeonButton label="NEXT LEVEL" tone="lime" size="lg" icon="skip-next" onPress={onNext} pulse style={styles.mainBtn} />
              <View style={styles.row}>
                <NeonButton label="REPLAY" tone="cyan" size="md" icon="restart" onPress={onRetry} style={styles.smallBtn} />
                <NeonButton label="LEVELS" tone="ghost" size="md" icon="map-marker-path" sound="back" onPress={onLevels} style={styles.smallBtn} />
              </View>
            </>
          ) : (
            <>
              <NeonButton label="RETRY" tone={won ? 'cyan' : 'lime'} size="lg" icon="restart" onPress={onRetry} pulse={!won} style={styles.mainBtn} />
              <View style={styles.row}>
                {isLevel && <NeonButton label="LEVELS" tone="ghost" size="md" icon="map-marker-path" sound="back" onPress={onLevels} style={styles.smallBtn} />}
                <NeonButton label="HOME" tone="ghost" size="md" icon="home" sound="back" onPress={onHome} style={styles.smallBtn} />
              </View>
            </>
          )}
        </Animated.View>
      </ScrollView>
    </Animated.View>
  );
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

function BigStar({ on, delay, fresh }: { on: boolean; delay: number; fresh: boolean }) {
  const s = useSharedValue(on ? 0 : 1);
  useEffect(() => {
    if (!on) return;
    s.value = withDelay(delay, withSequence(withTiming(1.35, { duration: 160 }), withSpring(1, { damping: 7 })));
    const t = setTimeout(() => {
      audio.play(fresh ? 'reward' : 'scoreTick', { rate: 1 + delay / 2600 });
      haptic.medium();
    }, delay);
    return () => clearTimeout(t);
  }, [on, delay, fresh, s]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }, { rotate: `${(1 - Math.min(1, s.value)) * -90}deg` }] }));
  return (
    <View style={styles.starSlot}>
      <MaterialCommunityIcons name="star-four-points" size={54} color="rgba(160,180,230,0.18)" style={StyleSheet.absoluteFill} />
      {on && (
        <Animated.View style={[StyleSheet.absoluteFill, a]}>
          <MaterialCommunityIcons name="star-four-points" size={54} color={C.gold} />
        </Animated.View>
      )}
    </View>
  );
}

function Stat({ icon, value, label }: { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; value: number; label: string }) {
  const v = useCountUp(value, 900);
  return (
    <View style={styles.stat}>
      <MaterialCommunityIcons name={icon} size={20} color={C.cyan} />
      <Text style={styles.statValue}>{v}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function RewardLine({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <View style={styles.rewardLine}>
      <Text style={[styles.rewardLabel, highlight && { color: C.violet }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <GemIcon size={14} />
        <Text style={styles.rewardValue}>+{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(3,4,12,0.8)' },
  scroll: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 30, paddingBottom: 40 },
  heading: { fontFamily: F.display, fontSize: 40, letterSpacing: 3, textShadowRadius: 22 },
  where: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2, marginTop: 6, textAlign: 'center' },
  starsRow: { flexDirection: 'row', marginTop: 16 },
  starSlot: { width: 62, height: 58, alignItems: 'center', justifyContent: 'center', marginHorizontal: 4 },
  scoreLabel: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 3, marginTop: 16 },
  score: { fontFamily: F.display, color: C.text, fontSize: 64, lineHeight: 72 },
  best: { fontFamily: F.bold, color: C.gold, fontSize: 11, letterSpacing: 2 },
  progressWrap: { flexDirection: 'row', alignItems: 'center', width: '80%', marginTop: 12 },
  progressText: { fontFamily: F.bold, color: C.magenta, fontSize: 12, marginLeft: 8 },
  statRow: { flexDirection: 'row', marginTop: 18, alignSelf: 'stretch', justifyContent: 'space-around' },
  stat: { alignItems: 'center', minWidth: 70 },
  statValue: { fontFamily: F.heading, color: C.text, fontSize: 20, marginTop: 2 },
  statLabel: { fontFamily: F.bold, color: C.dim, fontSize: 9, letterSpacing: 1.5 },
  rewards: { alignSelf: 'stretch', marginTop: 14, width: 340, maxWidth: '100%' },
  rewardLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  rewardLabel: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 1.5 },
  rewardValue: { fontFamily: F.heading, color: C.gold, fontSize: 14, marginLeft: 4 },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,200,61,0.4)', marginTop: 6, paddingTop: 8 },
  totalLabel: { fontFamily: F.heading, color: C.text, fontSize: 13, letterSpacing: 2 },
  totalValue: { fontFamily: F.display, color: C.gold, fontSize: 20, marginLeft: 5 },
  section: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2.5, marginBottom: 6 },
  missionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  missionText: { flex: 1, fontFamily: F.bodyBold, color: C.text, fontSize: 15, marginLeft: 8 },
  missionProg: { fontFamily: F.bold, color: C.dim, fontSize: 10, letterSpacing: 1, marginLeft: 6 },
  unlock: { fontFamily: F.heading, color: C.lime, fontSize: 13, letterSpacing: 1.5, textAlign: 'center', paddingVertical: 3 },
  buttons: { alignItems: 'center', marginTop: 22 },
  mainBtn: { minWidth: 250, marginBottom: 12 },
  row: { flexDirection: 'row' },
  smallBtn: { minWidth: 130, marginHorizontal: 6 },
});
