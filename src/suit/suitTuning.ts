// Positive reach and thigh lift move towards the nose. Spread is mirrored by the rig.
const neutral = {
  lean: 0, fold: 0, sideLean: 0, lookUp: 0, drop: 0,
  spread: 0, reach: 0, elbow: 0, palmTurn: 0, wrist: 0, palmTilt: 0,
  thigh: 0, knee: 0, ankle: 0, close: 0, toeOut: 0,
  stride: 0, swing: 0, sideReach: 0, sideBend: 0,
};
export type Pose = typeof neutral;
const pose = (values: Partial<Pose>): Pose => ({ ...neutral, ...values });

const poses = {
  Idle: pose({ spread: 12, reach: -6, elbow: 15, wrist: -8, toeOut: 10, thigh: 3, knee: 6, ankle: 3 }),
  Walk: pose({ fold: 5, spread: 10, reach: -8, elbow: 22, stride: 17, swing: 19, knee: 10, thigh: 5, toeOut: 6 }),
  Run: pose({ fold: 20, spread: 12, reach: -10, elbow: 78, stride: 38, swing: 36, knee: 47, thigh: 25, drop: 75 }),
  Takeoff: pose({ spread: 18, reach: -11, elbow: 5, wrist: 63, palmTurn: 10, lookUp: 21, close: 2,
    thigh: 2, knee: 5, ankle: 3 }),
  Hover: pose({ spread: 27, reach: -18, elbow: 12, wrist: 56, palmTurn: 24, thigh: 9, knee: 22, ankle: 9, close: 4 }),
  Cruise: pose({ lean: 79, fold: -21, lookUp: 43, spread: 35, reach: -7, elbow: 10, wrist: 49, palmTurn: 12,
    thigh: 5, knee: 12, ankle: 6, close: 4 }),
  Fast: pose({ lean: 86, fold: -23, lookUp: 44, spread: 20, reach: -5, elbow: 6, wrist: 65, palmTurn: 9,
    thigh: 2, knee: 5, ankle: 3, close: 4.6 }),
  Boost: pose({ lean: 90, fold: -23, lookUp: 42, spread: 10, reach: -4, elbow: 6, wrist: 68, palmTurn: 4,
    close: 4.6, thigh: 2, knee: 5, ankle: 3 }),
  Braking: pose({ lean: 4, fold: 8, spread: 16, reach: 40, elbow: 21, palmTurn: 20, wrist: 56,
    thigh: 50, knee: 29, ankle: -16, close: 1 }),
  Approach: pose({ fold: 9, spread: 37, reach: 5, elbow: 18, palmTurn: 12, wrist: 52,
    thigh: 42, knee: 49, ankle: 7, toeOut: 6 }),
  SoftLanding: pose({ fold: 18, lookUp: 12, drop: 83, spread: 35, reach: -22, elbow: 15,
    wrist: 41, thigh: 31, knee: 50, ankle: 19, toeOut: 8 }),
  HardLanding: pose({ lean: 25, fold: 44, sideLean: 20, lookUp: 42, drop: 476, spread: 39, sideReach: 24,
    reach: 22, swing: 43, elbow: 8, thigh: 82.5, stride: 36.5, knee: 110, sideBend: -15, ankle: 1 }),
  Impact: pose({ lean: -23, fold: 12, lookUp: -17, spread: 69, sideReach: 24, reach: -8,
    swing: 39, elbow: 38, wrist: -19, thigh: 31, stride: 29, knee: 46, sideBend: 18, close: -6 }),
};
export type PoseName = keyof typeof poses;

// Independent copies let the two directions be tuned without losing the
// mirrored defaults. Thrust and balance refer to roles, not anatomical sides.
function sidewaysPose() {
  return {
    lagSeconds: 0.30, damping: 0.71, body: { lagSeconds: 0.36, damping: 0.78 },
    slowRoll: 8, fastRoll: 12, chestRoll: 3.6, hipShiftMm: 48,
    restThreshold: 0.002, limitMargin: 2,
    thrust: {
      shoulderOut: 55, reach: -12, armRoll: -32, elbow: 40, palmTilt: 50,
      hipOut: 25, hipForward: 14, knee: 65, ankleUp: 16, ankleOut: 11, soleTilt: 53,
      palmLength: 0.51, bootLength: 0.68, power: 1.2,
    },
    balance: {
      shoulderOut: 15, reach: 20, armRoll: 49, elbow: 70, palmTilt: 0,
      hipOut: 5, hipForward: 0, knee: 20, ankleUp: 15, ankleOut: 7, soleTilt: 0,
      palmLength: 0.19, bootLength: 0.33, power: 0.75,
    },
    motion: {
      breathHz: 0.25, breathAngle: 0.7,
      correctionMin: 1.15, correctionMax: 2.5, correctionSeconds: 0.8, palmAngle: 2,
    },
    jets: {
      palmWidth: 0.11, bootWidth: 0.16, palmPower: 1.6,
      bootPower: 2.25, correctionPower: 0.12, colour: '#ffcb98',
    },
  };
}

