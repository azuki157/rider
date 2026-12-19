// QA-only contact sheet of every vehicle (web: ?sheet=bikes). Not reachable from the app UI.

import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { BikePreview } from './BikePreview';
import { BIKES } from '../data/bikes';
import { F } from './theme';

export function BikeSheet() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: 40 }}>
      {BIKES.map((b) => (
        <View key={b.id} style={styles.tile}>
          <BikePreview bike={b.id} />
          <Text style={[styles.name, { color: b.glow }]}>{b.name.toUpperCase()} · {b.cls}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#070a16' },
  tile: { height: 230, borderBottomWidth: 1, borderColor: '#1a2140' },
  name: { position: 'absolute', left: 12, top: 8, fontFamily: F.display, fontSize: 14, letterSpacing: 2 },
});
