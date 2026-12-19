// Maps gameplay events to sound and haptics. Lives outside React; settings are read from the store
// on every event so toggles apply immediately.

import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { audio, type Sfx } from '../audio/AudioManager';
import { store } from '../data/store';
import type { GameEvent } from '../engine/world';
import type { FeedbackSink, GameSession } from './session';

const nativeHaptics = Platform.OS === 'ios' || Platform.OS === 'android';

function hapticsOn(): boolean {
  return nativeHaptics && store.get().settings.haptics;
}

export const haptic = {
  tap(): void {
    if (hapticsOn()) Haptics.selectionAsync().catch(() => {});
  },
  light(): void {
    if (hapticsOn()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  },
  medium(): void {
    if (hapticsOn()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  },
  heavy(): void {
    if (hapticsOn()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  },
  rigid(): void {
    if (hapticsOn()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(() => {});
  },
  success(): void {
    if (hapticsOn()) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  error(): void {
    if (hapticsOn()) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  },
};

/** UI sound + haptic in one call. */
export function uiFeedback(kind: 'tap' | 'back' | 'toggle' | 'reward' | 'unlock' | 'deny'): void {
  const map: Record<typeof kind, Sfx> = {
    tap: 'uiTap', back: 'uiBack', toggle: 'uiToggle', reward: 'reward', unlock: 'unlock', deny: 'uiBack',
  };
  audio.play(map[kind]);
  if (kind === 'reward' || kind === 'unlock') haptic.success();
  else if (kind === 'deny') haptic.error();
  else haptic.tap();
}

/** Feedback for a live run (not used by the menu demo). */
export class RunFeedback implements FeedbackSink {
  private gemT = 0;
  private gemChain = 0;

  onEvent(e: GameEvent, s: GameSession): void {
    switch (e.type) {
      case 'takeoff':
        audio.play('jump', { volume: 0.5 + 0.5 * Math.min(1, e.speed / 900), rate: 0.95 + Math.random() * 0.1 });
        break;
      case 'flip':
        audio.play('flip', { rate: Math.min(1.6, 1 + 0.12 * (e.count - 1)) });
        haptic.light();
        break;
      case 'land':
        if (e.flips > 0 || e.perfect) {
          audio.play(e.hard ? 'landHard' : 'land', { volume: 0.9 });
          audio.play(e.perfect ? 'perfect' : 'combo', { rate: Math.min(1.5, 1 + 0.08 * Math.max(0, e.flips - 1)) });
          if (e.perfect) haptic.success();
          else haptic.medium();
        } else if (e.hard) {
          audio.play('landHard', { volume: Math.min(1, 0.4 + e.impact / 1400) });
          haptic.medium();
        } else {
          audio.play('land', { volume: Math.min(0.8, 0.25 + e.impact / 1600) });
          haptic.light();
        }
        break;
      case 'gem': {
        const t = s.time;
        this.gemChain = t - this.gemT < 0.5 ? Math.min(this.gemChain + 1, 10) : 0;
        this.gemT = t;
        // ascending pitch while a gem line is collected
        audio.play('gem', { rate: 1 + this.gemChain * 0.06 });
        break;
      }
      case 'boost':
        audio.play('boost');
        haptic.rigid();
        break;
      case 'gate':
        audio.play('scoreTick', { volume: 0.45 });
        break;
      case 'loop':
        audio.play('combo', { rate: 1.12 });
        haptic.medium();
        break;
      case 'crash':
        audio.play('crash');
        audio.engineStop();
        haptic.heavy();
        setTimeout(() => haptic.error(), 90);
        break;
      case 'overdrive':
        audio.play('boost', { rate: 0.85 });
        audio.play('unlock', { volume: 0.8 });
        haptic.heavy();
        break;
      case 'overdriveEnd':
        audio.play('uiBack', { volume: 0.5, rate: 0.8 });
        break;
      case 'closeCall':
        audio.play('combo', { rate: 1.3, volume: 0.7 });
        haptic.rigid();
        break;
      case 'finish':
        audio.play('levelComplete');
        audio.engineStop();
        haptic.success();
        break;
    }
  }

  engine(speed01: number, throttle: boolean, airborne: boolean): void {
    audio.engineUpdate(speed01, throttle, airborne);
  }
}
