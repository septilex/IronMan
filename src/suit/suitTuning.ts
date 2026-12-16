// Positive reach and thigh lift move towards the nose. Spread is mirrored by the rig.
const neutral = {
  lean: 0, fold: 0, lookUp: 0, drop: 0,
  spread: 0, reach: 0, elbow: 0, palmTurn: 0, wrist: 0, palmTilt: 0,
  thigh: 0, knee: 0, ankle: 0, close: 0, toeOut: 0,
  stride: 0, swing: 0, sideReach: 0, sideBend: 0,
};
export type Pose = typeof neutral;
const pose = (values: Partial<Pose>): Pose => ({ ...neutral, ...values });

const poses = {
  Idle: pose({ spread: 12, reach: -6, elbow: 15, wrist: -8, toeOut: 10 }),
  Walk: pose({ fold: 5, spread: 10, reach: -8, elbow: 22, stride: 17, swing: 19, knee: 10, thigh: 5, toeOut: 6 }),
  Run: pose({ fold: 20, spread: 12, reach: -29, elbow: 78, stride: 38, swing: 43, knee: 47, thigh: 25, drop: 75 }),
  Takeoff: pose({ spread: 18, reach: -11, elbow: 5, wrist: 63, palmTurn: 10, lookUp: 21, close: 2 }),
  Hover: pose({ spread: 27, reach: -18, elbow: 12, wrist: 56, palmTurn: 24, thigh: 9, knee: 22, ankle: 9, close: 4 }),
  Cruise: pose({ lean: 79, lookUp: 75, spread: 35, reach: -7, elbow: 10, wrist: 49, palmTurn: 12,
    thigh: 5, knee: 12, ankle: 6, close: 4 }),
  Fast: pose({ lean: 86, lookUp: 77, spread: 20, reach: -5, elbow: 6, wrist: 65, palmTurn: 9,
    thigh: 2, knee: 5, ankle: 3, close: 5 }),
  Boost: pose({ lean: 90, lookUp: 67, spread: 10, reach: -4, elbow: 3, wrist: 76, palmTurn: 4, close: 5 }),
  Braking: pose({ lean: 4, fold: 8, spread: 16, reach: 65, elbow: 27, palmTurn: -90, palmTilt: -80,
    thigh: 50, knee: 29, ankle: -16, close: 1 }),
  Approach: pose({ fold: 9, spread: 37, reach: 5, elbow: 18, palmTurn: 12, wrist: 52,
    thigh: 42, knee: 49, ankle: 7, toeOut: 6 }),
  SoftLanding: pose({ fold: 18, lookUp: 12, drop: 83, spread: 35, reach: -22, elbow: 15,
    wrist: 41, thigh: 25, knee: 50, ankle: 25, toeOut: 8 }),
  HardLanding: pose({ fold: 90, lookUp: 54, drop: 476, spread: 39, sideReach: 34, reach: 31,
    swing: 52, elbow: 8, thigh: 58, stride: 37, knee: 110, sideBend: -15, ankle: 8 }),
  Impact: pose({ lean: -23, fold: 12, lookUp: -17, spread: 69, sideReach: 24, reach: -16,
    swing: 39, elbow: 38, wrist: -19, thigh: 31, stride: 29, knee: 46, sideBend: 18, close: -6 }),
};
export type PoseName = keyof typeof poses;

/** Dimensions in mm on the 1.90 m sculpt. Angles in degrees, times in seconds. */
export const suitTuning = {
  animation: {
    enabled: true, forcePose: 'Auto' as 'Auto' | PoseName, slowMotion: false, thrustArrows: false,
    blendSeconds: 0.28, slowScale: 0.25, hardLandingSpeed: 4, movingSpeed: 0.1,
    neckShare: 0.46, spineShare: 0.5, thighShare: 0.45,
    arrowLength: 0.52, arrowHead: 0.1, arrowWidth: 0.046, palmColour: '#40edff', bootColour: '#ff9e37',
    poses,
  },
  proportions: {
    heightMetres: 1.9, shoulderSpacing: 428, hipSpacing: 190, ankleSpacing: 284,
    shoulderHeight: 1515, upperArmLength: 313, forearmLength: 262,
    chestWidth: 1, chestDepth: 1, waist: 1, hips: 1, neck: 1,
    helmetWidth: 1, helmetDepth: 1, helmetForward: 26,
    deltoid: 1, upperArm: 1, forearm: 1, glove: 1, thigh: 1, calf: 1, boot: 1,
  },
  pivots: {
    hips: 992, spine: 1080, chest: 1310, neck: 1585, head: 1690, knee: 545, ankle: 105,
  },
  armour: {
    relief: 1, pectoral: 1, blade: 1, spine: 1, rib: 1, knee: 1,
    brow: 1, eyeWidth: 1, eyeHeight: 1, reactorWidth: 94, reactorHeight: 76,
    reactorCentre: 1485, reactorRim: 6,
    fingerLength: 1.12, fingerWidth: 0.9, fingerSpread: 1.6, jointInset: 0.72,
    soleHeight: 12, toeHeight: 39, toeSquareness: 0.52,
  },
  stance: { armSpread: 26, elbowSpread: 3, elbowBend: 16, wristInward: 20, toeOut: 10 },
  metals: {
    red: { colour: '#8E0E12', metalness: 0.85, roughness: 0.35, clearcoat: 0.58 },
    gold: { colour: '#C9A24A', metalness: 0.9, roughness: 0.41, clearcoat: 0.12 },
    grey: { colour: '#6B6F75', metalness: 0.72, roughness: 0.44, clearcoat: 0.08 },
    gap: { colour: '#1E2226', metalness: 0.32, roughness: 0.71, clearcoat: 0 },
  },
  finish: {
    coatRoughness: 0.24, environment: 0.6, seamWidth: 1.2, seamDepth: 0.62, doubleSpacing: 1,
  },
  lights: {
    eye: '#DFF6FF', eyePower: 2.1, core: '#BFEFFF', corePower: 4.6,
    rim: '#5AC8FA', rimPower: 1.75, accent: '#9FE3FF', accentPower: 1.65,
    palm: '#DFF6FF', palmPower: 2.6, sole: '#FFF1D6', solePower: 3,
    slitLength: 29, slitWidth: 12, border: 3, bezelHeight: 3, palmRadius: 15, soleRadius: 25,
  },
  bloom: {
    enabled: true, strength: 0.32, radius: 0.32, threshold: 0.85,
  },
};
