// VOLTLINE app shell. One Skia game canvas is always mounted: in menus it plays an autopilot
// "attract" ride behind the interface, in a run it is the game. Screens are plain React overlays;
// the game loop never goes through React state.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useFonts } from 'expo-font';
import { Orbitron_700Bold, Orbitron_800ExtraBold, Orbitron_900Black } from '@expo-google-fonts/orbitron';
import { Rajdhani_600SemiBold, Rajdhani_700Bold } from '@expo-google-fonts/rajdhani';
import { useTypeface } from '@shopify/react-native-skia';
import Animated, { FadeOut, ZoomIn } from 'react-native-reanimated';

import { GameCanvas } from './src/game/GameCanvas';
import { GameSession, type RunResult } from './src/game/session';
import { RunFeedback } from './src/game/feedback';
import { Renderer } from './src/render/Renderer';
import { THEMES, type WorldId } from './src/render/themes';
import { audio } from './src/audio/AudioManager';
import { store } from './src/data/store';
import { applyRun, ensureMissions, worldUnlocked, type RunReward } from './src/data/progression';
import { levelById, nextLevel } from './src/data/levelCatalog';
import type { LevelDef } from './src/data/levels';
import { bikeById, type BikeId, type TrailId } from './src/data/bikes';
import { C, F } from './src/ui/theme';
import { GemIcon } from './src/ui/kit';
import { TitleScreen } from './src/ui/screens/Title';
import { HomeScreen } from './src/ui/screens/Home';
import { LevelsScreen } from './src/ui/screens/Levels';
import { GarageScreen } from './src/ui/screens/Garage';
import { MissionsScreen } from './src/ui/screens/Missions';
import { SettingsScreen } from './src/ui/screens/Settings';
import { PauseButton, PauseMenu } from './src/ui/screens/InGame';
import { ResultsScreen } from './src/ui/screens/Results';
import { BikeSheet } from './src/ui/BikeSheet';

SplashScreen.preventAutoHideAsync().catch(() => {});

type Screen = 'title' | 'home' | 'levels' | 'garage' | 'missions' | 'settings' | 'game';

interface Ended {
  result: RunResult;
  reward: RunReward;
  level?: LevelDef;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  );
}

const params = Platform.OS === 'web' && typeof window !== 'undefined' && window.location ? new URLSearchParams(window.location.search) : null;

function makeDemo(world: WorldId, bike: BikeId, trail: TrailId): GameSession {
  return new GameSession({ mode: 'demo', world, bike, trail, seed: 1 + Math.floor(Math.random() * 1e6), tutorial: false });
}

