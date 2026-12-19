// Shared interface building blocks: slanted neon buttons, panels, gem counter, stars, toggles.

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { C, F, TONES, type Tone } from './theme';
import { uiFeedback } from '../game/feedback';

export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const SKEW = '-12deg';
const UNSKEW = '12deg';

// ------------------------------------------------------------------ pressable with spring scale

interface PressProps {
  onPress?: () => void;
  disabled?: boolean;
  sound?: 'tap' | 'back' | 'toggle' | 'none';
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  scaleTo?: number;
  hitSlop?: number;
  accessibilityLabel?: string;
}

const LAYOUT_KEYS = new Set([
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'flex', 'flexGrow', 'flexShrink', 'flexBasis',
  'alignSelf', 'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical',
  'position', 'left', 'right', 'top', 'bottom', 'zIndex',
]);

/** Split a style into the outer (layout in the parent) and inner (look) parts. */
function splitStyle(style: StyleProp<ViewStyle>): [ViewStyle, ViewStyle] {
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = { flexGrow: 1 };
  for (const k of Object.keys(flat)) (LAYOUT_KEYS.has(k) ? outer : inner)[k] = flat[k];
  return [outer as ViewStyle, inner as ViewStyle];
}

export function Press({ onPress, disabled, sound = 'tap', style, children, scaleTo = 0.94, hitSlop = 6, accessibilityLabel }: PressProps) {
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const [outer, inner] = splitStyle(style);
  return (
    <Pressable
      style={outer}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={hitSlop}
      disabled={disabled}
      onPressIn={() => {
        s.value = withSpring(scaleTo, { damping: 18, stiffness: 520 });
      }}
      onPressOut={() => {
        s.value = withSpring(1, { damping: 10, stiffness: 320 });
      }}
      onPress={() => {
        if (sound !== 'none') uiFeedback(sound);
        onPress?.();
      }}
    >
      <Animated.View style={[inner, a, disabled && { opacity: 0.45 }]}>{children}</Animated.View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ slanted neon button

interface ButtonProps {
  label: string;
  sub?: string;
  tone?: Tone;
  size?: 'xl' | 'lg' | 'md' | 'sm';
  icon?: IconName;
  onPress?: () => void;
  disabled?: boolean;
  sound?: 'tap' | 'back' | 'toggle' | 'none';
  style?: StyleProp<ViewStyle>;
  /** idle "breathing" glow to draw the eye (main call to action) */
  pulse?: boolean;
  /** custom content placed after the label (e.g. price) */
  right?: React.ReactNode;
}

const SIZES = {
  xl: { h: 78, fs: 30, pad: 34, icon: 30, sub: 13 },
  lg: { h: 62, fs: 21, pad: 26, icon: 24, sub: 12 },
  md: { h: 50, fs: 16, pad: 20, icon: 20, sub: 11 },
  sm: { h: 40, fs: 13, pad: 14, icon: 17, sub: 10 },
};

export function NeonButton({ label, sub, tone = 'cyan', size = 'md', icon, onPress, disabled, sound, style, pulse, right }: ButtonProps) {
  const [hi, lo, ink] = TONES[tone];
  const z = SIZES[size];
  const glow = useSharedValue(0);
  useEffect(() => {
    if (!pulse) return;
    glow.value = withRepeat(withSequence(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), withTiming(0, { duration: 900, easing: Easing.inOut(Easing.quad) })), -1);
  }, [pulse, glow]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: 0.85 - glow.value * 0.75, transform: [{ scaleX: 1 + glow.value * 0.06 }, { scaleY: 1 + glow.value * 0.22 }] }));
  const ghost = tone === 'ghost';
  return (
    <Press onPress={onPress} disabled={disabled} sound={sound} style={style}>
      <View style={{ height: z.h, justifyContent: 'center' }}>
        {pulse && (
          <Animated.View pointerEvents="none" style={[styles.pulse, glowStyle]}>
            <View style={[styles.pulseRing, { borderColor: hi, shadowColor: hi }]} />
          </Animated.View>
        )}
        <View style={[styles.btnShape, { height: z.h, borderColor: ghost ? 'rgba(160,190,255,0.35)' : hi, shadowColor: hi }]}>
          <LinearGradient
            colors={ghost ? ['rgba(40,52,100,0.85)', 'rgba(12,16,40,0.92)'] : [hi, lo]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.2, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          {/* glossy top highlight */}
          <View style={[styles.gloss, { height: z.h * 0.42 }]} />
          {/* diagonal accent stripes on the right */}
          <View style={[styles.stripe, { right: 10, backgroundColor: ghost ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.22)' }]} />
          <View style={[styles.stripe, { right: 22, backgroundColor: ghost ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.14)' }]} />
        </View>
        <View style={[styles.btnContent, { paddingHorizontal: z.pad }]}>
          {icon && <MaterialCommunityIcons name={icon} size={z.icon} color={ink} style={{ marginRight: 10 }} />}
          <View style={{ alignItems: icon ? 'flex-start' : 'center' }}>
            <Text style={[styles.btnLabel, { fontSize: z.fs, color: ink }]} numberOfLines={1}>
              {label}
            </Text>
            {sub ? <Text style={[styles.btnSub, { fontSize: z.sub, color: ink }]}>{sub}</Text> : null}
          </View>
          {right}
        </View>
      </View>
    </Press>
  );
}

// ------------------------------------------------------------------ round icon button

export function IconButton({ icon, onPress, size = 46, tone = 'ghost', badge, sound, label }: { icon: IconName; onPress?: () => void; size?: number; tone?: Tone; badge?: boolean; sound?: 'tap' | 'back' | 'toggle'; label?: string }) {
  const [hi, lo, ink] = TONES[tone];
  const ghost = tone === 'ghost';
  return (
    <Press onPress={onPress} sound={sound} accessibilityLabel={label}>
      <View style={[styles.iconBtn, { width: size, height: size, borderColor: ghost ? 'rgba(160,190,255,0.3)' : hi }]}>
        <LinearGradient colors={ghost ? ['rgba(40,52,100,0.85)', 'rgba(10,14,34,0.92)'] : [hi, lo]} style={StyleSheet.absoluteFill} />
        <MaterialCommunityIcons name={icon} size={size * 0.5} color={ghost ? C.text : ink} />
      </View>
      {badge && <View style={styles.badge} />}
    </Press>
  );
}

// ------------------------------------------------------------------ panel

export function Panel({ children, style, accent = C.cyan, padded = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; accent?: string; padded?: boolean }) {
  return (
    <View style={[styles.panel, padded && { padding: 16 }, style]}>
      <View style={[styles.panelAccent, { backgroundColor: accent }]} />
      <View style={[styles.panelCorner, { borderColor: accent }]} />
      {children}
    </View>
  );
}

// ------------------------------------------------------------------ gem icon + counter

export function GemIcon({ size = 18, color = C.gold }: { size?: number; color?: string }) {
  const s = size * 0.72;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: s, height: s, transform: [{ rotate: '45deg' }], overflow: 'hidden', borderRadius: 2, borderWidth: 1, borderColor: '#fff5cf' }}>
        <LinearGradient colors={['#fff3b0', color, '#b4600a']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={{ position: 'absolute', left: 0, top: 0, width: s * 0.5, height: s * 0.5, backgroundColor: 'rgba(255,255,255,0.45)' }} />
      </View>
    </View>
  );
}

/** Animated number that counts toward its value. */
export function useCountUp(value: number, ms = 600): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = Date.now();
    const a = from.current;
    if (a === value) return;
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / ms);
      const e = 1 - Math.pow(1 - t, 3);
      const v = Math.round(a + (value - a) * e);
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value, ms]);
  return shown;
}

