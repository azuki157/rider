// Every gameplay-feel number lives here so it can be tuned in one place.

export const TUNING = {
  /** fixed simulation step */
  dt: 1 / 120,

  gravity: 1760,
  /** air gravity shaping: multiplier at the apex (hang time) and when falling fast (weight) */
  hangMul: 0.8,
  fallMul: 1.12,
  /** vertical speed over which the shaping blends to the rising/falling values */
  hangSpeed: 280,
  /** share of gravity that acts along slopes on the ground: downhills run away (momentum),
   *  climbs bite less so the bike never bogs down */
  slopeDown: 0.95,
  slopeUp: 0.6,

  /** speed the bike settles at on flat ground without input */
  cruiseSpeed: 520,
  /** speed the bike settles at on flat ground while holding (engine vs. drag) */
  maxSpeed: 880,
  /** speed a boost pad gives (minimum) */
  boostSpeed: 1280,
  boostDecay: 1.1, // 1/s decay of the boost "draft" (reduced drag after a pad)
  /** engine push at standstill; it fades linearly to zero at engineTop */
  engineAccel: 1250,
  engineTop: 1350,
  /** idle assist below cruise speed when not holding; it also cancels climbs (cruise control) */
  cruiseAccel: 380,
  /** rolling resistance (u/s²) and aerodynamic drag coefficient (per unit speed²) */
  rollDrag: 60,
  airDrag: 0.000484,
  /** absolute ground speed limit (steep downhill + boost) */
  speedCap: 1300,
  /** never slower than this on the ground (no rolling back on climbs) */
  minGroundSpeed: 150,
  /** vertical speed the suspension can absorb over a crest before the wheels leave the ground */
  hopAbsorb: 210,

  /** distance from contact point to centre of mass */
  comHeight: 19,
  wheelBase: 46,
  wheelRadius: 12.5,

  // air control
  spinMax: 11, // rad/s (≈ 0.57 s per flip at full speed)
  spinAccel: 58, // rad/s² while holding
  /** a hold carried over from the ground only starts spinning after this delay (s) */
  spinGrace: 0.13,
  spinDamp: 14, // 1/s decay when released
  takeoffSpinCarry: 0.45, // fraction of the track's rotation rate carried into the air
  /** without input the nose gently follows the flight path (1/s) */
  airAlign: 2.6,
  /** alignment acts fully within alignFull of the flight path and fades out by alignFade (rad) */
  alignFull: 1.5,
  alignFade: 2.7,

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