function Root() {
  const insets = useSafeAreaInsets();
  const [fontsLoaded] = useFonts({ Orbitron_700Bold, Orbitron_800ExtraBold, Orbitron_900Black, Rajdhani_600SemiBold, Rajdhani_700Bold });
  const typeface = useTypeface(Orbitron_800ExtraBold);
  const [hydrated, setHydrated] = useState(store.isHydrated());
  const [screen, setScreen] = useState<Screen>('title');
  const [paused, setPaused] = useState(false);
  const [ended, setEnded] = useState<Ended | null>(null);
  const [toast, setToast] = useState<{ n: number; key: number } | null>(null);
  const feedback = useMemo(() => new RunFeedback(), []);
  const renderer = useMemo(() => new Renderer(), []);
  const [session, setSession] = useState<GameSession>(() => makeDemo('aurora', 'volt', 'stream'));
  const levelRef = useRef<LevelDef | undefined>(undefined);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // ------------------------------------------------------------------ boot
  useEffect(() => {
    store.hydrate().then(() => {
      const s = store.get();
      ensureMissions();
      audio.setSfxEnabled(s.settings.sfx);
      audio.setMusicEnabled(s.settings.music);
      renderer.setQuality(s.settings.quality);
      setSession(makeDemo(s.world, s.bike, s.trail));
      setHydrated(true);
    });
    void audio.init();
  }, [renderer]);

  const ready = fontsLoaded && hydrated;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  renderer.setTypeface(typeface);
  renderer.insets = { top: insets.top, bottom: insets.bottom, left: insets.left, right: insets.right };
  useEffect(() => {
    renderer.setTheme(THEMES[session.cfg.world]);
    // web QA hook: inspect the live session from automated browser tests
    if (params) (globalThis as { __session?: GameSession }).__session = session;
  }, [session, renderer]);

  // demo restarts by itself when the autopilot wipes out
  useEffect(() => {
    if (session.cfg.mode !== 'demo') return;
    session.onEnd = () => {
      const s = store.get();
      setSession(makeDemo(session.cfg.world, s.bike, s.trail));
    };
  }, [session]);

  // ------------------------------------------------------------------ navigation helpers
  const showDemo = useCallback((world?: WorldId, bike?: BikeId, trail?: TrailId) => {
    const s = store.get();
    setSession(makeDemo(world ?? s.world, bike ?? s.bike, trail ?? s.trail));
  }, []);

  const goHome = useCallback(() => {
    audio.engineStop();
    audio.setMusicDucked(false);
    audio.playMusic('menu');
    setEnded(null);
    setPaused(false);
    setScreen('home');
    showDemo();
  }, [showDemo]);

  const startRun = useCallback(
    (world: WorldId, level?: LevelDef) => {
      const s = store.get();
      levelRef.current = level;
      const run = new GameSession({
        mode: level ? 'level' : 'endless',
        world,
        // web QA can force a vehicle with &bike=<id>
        bike: (params?.get('bike') as BikeId | null) ?? s.bike,
        trail: s.trail,
        seed: 1 + Math.floor(Math.random() * 1e6),
        level,
        tutorial: !s.tutorialDone,
        autopilot: params?.get('autopilot') === '1',
      });
      run.sink = feedback;
      run.onEnd = (r) => {
        const reward = applyRun(r, level);
        audio.engineStop();
        audio.setMusicDucked(true);
        setEnded({ result: r, reward, level });
      };
      setSession(run);
      setEnded(null);
      setPaused(false);
      setScreen('game');
      audio.setMusicDucked(false);
      audio.playMusic(THEMES[world].music);
      audio.setEnginePitch(bikeById(run.cfg.bike).pitch ?? 1);
      audio.engineStart();
    },
    [feedback],
  );

  const pause = useCallback(() => {
    if (screenRef.current !== 'game') return;
    session.setHolding(false);
    setPaused(true);
    audio.engineStop();
    audio.setMusicDucked(true);
  }, [session]);

  const resume = useCallback(() => {
    setPaused(false);
    audio.setMusicDucked(false);
    if (!session.ended && session.world.over === null) audio.engineStart();
  }, [session]);

  const retry = useCallback(() => {
    startRun(session.cfg.world, levelRef.current);
  }, [session, startRun]);

  // ------------------------------------------------------------------ lifecycle: background / resume
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        audio.resumeAll();
      } else {
        if (screenRef.current === 'game' && !session.ended) pause();
        audio.pauseAll();
        store.flush();
      }
    });
    return () => sub.remove();
  }, [session, pause]);

  // Android back button
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const sc = screenRef.current;
      if (sc === 'game') {
        if (ended) goHome();
        else if (paused) resume();
        else pause();
        return true;
      }
      if (sc === 'levels' || sc === 'garage' || sc === 'missions' || sc === 'settings') {
        goHome();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [ended, paused, pause, resume, goHome]);

  // keep the screen on during a run
  useEffect(() => {
    if (screen !== 'game') return;
    activateKeepAwakeAsync('run').catch(() => {});
    return () => {
      try {
        deactivateKeepAwake('run');
      } catch {
        // not available on this platform
      }
    };
  }, [screen]);

  // web test hooks: ?start=endless&world=dunes  or  ?start=aurora-3
  useEffect(() => {
    if (!ready || !params) return;
    const st = params.get('start');
    if (!st) return;
    if (st === 'endless') startRun((params.get('world') as WorldId) || 'aurora');
    else {
      const l = levelById(st);
      if (l) startRun(l.world, l);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  if (!ready) return <View style={styles.root} />;
  if (params?.get('sheet') === 'bikes') return <BikeSheet />;

  const inGame = screen === 'game';
  const level = levelRef.current;
  const next = ended?.level ? nextLevel(ended.level.id) : null;
  const hasNext = !!next && worldUnlocked(store.get(), next.world);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <GameCanvas
        session={session}
        renderer={renderer}
        interactive={inGame && !paused && !ended}
        showHud={inGame && !ended}
        frozen={paused}
        onFrame={fpsProbe}
      />
      <View style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]} pointerEvents="box-none">
        {screen === 'title' && (
          <TitleScreen
            onEnter={() => {
              audio.playMusic('menu');
              setScreen('home');
            }}
          />
        )}
        {screen === 'home' && (
          <HomeScreen
            onRide={(w) => startRun(w)}
            onLevels={() => setScreen('levels')}
            onGarage={() => setScreen('garage')}
            onMissions={() => setScreen('missions')}
            onSettings={() => setScreen('settings')}
            onWorldPreview={(w) => showDemo(w)}
            onGift={(n) => setToast({ n, key: Date.now() })}
          />
        )}
        {screen === 'levels' && <LevelsScreen onBack={goHome} onPlay={(l) => startRun(l.world, l)} onWorldPreview={(w) => showDemo(w)} />}
        {screen === 'garage' && <GarageScreen onBack={goHome} onLook={(b, t) => showDemo(undefined, b, t)} />}
        {screen === 'missions' && <MissionsScreen onBack={goHome} />}
        {screen === 'settings' && <SettingsScreen onBack={goHome} onQuality={(q) => renderer.setQuality(q)} />}
        {inGame && !paused && !ended && <PauseButton onPress={pause} />}
      </View>
      {inGame && paused && !ended && (
        <PauseMenu
          title={level ? `${THEMES[level.world].name.toUpperCase()} · ${level.index}` : `${THEMES[session.cfg.world].name.toUpperCase()} · ENDLESS`}
          sub={level?.name}
          onResume={resume}
          onRestart={retry}
          onQuit={goHome}
        />
      )}
      {inGame && ended && (
        <View style={[StyleSheet.absoluteFill, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <ResultsScreen
            key={ended.result.time + ':' + ended.result.score}
            result={ended.result}
            reward={ended.reward}
            level={ended.level}
            hasNext={hasNext}
            onRetry={retry}
            onNext={() => next && startRun(next.world, next)}
            onHome={goHome}
            onLevels={() => {
              goHome();
              setScreen('levels');
            }}
          />
        </View>
      )}
      {toast && <GiftToast key={toast.key} n={toast.n} onDone={() => setToast(null)} />}
    </View>
  );
}

function GiftToast({ n, onDone }: { n: number; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 1900);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <View style={styles.toastWrap} pointerEvents="none">
      <Animated.View entering={ZoomIn.springify().damping(11)} exiting={FadeOut.duration(200)} style={styles.toast}>
        <GemIcon size={30} />
        <Text style={styles.toastText}>+{n}</Text>
      </Animated.View>
    </View>
  );
}

let frames = 0;
let acc = 0;
function fpsProbe(dt: number) {
  frames++;
  acc += dt;
  if (acc > 1) {
    (globalThis as { __fps?: number }).__fps = Math.round(frames / acc);
    frames = 0;
    acc = 0;
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  toastWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  toast: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 26, paddingVertical: 14, borderRadius: 18,
    backgroundColor: 'rgba(8,10,26,0.92)', borderWidth: 2, borderColor: C.gold,
  },
  toastText: { fontFamily: F.display, color: C.gold, fontSize: 34, marginLeft: 10 },
});