export function GemCounter({ value, onPress }: { value: number; onPress?: () => void }) {
  const shown = useCountUp(value);
  const bump = useSharedValue(1);
  const prev = useRef(value);
  useEffect(() => {
    if (value !== prev.current) {
      bump.value = withSequence(withTiming(1.18, { duration: 120 }), withSpring(1, { damping: 8 }));
      prev.current = value;
    }
  }, [value, bump]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));
  const body = (
    <Animated.View style={[styles.gemPill, a]}>
      <GemIcon size={20} />
      <Text style={styles.gemText}>{shown.toLocaleString('en-US')}</Text>
    </Animated.View>
  );
  return onPress ? <Press onPress={onPress}>{body}</Press> : body;
}

// ------------------------------------------------------------------ stars

export function Stars({ n, size = 18, max = 3, gap = 2, dimColor = 'rgba(160,180,230,0.22)' }: { n: number; size?: number; max?: number; gap?: number; dimColor?: string }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {Array.from({ length: max }, (_, i) => (
        <MaterialCommunityIcons key={i} name="star-four-points" size={size} color={i < n ? C.gold : dimColor} style={{ marginHorizontal: gap }} />
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ progress bar

export function Bar({ value, color = C.cyan, height = 8, style }: { value: number; color?: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(Math.max(0, Math.min(1, value)), { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [value, w]);
  const a = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: 'rgba(120,150,230,0.16)', overflow: 'hidden' }, style]}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: color, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 6 }, a]} />
    </View>
  );
}