/** Dimensions in mm on the 1.90 m sculpt. Angles in degrees, times in seconds. */
export const suitTuning = {
  poses: {
    movingRight: sidewaysPose(),
    movingLeft: sidewaysPose(),
    movingBackward: {
      slowLean: 10, fastLean: 20, pelvisPitch: 21, gravity: 9.81,
      lagSeconds: 0.27, damping: 0.72, coast: 0.48, restThreshold: 0.002,
      leftReach: 40, rightReach: 30, leftElbow: 65, rightElbow: 55,
      armSpread: 18, armRoll: -7, limitMargin: 2,
      raisedHip: 35, raisedKnee: 70, trailingHip: 15, trailingKnee: 25,
      legSpread: 3, ankleUp: 18,
      motion: {
        swapMin: 4, swapMax: 8, swapSeconds: 1.45,
        breathHz: 0.26, breathAngle: 0.75, bobHz: 0.38, bobMm: 16,
        correctionMin: 1.3, correctionMax: 2.6, correctionSeconds: 0.8, palmAngle: 2.5,
      },
      jets: {
        palmLength: 0.53, bootLength: 0.76, palmWidth: 0.11, bootWidth: 0.16,
        palmPower: 1.65, bootPower: 2.35, correctionPower: 0.12, colour: '#ffcb98',
      },
    },
    staticHover: {
      spineForward: 0, spineLeft: 2, headDown: 10, headRight: 8,
      left: {
        collarDrop: 5, shoulderOut: 20, shoulderForward: 10, elbow: 25,
        wristBack: 61, fingerCurl: 20, fingerSpread: 1.36,
        hipForward: 5, hipOut: 6, knee: 30, toesDown: 28,
      },
      right: {
        collarDrop: 2, shoulderOut: 28, shoulderForward: -10, elbow: 15,
        wristBack: 53, fingerCurl: 15, fingerSpread: 1.28,
        hipForward: -5, hipOut: 6, knee: 18, toesDown: 25,
      },
      balance: {
        strength: 1, hipTilt: 0, ribTilt: 0, kneeLift: 20, kneeFold: 0,
        lowWrist: 0, highWrist: 0,
      },
      motion: {
        enabled: true, stillSpeed: 0.45, movingSpeed: 1.4, blendSeconds: 0.36,
        bobMm: 30, bobHz: 0.3, breathHz: 0.21, breathLean: 0, shoulderLiftMm: 4,
        swapMin: 6, swapMax: 10, swapSeconds: 2.4, legDelay: 0.52,
        lookMin: 6.6, lookMax: 9.4, lookSeconds: 1.8, lookAngle: 13, chinLift: 3,
        correctionMin: 1, correctionMax: 3, correctionSeconds: 0.85,
        correctionAngle: 2.2, fingerFlex: 4, rollMargin: 2,
      },
      jets: {
        palmLength: 0.16, bootLength: 0.36, palmWidth: 0.095, bootWidth: 0.155,
        palmPower: 0.65, bootPower: 2.15, correctionPower: 0.12, colour: '#ffcb98',
        taper: 0.85, softness: 4,
      },
    },
  },
  // Boom distances and look-ahead in metres. The foreground lens compensates
  // for the shorter projected silhouette when looking down the flight line.
  camera: {
    hover:  { distance: 5.5, height: 1.2, fov: 60, suitZoom: 1 },
    cruise: { distance: 6.5, height: 1.8, fov: 66, suitZoom: 1.2 },
    fast:   { distance: 7.5, height: 2.0, fov: 72, suitZoom: 1.52 },
    boost:  { distance: 8.5, height: 2.2, fov: 76, suitZoom: 1.88 },
    lookAhead: 3, springFrequency: 4, clipRadius: 0.5,
    levelResponse: 4, loopPitchRate: 45, bank: 10, loopBank: 28,
    impactShake: 0.24, shakeAmplitude: 0.035, shakeFrequencyX: 11, shakeFrequencyY: 14,
    fovKick: 7, kickDuration: 0.35,
  },
  animation: {
    enabled: true, forcePose: 'Auto' as 'Auto' | 'moving backward' | 'moving right' | 'moving left' | PoseName,
    slowMotion: false, thrustArrows: false,
    blendSeconds: 0.28, slowScale: 0.25, hardLandingSpeed: 4, movingSpeed: 0.1,
    neckShare: 0.46, spineShare: 0.5,
    // Hover hides the capsule's sideways lean up to the first tilt, not at all past the second.
    levelFull: 50, levelNone: 85,
    showJointLimits: false, limitColour: '#ff0022',
    poles: { elbowDown: 0.45, elbowBack: 1, kneeForward: 1, kneeOut: 0.04, influence: 0.65 },
    limits: {
      shoulder: { forward: 170, backward: 50, out: 160, across: 40, twist: 70 },
      elbow: { bend: 145 },
      forearm: { twist: 80 },
      wrist: { bend: 70, side: 25 },
      spine: { forward: 45, backward: 25, side: 25, twist: 35 },
      head: { turn: 70, pitch: 45, tilt: 30 },
      hip: { forward: 120, backward: 30, out: 45, in: 20, twist: 35 },
      knee: { bend: 150 },
      ankle: { up: 20, down: 45, side: 15 },
    },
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
  stance: { armSpread: 27.5, elbowBend: 16, wristInward: 20, toeOut: 10 },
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
