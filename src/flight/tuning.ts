/** Bump whenever flight feel changes, and say why in CHANGELOG.md. */
export const PHYSICS_VERSION = 9;

/**
 * Every feel constant lives here, grouped; the debug panel builds one folder per group.
 * Units: metres, seconds, degrees. A "response" is how fast a value closes on its target, per
 * second: 5 means about 63% of the gap is gone after 1/5 s. Higher is snappier.
 */
export const tuning = {
  streaming: {
    radius: 768, leadSeconds: 2, maxLead: 640, retention: 256, replanDistance: 16,
    readyDistance: 256, uploadsPerFrame: 2, uploadBytes: 400000, attachMs: 2,
  },
  // Map coordinates in metres. Applied at world creation, independent of the survey origin.
  tower: { x: 0, z: 0 },
  controls: {
    /** Moving the mouse orbits the camera, like the arrow keys. It never steers. */
    mouseLook: true,
    /** Degrees per pixel. */
    mouseSensitivity: 0.12,
    /** The version 8 drift: WASD slides him about in Hover and Shift runs. Kept for later, unused. */
    strafe: false,
  },
  ground: {
    walkSpeed: 1.8,
    /** Built up to while W, A or D is held. Backing up is always a walk. */
    runSpeed: 10.5,
    /** Degrees per second on A and D. */
    turnRate: 130,
    /** m/s²: speeding up, skidding to a stop with no keys, and easing from a run to a walk. */
    accel: 5.5,
    brake: 16,
    ease: 8,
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
    /** Descend or hold Shift within this distance to land on a gentle surface. */
    startHeight: 6,
    maxSlope: 30,
    /** Descent speed = height × this, kept between the two speeds below. */
    descentRate: 2,
    minDescentSpeed: 1.6,
    maxDescentSpeed: 7,
    response: 6,
    /** The fastest fall: scales the camera shake of a hard landing. */
    dropSpeed: 22,
    /** Touching down at least this fast is a hard landing, which holds before moving again. */
    hardSpeed: 8,
    hardHold: 1.2,
    /** A dive from Flight lands if it is no faster than this into and along the surface. */
    maxDiveSpeed: 100,
    maxDiveSlide: 40,
    /** Most speed along the ground that survives a touchdown, and how long it runs out. */
    keepSpeed: 12,
    runOutTime: 1.2,
  },
  impact: {
    /** Speed into the surface, excluding motion parallel to it. */
    threshold: 25,
    restitution: 0.2,
    staggerTime: 0.5,
  },
  speed: {
    /** Not a band you can hold any more: only a point on the way up to Fast. */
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
    /** No direction key held, until the stop takes over, m/s². */
    brake: 85,
    /** Dropping to a lower band, e.g. releasing B, m/s². */
    bandDrop: 35,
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
    /** How fast the suit reaches the turn rate it was asked for. */
    rateResponse: 12,
    /** Nose angle while Space climbs or Shift descends. Level otherwise. */
    climbAngle: 35,
    /** Pitch rate asked for per degree still to go, and its limit in degrees per second. */
    pitchGain: 3,
    pitchRate: 60,
  },
  roll: {
    /** Fastest roll back to upright. */
    rate: 200,
    /** Bank at full turn rate, and how fast it builds. */
    maxBank: 60,
    bankResponse: 5,
    /** Roll rate back to upright per degree of tilt. */
    levelGain: 2,
  },
  manoeuvres: {
    doubleTapWindow: 0.25,
    rollDuration: 0.6,
    /** Seconds with no direction key before the stop begins, so changing keys never brakes. */
    stopHold: 0.15,
    stopDuration: 0.9,
    stopPitch: 35,
    /** Fraction of the stop spent rising into the flare; the rest settles upright. */
    stopFlarePeak: 0.45,
  },
  /** S: wind up, roll right over while turning about, recover. Seconds and degrees. */
  uTurn: {
    tuck: 0.18,
    turn: 0.9,
    recover: 0.3,
    /** After it ends, before S starts another. */
    cooldown: 0.5,
    /** Lean away from the roll first. */
    windUp: 14,
    spin: 360,
    /** Spring that carries the roll: cycles per second, and damping (below 1 overshoots). */
    rollFrequency: 3,
    rollDamping: 0.6,
    /** Share of his speed left halfway round. Lower turns tighter. */
    keepSpeed: 0.45,
  },
  dive: {
    /** Gravity fades in beyond this angle below the horizon. */
    startAngle: 60,
    gravity: 9.81,
    /** Bound excess speed to this many seconds of gravitational acceleration. */
    gainTime: 3,
  },
  landingDust: {
    duration: 0.9,
    startRadius: 0.4,
    radius: 5,
    lift: 0.04,
    opacity: 0.75,
    colour: '#d8cfc0',
  },
  boostEffects: {
    ringDuration: 0.45,
    ringRadius: 5,
    ringWidth: 0.045,
    ringTrail: 4,
    glowRadius: 0.24,
    glowIntensity: 5,
    haloScale: 6,
  },
};

export type Tuning = typeof tuning;
export type BandValues = Tuning['speed'];
