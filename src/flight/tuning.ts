/** Bump whenever flight feel changes, and say why in CHANGELOG.md. */
export const PHYSICS_VERSION = 6;

/**
 * Every feel constant lives here, grouped; the debug panel builds one folder per group.
 * Units: metres, seconds, degrees. A "response" is how fast a value closes on its target, per
 * second: 5 means about 63% of the gap is gone after 1/5 s. Higher is snappier.
 */
export const tuning = {
  controls: {
    /** Degrees per pixel. */
    mouseSensitivity: 0.12,
    /** Up arrow pushes the nose down instead of up. */
    invertPitch: false,
    /** Arrow-key look speed on the ground and in hover. */
    lookRate: 100,
    /** How far up or down you can look on the ground and in hover. */
    maxLookPitch: 60,
  },
  ground: {
    walkSpeed: 4,
  },
  collision: {
    /** Separation in metres for sweeps and the walking controller. */
    skin: 0.01,
  },
  hover: {
    maxSpeed: 8,
    climbSpeed: 7,
    velocityResponse: 2.5,
    /** Lean at full speed. */
    maxLean: 22,
    /** Extra lean while speeding up, and flare while stopping. */
    accelLean: 0.6,
    /** Upright spring: oscillations per second, and damping (below 1 overshoots). */
    springFrequency: 1.1,
    springDamping: 0.55,
    /** Idle bob: peak vertical speed, and cycles per second. */
    bobSpeed: 0.3,
    bobFrequency: 0.35,
  },
  takeoff: {
    climbSpeed: 9,
    response: 8,
    duration: 0.7,
  },
  landing: {
    /** Descend or hold C within this distance to land on a gentle surface. */
    startHeight: 6,
    maxSlope: 30,
    /** Descent speed = height × this, kept between the two speeds below. */
    descentRate: 1.2,
    minDescentSpeed: 1,
    maxDescentSpeed: 5,
  },
  impact: {
    /** Speed into the surface, excluding motion parallel to it. */
    threshold: 25,
    restitution: 0.2,
    staggerTime: 0.5,
    shakeAmplitude: 0.24,
  },
  speed: {
    cruise: 70,
    fast: 160,
    boost: 320,
  },
  /** m/s² while speeding up towards each band. */
  accel: {
    cruise: 43.75,
    fast: 80,
    boost: 320 / (180 / 65),
  },
  slowing: {
    /** S held, m/s². */
    brake: 85,
    /** Dropping to a lower band, e.g. releasing B, m/s². */
    bandDrop: 35,
    /** No throttle: a response, see above. */
    coastDrag: 0.25,
  },
  /** How hard velocity is pulled towards the nose, per band. Lower drifts more. */
  grip: {
    cruise: 4,
    fast: 3,
    boost: 2,
  },
  /** Maximum pitch/turn rate, degrees per second, per band. */
  turnRate: {
    cruise: 110,
    fast: 80,
    boost: 55,
  },
  steering: {
    /** Turn rate asked for per degree between nose and reticle. */
    aimGain: 4.5,
    /** How far the reticle can lead the nose. Keep below half the camera FOV. */
    maxAimAngle: 24,
    /** How fast the suit reaches the turn rate it was asked for. */
    rateResponse: 12,
    /** Space / C: how fast the reticle climbs or dives, and the angle it stops at. */
    assistRate: 70,
    assistMaxAngle: 60,
  },
  roll: {
    rate: 200,
    /** Bank at full turn rate, and how fast it builds. */
    maxBank: 60,
    bankResponse: 5,
    /** Roll rate back to upright per degree of tilt, when not rolling or pitching. */
    levelGain: 2,
  },
  manoeuvres: {
    doubleTapWindow: 0.25,
    rollDuration: 0.6,
    reversalDuration: 0.4,
    /** Brief taps still use normal braking. Holding commits to the flare. */
    stopHold: 0.15,
    stopDuration: 0.9,
    stopPitch: 35,
    /** Fraction of the stop spent rising into the flare; the rest settles upright. */
    stopFlarePeak: 0.45,
  },
  dive: {
    /** Gravity fades in beyond this angle below the horizon. */
    startAngle: 60,
    gravity: 9.81,
    /** Bound excess speed to this many seconds of gravitational acceleration. */
    gainTime: 3,
  },
  boostEffects: {
    fovKick: 7,
    kickDuration: 0.35,
    ringDuration: 0.45,
    ringRadius: 5,
    ringWidth: 0.045,
    ringTrail: 4,
    glowRadius: 0.24,
    glowIntensity: 5,
    haloScale: 6,
  },
  camera: {
    distance: 8,
    boostDistance: 13,
    height: 1.8,
    fov: 60,
    boostFov: 80,
    /** Natural frequency (Hz) of the critically damped camera boom. */
    springFrequency: 4,
    /** Horizon recovery, fading out at this pitch rate (degrees/s) during loops. */
    levelResponse: 4,
    loopPitchRate: 45,
    /** Maximum camera bank in degrees, even if the suit rolls completely over. */
    bank: 10,
    loopBank: 28,
    /** Lateral and vertical shake at full boost, in metres and Hz. */
    shakeAmplitude: 0.035,
    shakeFrequencyX: 11,
    shakeFrequencyY: 14,
    clipRadius: 0.5,
  },
};

export type Tuning = typeof tuning;
export type BandValues = Tuning['speed'];
