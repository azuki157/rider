// Title card shown after the native splash: wordmark over the live ride, tap anywhere to enter.

import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { C, F } from '../theme';
import { Logo } from '../Logo';

export function TitleScreen({ onEnter }: { onEnter: () => void }) {
  const blink = useSharedValue(0.4);
  useEffect(() => {
    blink.value = withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.35, { duration: 700 })), -1);
  }, [blink]);
  const a = useAnimatedStyle(() => ({ opacity: blink.value }));
  return (
    <Animated.View entering={FadeIn.duration(500)} exiting={FadeOut.duration(250)} style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onEnter} accessibilityRole="button" accessibilityLabel="Start">
        <LinearGradient pointerEvents="none" colors={['rgba(5,6,15,0.75)', 'rgba(5,6,15,0.1)', 'rgba(5,6,15,0.1)', 'rgba(5,6,15,0.85)']} locations={[0, 0.35, 0.6, 1]} style={StyleSheet.absoluteFill} />
        <View style={styles.center} pointerEvents="none">
          <Animated.View entering={FadeInUp.delay(150).duration(700)}>
            <Logo size={56} />
          </Animated.View>
        </View>
        <View style={styles.bottom} pointerEvents="none">
          <Animated.Text style={[styles.tap, a]}>TAP TO RIDE</Animated.Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', left: 0, right: 0, top: '20%', alignItems: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: '12%', alignItems: 'center' },
  tap: { fontFamily: F.heading, color: C.text, fontSize: 16, letterSpacing: 5, textShadowColor: C.cyan, textShadowRadius: 12 },
});

void Text;
