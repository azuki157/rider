# VOLTLINE

An original one-touch neon motorbike stunt game for iOS and Android, built with Expo, React Native and React Native Skia.

**Controls:** hold anywhere to accelerate on the ground; keep holding in the air to flip backwards. Release to stop spinning, then land on both wheels. A landing that matches the slope is **PERFECT**: it doubles the points and gives a speed boost.

## Content

- **Endless mode** in 4 worlds (Aurora Fjord, Solar Dunes, Neon Metro, Void Nebula), procedurally generated, with difficulty that ramps up.
- **32 handcrafted levels** (8 per world), 3 stars each. Worlds unlock with stars.
- **8 bikes and 5 light trails** bought with gems. They are cosmetic only: every bike handles the same.
- **Missions and ranks:** 3 active missions; clearing all three ranks you up. There is also a free gift every 4 hours.
- **Settings:** sound effects, music, vibration, graphics quality (High / Lite), replay tutorial hints, reset progress.
- **Original audio:** procedurally synthesised SFX, engine loop and 5 music tracks (`tools/audio`).

## Run

```bash
npm install          # also copies canvaskit.wasm for the web build
npx expo start       # then open on a device (development build) or press w for web
npm test             # physics regression tests (headless)
npx tsx tests/levels.ts   # every level is ridden by the autopilot
npm run typecheck
npm run build:native # bundle check for iOS + Android
```

Native modules used: Skia, Reanimated, expo-audio, expo-haptics. They require a development build (`npx expo run:ios` / `npx expo run:android`, or EAS Build); Expo Go only works if its SDK matches.

Web QA hooks: `?start=endless&world=dunes`, `?start=aurora-3`, `&autopilot=1`.

## Architecture

```
src/engine/   pure TypeScript simulation, no React
  track.ts      one-sided polyline track pieces, spatial blocks, swept collisions
  world.ts      bike physics: rail-following on the ground, ballistic in the air, landing judgement
  builder.ts    TrackBuilder pen API (lines, curves, loops, gaps, gems, mines, boost pads)
  chunks.ts     section library parameterised by difficulty
  sources.ts    endless generator / static levels
  bot.ts        autopilot used for validation and for the menu's attract-mode ride
src/game/     session (fixed 120 Hz steps, camera, particles, events → feedback), GameCanvas loop
src/render/   Skia renderer: parallax worlds, track, bikes, trails, FX, HUD → one SkPicture per frame
src/audio/    expo-audio manager (SFX voices, engine loop, music cross-fades)
src/data/     save store (AsyncStorage), bikes, levels, missions, progression
src/ui/       game-style interface kit and screens
```

The game loop runs on `requestAnimationFrame`. Each frame records an `SkPicture` and hands it to the canvas through a Reanimated shared value, so React never re-renders during play. The menus are React overlays on top of the same canvas, which plays an autopilot ride in the background.
