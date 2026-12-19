// Settings: sound, music, haptics, graphics quality, tutorial and progress reset, credits.

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { Header, NeonButton, Panel, Toggle, type IconName } from '../kit';
import { store, useSave } from '../../data/store';
import { audio } from '../../audio/AudioManager';
import { uiFeedback } from '../../game/feedback';

export function SettingsScreen({ onBack, onQuality }: { onBack: () => void; onQuality: (q: 'high' | 'low') => void }) {
  const st = useSave((s) => s.settings);
  const [confirm, setConfirm] = useState(false);

  const set = <K extends keyof typeof st>(k: K, v: (typeof st)[K]) => {
    store.update((d) => {
      d.settings[k] = v;
    });
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,6,15,0.8)' }]} pointerEvents="none" />
      <Header title="SETTINGS" onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Animated.View entering={FadeInUp.duration(300)}>
          <Panel accent={C.cyan}>
            <Row icon="volume-high" label="SOUND EFFECTS">
              <Toggle
                value={st.sfx}
                onChange={(v) => {
                  set('sfx', v);
                  audio.setSfxEnabled(v);
                }}
              />
            </Row>
            <Row icon="music" label="MUSIC">
              <Toggle
                value={st.music}
                onChange={(v) => {
                  set('music', v);
                  audio.setMusicEnabled(v);
                }}
              />
            </Row>
            <Row icon="vibrate" label="VIBRATION">
              <Toggle value={st.haptics} onChange={(v) => set('haptics', v)} />
            </Row>
            <Row icon="creation" label="GRAPHICS" last>
              <Toggle
                value={st.quality === 'high'}
                labels={['LITE', 'HIGH']}
                onChange={(v) => {
                  const q = v ? 'high' : 'low';
                  set('quality', q);
                  onQuality(q);
                }}
              />
            </Row>
          </Panel>
        </Animated.View>

        <Animated.View entering={FadeInUp.delay(80).duration(300)}>
          <Panel accent={C.violet} style={{ marginTop: 16 }}>
            <Text style={styles.section}>HOW TO RIDE</Text>
            <Help icon="gesture-tap-hold" text="Hold anywhere to accelerate on the ground." />
            <Help icon="rotate-left" text="Hold in the air to flip backwards. Release to stop spinning." />
            <Help icon="motorbike" text="Land on both wheels. Match the slope for a PERFECT boost." />
            <Help icon="diamond-stone" text="Grab gems, ride loops and boost pads, avoid plasma mines." />
            <View style={{ alignItems: 'center', marginTop: 10 }}>
              <NeonButton
                label="REPLAY TUTORIAL HINTS"
                tone="ghost"
                size="sm"
                onPress={() =>
                  store.update((d) => {
                    d.tutorialDone = false;
                  })
                }
              />
            </View>
          </Panel>
        </Animated.View>

        <Animated.View entering={FadeInUp.delay(160).duration(300)}>
          <Panel accent={C.danger} style={{ marginTop: 16, alignItems: 'center' }}>
            <Text style={[styles.section, { alignSelf: 'flex-start' }]}>PROGRESS</Text>
            {confirm ? (
              <>
                <Text style={styles.warn}>Erase all gems, bikes, stars and missions?</Text>
                <View style={{ flexDirection: 'row', marginTop: 10 }}>
                  <NeonButton label="CANCEL" tone="ghost" size="sm" sound="back" onPress={() => setConfirm(false)} style={{ marginRight: 12 }} />
                  <NeonButton
                    label="ERASE"
                    tone="magenta"
                    size="sm"
                    onPress={() => {
                      store.reset();
                      setConfirm(false);
                      uiFeedback('deny');
                    }}
                  />
                </View>
              </>
            ) : (
              <NeonButton label="RESET PROGRESS" tone="ghost" size="sm" icon="delete-outline" onPress={() => setConfirm(true)} />
            )}
          </Panel>
        </Animated.View>

        <Text style={styles.credits}>VOLTLINE · v1.0{'\n'}Original game, art, sound and music.</Text>
      </ScrollView>
    </View>
  );
}

function Row({ icon, label, children, last }: { icon: IconName; label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <View style={[styles.row, !last && styles.rowLine]}>
      <MaterialCommunityIcons name={icon} size={22} color={C.cyan} />
      <Text style={styles.rowLabel}>{label}</Text>
      {children}
    </View>
  );
}

function Help({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.help}>
      <MaterialCommunityIcons name={icon} size={20} color={C.violet} style={{ width: 28 }} />
      <Text style={styles.helpText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(140,160,220,0.2)' },
  rowLabel: { flex: 1, fontFamily: F.bold, color: C.text, fontSize: 13, letterSpacing: 1.5, marginLeft: 12 },
  section: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2.5, marginBottom: 8 },
  help: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  helpText: { flex: 1, fontFamily: F.body, color: C.text, fontSize: 16 },
  warn: { fontFamily: F.bodyBold, color: C.text, fontSize: 16, textAlign: 'center' },
  credits: { fontFamily: F.bold, color: C.faint, fontSize: 10, letterSpacing: 2, textAlign: 'center', marginTop: 24, lineHeight: 18 },
});
