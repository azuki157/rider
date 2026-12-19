// VOLTLINE wordmark: slanted display type with a neon double shadow and a charge line.

import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { C, F } from './theme';

export function Logo({ size = 54, tagline = true }: { size?: number; tagline?: boolean }) {
  const sweep = useSharedValue(0);
  useEffect(() => {
    sweep.value = withRepeat(withSequence(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.cubic) }), withDelay(2200, withTiming(0, { duration: 0 }))), -1);
  }, [sweep]);
  const shine = useAnimatedStyle(() => ({ transform: [{ translateX: -size * 3 + sweep.value * size * 6.5 }, { skewX: '-24deg' }], opacity: Math.sin(sweep.value * Math.PI) * 0.9 }));
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ transform: [{ skewX: '-10deg' }] }}>
        <Text style={[styles.word, { fontSize: size, color: C.magenta, position: 'absolute', left: 3, top: 3, opacity: 0.9 }]}>VOLTLINE</Text>
        <Text style={[styles.word, { fontSize: size, color: C.cyan, textShadowColor: C.cyan, textShadowRadius: 18 }]}>VOLTLINE</Text>
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
          <Animated.View style={[{ position: 'absolute', top: -10, bottom: -10, width: size * 0.7, backgroundColor: 'rgba(255,255,255,0.55)' }, shine]} />
        </View>
      </View>
      <View style={[styles.line, { width: size * 5.2 }]}>
        <LinearGradient colors={['rgba(63,224,255,0)', C.cyan, '#ffffff', C.magenta, 'rgba(255,61,154,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </View>
      {tagline && <Text style={styles.tag}>ONE TOUCH  ·  ZERO GRAVITY</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  word: { fontFamily: F.display, letterSpacing: 2, includeFontPadding: false },
  line: { height: 3, marginTop: 6, borderRadius: 2, overflow: 'hidden' },
  tag: { fontFamily: F.bold, color: C.text, opacity: 0.75, fontSize: 11, letterSpacing: 4, marginTop: 10 },
});