// ------------------------------------------------------------------ toggle

export function Toggle({ value, onChange, labels = ['OFF', 'ON'] }: { value: boolean; onChange: (v: boolean) => void; labels?: [string, string] }) {
  const x = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    x.value = withSpring(value ? 1 : 0, { damping: 16, stiffness: 260 });
  }, [value, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 38 }] }));
  return (
    <Press onPress={() => onChange(!value)} sound="toggle" scaleTo={0.96}>
      <View style={[styles.toggle, { borderColor: value ? C.cyan : 'rgba(150,170,230,0.3)', backgroundColor: value ? 'rgba(63,224,255,0.18)' : 'rgba(30,38,70,0.8)' }]}>
        <Text style={[styles.toggleText, { left: 10, opacity: value ? 1 : 0 }]}>{labels[1]}</Text>
        <Text style={[styles.toggleText, { right: 8, opacity: value ? 0 : 1, color: C.dim }]}>{labels[0]}</Text>
        <Animated.View style={[styles.toggleKnob, { backgroundColor: value ? C.cyan : '#8e9cc8' }, knob]} />
      </View>
    </Press>
  );
}

// ------------------------------------------------------------------ text helpers

export function Title({ children, style, size = 24 }: { children: React.ReactNode; style?: StyleProp<TextStyle>; size?: number }) {
  return <Text style={[{ fontFamily: F.heading, color: C.text, fontSize: size, letterSpacing: 1.5 }, style]}>{children}</Text>;
}

export function Label({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[{ fontFamily: F.bold, color: C.dim, fontSize: 11, letterSpacing: 2 }, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[{ fontFamily: F.body, color: C.text, fontSize: 17 }, style]}>{children}</Text>;
}

/** Screen header: back button + title + optional right content. */
export function Header({ title, onBack, right }: { title: string; onBack: () => void; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <IconButton icon="chevron-left" onPress={onBack} sound="back" label="Back" />
      <View style={styles.headerTitle}>
        <View style={styles.headerTick} />
        <Title size={22}>{title}</Title>
      </View>
      <View style={{ minWidth: 46, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  btnShape: {
    ...StyleSheet.absoluteFill,
    transform: [{ skewX: SKEW }],
    borderWidth: 2,
    borderRadius: 6,
    overflow: 'hidden',
    shadowOpacity: 0.7,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
  },
  pulse: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  pulseRing: {
    position: 'absolute', left: -3, right: -3, top: -3, bottom: -3, borderRadius: 8, borderWidth: 2,
    transform: [{ skewX: SKEW }], shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 },
  },
  gloss: { position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: 'rgba(255,255,255,0.16)' },
  stripe: { position: 'absolute', top: -4, bottom: -4, width: 5 },
  btnContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnLabel: { fontFamily: F.heading, letterSpacing: 1.5 },
  btnSub: { fontFamily: F.bodyBold, letterSpacing: 1, opacity: 0.85, marginTop: -2 },
  iconBtn: {
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    transform: [{ rotate: '0deg' }],
  },
  badge: {
    position: 'absolute', right: -3, top: -3, width: 14, height: 14, borderRadius: 7,
    backgroundColor: C.magenta, borderWidth: 2, borderColor: C.bg,
  },
  panel: {
    backgroundColor: C.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.edge,
    overflow: 'hidden',
  },
  panelAccent: { position: 'absolute', left: 16, top: 0, width: 46, height: 3, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  panelCorner: { position: 'absolute', right: 6, bottom: 6, width: 12, height: 12, borderRightWidth: 2, borderBottomWidth: 2, opacity: 0.6 },
  gemPill: {
    flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 14, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(8,10,26,0.78)', borderWidth: 1, borderColor: 'rgba(255,200,61,0.45)',
  },
  gemText: { fontFamily: F.heading, color: C.text, fontSize: 16, marginLeft: 6, letterSpacing: 1 },
  toggle: { width: 84, height: 38, borderRadius: 19, borderWidth: 1.5, justifyContent: 'center', paddingHorizontal: 4 },
  toggleKnob: { width: 30, height: 30, borderRadius: 15, shadowColor: C.cyan, shadowOpacity: 0.8, shadowRadius: 6 },
  toggleText: { position: 'absolute', fontFamily: F.bold, fontSize: 11, color: C.text, letterSpacing: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  headerTitle: { flexDirection: 'row', alignItems: 'center' },
  headerTick: { width: 6, height: 22, backgroundColor: C.cyan, marginRight: 10, transform: [{ skewX: SKEW }] },
});

export { SKEW, UNSKEW };
