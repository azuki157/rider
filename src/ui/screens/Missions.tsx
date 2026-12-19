// Rank, the three active missions and lifetime stats.

import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { Bar, GemCounter, GemIcon, Header, Panel } from '../kit';
import { useSave } from '../../data/store';
import { missionReward, missionText, rankReward, rankTitle } from '../../data/missions';

export function MissionsScreen({ onBack }: { onBack: () => void }) {
  const gems = useSave((s) => s.gems);
  const missions = useSave((s) => s.missions);
  const stats = useSave((s) => s.stats);
  const done = missions.slots.filter((m) => m.done).length;
  const rows: [string, string][] = [
    ['RUNS', String(stats.runs)],
    ['FLIPS LANDED', String(stats.flips)],
    ['PERFECT LANDINGS', String(stats.perfects)],
    ['BEST JUMP', stats.bestJumpFlips ? `${stats.bestJumpFlips}× FLIP` : '—'],
    ['LOOPS', String(stats.loops)],
    ['OVERDRIVES', String(stats.overdrives)],
    ['CLOSE CALLS', String(stats.closeCalls)],
    ['GEMS COLLECTED', String(stats.gems)],
    ['DISTANCE', `${Math.floor(stats.distance / 30).toLocaleString('en-US')} m`],
    ['LEVELS CLEARED', String(stats.levelsDone)],
    ['TIME RIDING', `${Math.floor(stats.playTime / 60)} min`],
  ];
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,6,15,0.78)' }]} pointerEvents="none" />
      <Header title="MISSIONS" onBack={onBack} right={<GemCounter value={gems} />} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInUp.duration(320)} style={styles.rank}>
          <View style={styles.badge}>
            <LinearGradient colors={[C.violet, '#4b2a9a']} style={StyleSheet.absoluteFill} />
            <Text style={styles.badgeNum}>{missions.rank}</Text>
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={styles.rankLabel}>RANK {missions.rank}</Text>
            <Text style={styles.rankTitle}>{rankTitle(missions.rank)}</Text>
            <Bar value={done / 3} color={C.violet} style={{ marginTop: 8 }} />
            <View style={styles.rankReward}>
              <Text style={styles.small}>CLEAR ALL 3 TO RANK UP  +</Text>
              <GemIcon size={13} />
              <Text style={[styles.small, { color: C.gold }]}>{rankReward(missions.rank)}</Text>
            </View>
          </View>
        </Animated.View>

        {missions.slots.map((m, i) => (
          <Animated.View key={m.t + i} entering={FadeInUp.delay(80 + i * 70).duration(320)}>
            <Panel style={styles.mission} accent={m.done ? C.lime : C.violet}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={[styles.check, { borderColor: m.done ? C.lime : 'rgba(160,180,230,0.35)', backgroundColor: m.done ? 'rgba(157,255,74,0.18)' : 'transparent' }]}>
                  {m.done && <MaterialCommunityIcons name="check-bold" size={18} color={C.lime} />}
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={[styles.missionText, m.done && { color: C.dim, textDecorationLine: 'line-through' }]}>{missionText(m)}</Text>
                  {!m.done && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                      <Bar value={m.progress / m.target} color={C.cyan} style={{ flex: 1 }} />
                      <Text style={styles.progress}>
                        {fmt(m.progress)}/{fmt(m.target)}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={styles.reward}>
                  <GemIcon size={15} />
                  <Text style={styles.rewardText}>{missionReward(m, missions.rank)}</Text>
                </View>
              </View>
            </Panel>
          </Animated.View>
        ))}

        <Animated.View entering={FadeInUp.delay(320).duration(320)}>
          <Panel style={{ marginTop: 18 }} accent={C.cyan}>
            <Text style={styles.section}>CAREER</Text>
            {rows.map(([k, v]) => (
              <View key={k} style={styles.statRow}>
                <Text style={styles.statKey}>{k}</Text>
                <Text style={styles.statVal}>{v}</Text>
              </View>
            ))}
          </Panel>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '');
}

const styles = StyleSheet.create({
  rank: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  badge: { width: 74, height: 74, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '45deg' }], borderWidth: 2, borderColor: '#d9c6ff' },
  badgeNum: { fontFamily: F.display, color: '#fff', fontSize: 28, transform: [{ rotate: '-45deg' }] },
  rankLabel: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2 },
  rankTitle: { fontFamily: F.display, color: C.text, fontSize: 22, letterSpacing: 2 },
  rankReward: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  small: { fontFamily: F.bold, color: C.dim, fontSize: 10, letterSpacing: 1, marginHorizontal: 2 },
  mission: { marginBottom: 10 },
  check: { width: 32, height: 32, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  missionText: { fontFamily: F.bodyBold, color: C.text, fontSize: 17 },
  progress: { fontFamily: F.bold, color: C.dim, fontSize: 11, marginLeft: 8, minWidth: 54, textAlign: 'right' },
  reward: { flexDirection: 'row', alignItems: 'center', marginLeft: 10 },
  rewardText: { fontFamily: F.heading, color: C.gold, fontSize: 14, marginLeft: 3 },
  section: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2.5, marginBottom: 8 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(140,160,220,0.18)' },
  statKey: { fontFamily: F.body, color: C.dim, fontSize: 16 },
  statVal: { fontFamily: F.heading, color: C.text, fontSize: 14 },
});
