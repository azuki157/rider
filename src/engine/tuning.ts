// Every gameplay-feel number lives here so it can be tuned in one place.

export const TUNING = {
  /** fixed simulation step */
  dt: 1 / 120,

  gravity: 1900,
  /** how strongly slopes accelerate/decelerate the grounded bike (arcade momentum) */
  slopeFactor: 0.72,

  /** speed the bike settles at without input */
  cruiseSpeed: 520,
  /** max speed while holding on the ground */
  maxSpeed: 880,
  /** temporary top speed right after a boost pad */
  boostSpeed: 1280,
  boostDecay: 1.1, // 1/s exponential decay of the boost overspeed
  throttleAccel: 1150,
  cruiseAccel: 520,
  coastDrag: 260,
  overspeedDrag: 1.4, // 1/s when above max speed without boost

  /** keeps the bike glued a bit on convex transitions */
  stickAccel: 380,

  /** distance from contact point to centre of mass */
  comHeight: 19,
  wheelBase: 46,
  wheelRadius: 12.5,

  // air control
  spinMax: 10.4, // rad/s (≈ 0.6 s per flip)
  spinAccel: 46, // rad/s² while holding
  /** a hold carried over from the ground only starts spinning after this delay (s) */
  spinGrace: 0.17,
  spinDamp: 14, // 1/s decay when released
  takeoffSpinCarry: 0.45, // fraction of the track's rotation rate carried into the air
  /** without input the nose gently follows the flight path (1/s) */
  airAlign: 2.6,
  /** after a spin, landing assist only acts within this angle of the flight path (rad) */
  assistRange: 0.75,

  /** landing angle tolerance (rad) – beyond this the rider crashes */
  landTolerance: 0.92,
  /** perfect landing window (rad) */
  perfectWindow: 0.21,
  /** speed kept on a sloppy landing (lerped by angle error) */
  sloppyLandKeep: 0.78,
  perfectBoost: 1.08,

  /** grace to count a flip a little before 360° for live feedback (rad) */
  flipGrace: 0.45,

  gemRadius: 46,
  mineHitPad: 9,

  /** seconds of crash cinematic before the game-over screen */
  /** OVERDRIVE: charge gained per landed flip, per perfect, per loop, per gem, per close call */
  chargeFlip: 0.12,
  chargePerfect: 0.1,
  chargeLoop: 0.2,
  chargeGem: 0.012,
  chargeClose: 0.15,
  overdriveTime: 6,
  /** gems are pulled toward the bike within this radius during overdrive */
  magnetRadius: 190,
  /** distance (beyond the mine radius) that counts as a close call */
  closeCallPad: 95,
  crashDelay: 1.35,
  finishDelay: 1.6,
} as const;

export type Tuning = typeof TUNING;
