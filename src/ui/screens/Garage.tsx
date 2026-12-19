// Garage: bike carousel with a live preview, buy / equip, and trail styles.
// Bikes are cosmetic; every bike rides with the same physics so progression never buys skill.

import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F } from '../theme';
import { GemCounter, GemIcon, Header, IconButton, NeonButton, Panel, Press } from '../kit';
import { BikePreview } from '../BikePreview';
import { BIKES, TRAILS, type BikeId, type TrailId } from '../../data/bikes';
import { store, useSave } from '../../data/store';
import { buyBike, buyTrail } from '../../data/progression';
import { uiFeedback } from '../../game/feedback';

interface Props {
  onBack: () => void;
  /** restart the background demo with this look */
  onLook: (bike: BikeId, trail: TrailId) => void;
}

const TRAIL_COLORS: Record<TrailId, string[]> = {
  stream: ['#3fe0ff', '#bff6ff'],
  spark: ['#ffc83d', '#ff7a2e'],
  pulse: ['#a77bff', '#3fe0ff'],
  flame: ['#ff3d9a', '#ffc83d'],
  prism: ['#ff4d5e', '#ffd84d', '#4dff9a', '#4dc3ff', '#b46bff'],
};

export function GarageScreen({ onBack, onLook }: Props) {
  const gems = useSave((s) => s.gems);
  const owned = useSave((s) => s.ownedBikes);
  const equipped = useSave((s) => s.bike);
  const ownedTrails = useSave((s) => s.ownedTrails);
  const trail = useSave((s) => s.trail);
  const quality = useSave((s) => s.settings.quality);
  const [idx, setIdx] = useState(Math.max(0, BIKES.findIndex((b) => b.id === equipped)));
  const bike = BIKES[idx];
  const isOwned = owned.includes(bike.id);
  const isEquipped = equipped === bike.id;
  const levelsDone = useSave((s) => s.stats.levelsDone);

  const go = (dir: number) => {
    const n = (idx + dir + BIKES.length) % BIKES.length;
    setIdx(n);
  };

  const equip = () => {
    store.update((d) => {
      d.bike = bike.id;
    });
    onLook(bike.id, store.get().trail);
  };

  const buy = () => {
    if (buyBike(bike.id)) {
      uiFeedback('unlock');
      onLook(bike.id, store.get().trail);
    } else uiFeedback('deny');
  };

  let action: React.ReactNode;
  if (isEquipped) {
    action = <NeonButton label="EQUIPPED" tone="ghost" size="lg" icon="check-bold" sound="none" style={{ minWidth: 230 }} />;
  } else if (isOwned) {
    action = <NeonButton label="RIDE THIS" tone="cyan" size="lg" icon="motorbike" onPress={equip} style={{ minWidth: 230 }} />;
  } else if (bike.unlock) {
    const need = bike.unlock.kind === 'levels' ? `FINISH ALL LEVELS  ${levelsDone}/${bike.unlock.count}` : `REACH RANK ${bike.unlock.rank}`;
    action = <NeonButton label="LOCKED" sub={need} tone="ghost" size="lg" icon="lock" sound="none" style={{ minWidth: 230 }} />;
  } else {
    const afford = gems >= bike.price;
    action = (
      <NeonButton
        label={`UNLOCK`}
        tone={afford ? 'gold' : 'ghost'}
        size="lg"
        sound="none"
        onPress={buy}
        style={{ minWidth: 230 }}
        right={
          <View style={styles.price}>
            <GemIcon size={18} />
            <Text style={[styles.priceText, { color: afford ? '#1d1000' : C.text }]}>{bike.price}</Text>
          </View>
        }
      />
    );
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,6,15,0.55)' }]} pointerEvents="none" />
      <Header title="GARAGE" onBack={onBack} right={<GemCounter value={gems} />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }} showsVerticalScrollIndicator={false}>
        <View style={styles.stage}>
          <BikePreview bike={bike.id} locked={!isOwned} quality={quality} />
          <View style={styles.arrows} pointerEvents="box-none">
            <IconButton icon="chevron-left" onPress={() => go(-1)} label="Previous bike" />
            <IconButton icon="chevron-right" onPress={() => go(1)} label="Next bike" />
          </View>
        </View>

        <Animated.View key={bike.id} entering={FadeIn.duration(260)} style={styles.info}>
          <Text style={[styles.cls, { color: bike.glow, borderColor: bike.glow }]}>{bike.cls}</Text>
          <Text style={[styles.name, { color: bike.glow }]}>{bike.name.toUpperCase()}</Text>
          <Text style={styles.blurb}>{bike.blurb}</Text>
          <View style={styles.dots}>
            {BIKES.map((b, i) => (
              <View key={b.id} style={[styles.dot, { backgroundColor: i === idx ? b.glow : owned.includes(b.id) ? 'rgba(220,230,255,0.45)' : 'rgba(140,160,220,0.18)' }]} />
            ))}
          </View>
          <View style={{ marginTop: 14 }}>{action}</View>
        </Animated.View>

        <Animated.View entering={FadeInUp.delay(100).duration(360)}>
          <Panel style={styles.trails} accent={C.magenta}>
            <Text style={styles.section}>LIGHT TRAIL</Text>
            <View style={styles.trailRow}>
              {TRAILS.map((t) => {
                const has = ownedTrails.includes(t.id);
                const sel = trail === t.id;
                return (
                  <Press
                    key={t.id}
                    sound="none"
                    onPress={() => {
                      if (has) {
                        uiFeedback('toggle');
                        store.update((d) => {
                          d.trail = t.id;
                        });
                        onLook(store.get().bike, t.id);
                      } else if (buyTrail(t.id)) {
                        uiFeedback('unlock');
                        onLook(store.get().bike, t.id);
                      } else uiFeedback('deny');
                    }}
                    style={[styles.trail, { borderColor: sel ? C.cyan : 'rgba(140,160,220,0.25)' }]}
                  >
                    <View style={styles.swatchRow}>
                      {TRAIL_COLORS[t.id].map((c, i) => (
                        <View key={i} style={[styles.swatch, { backgroundColor: c, opacity: has ? 1 : 0.45 }]} />
                      ))}
                    </View>
                    <Text style={[styles.trailName, { color: has ? C.text : C.dim }]}>{t.name.toUpperCase()}</Text>
                    {sel ? (
                      <MaterialCommunityIcons name="check-circle" size={16} color={C.cyan} />
                    ) : has ? (
                      <Text style={styles.trailState}>OWNED</Text>
                    ) : (
                      <View style={styles.trailPrice}>
                        <GemIcon size={13} />
                        <Text style={[styles.trailState, { color: gems >= t.price ? C.gold : C.dim }]}>{t.price}</Text>
                      </View>
                    )}
                  </Press>
                );
              })}
            </View>
            <Text style={styles.note}>Bikes and trails are pure style: every ride handles the same.</Text>
          </Panel>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { height: 230, marginTop: 4 },
  arrows: { ...StyleSheet.absoluteFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  info: { alignItems: 'center', paddingHorizontal: 24 },
  name: { fontFamily: F.display, fontSize: 30, letterSpacing: 3 },
  cls: {
    fontFamily: F.display, fontSize: 10, letterSpacing: 2.5, paddingHorizontal: 8, paddingVertical: 2,
    borderWidth: 1, borderRadius: 3, marginBottom: 4, opacity: 0.85, overflow: 'hidden',
  },
  blurb: { fontFamily: F.body, color: C.dim, fontSize: 17, marginTop: 2 },
  dots: { flexDirection: 'row', marginTop: 10 },
  dot: { width: 18, height: 4, borderRadius: 2, marginHorizontal: 3 },
  price: { flexDirection: 'row', alignItems: 'center', marginLeft: 12 },
  priceText: { fontFamily: F.heading, fontSize: 18, marginLeft: 4 },
  trails: { marginHorizontal: 16, marginTop: 22 },
  section: { fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2.5, marginBottom: 10 },
  trailRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trail: { width: '31.5%', borderWidth: 1.5, borderRadius: 10, padding: 8, alignItems: 'center', backgroundColor: 'rgba(14,20,46,0.9)' },
  swatchRow: { flexDirection: 'row', height: 8, width: '100%', borderRadius: 4, overflow: 'hidden' },
  swatch: { flex: 1 },
  trailName: { fontFamily: F.bold, fontSize: 10, letterSpacing: 1, marginVertical: 6 },
  trailState: { fontFamily: F.bold, color: C.dim, fontSize: 10, letterSpacing: 1 },
  trailPrice: { flexDirection: 'row', alignItems: 'center' },
  note: { fontFamily: F.body, color: C.faint, fontSize: 14, marginTop: 6, textAlign: 'center' },
});
