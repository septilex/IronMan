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
  HardLanding: pose({ lean: 22, fold: 34, sideLean: 21, lookUp: 44, drop: 560, spread: 48, sideReach: 26,
    reach: 2, swing: 48, elbow: 10, thigh: 82.5, stride: 36.5, knee: 110, sideBend: -15, ankle: 1 }),
  Impact: pose({ lean: -23, fold: 12, lookUp: -17, spread: 69, sideReach: 24, reach: -8,
    swing: 39, elbow: 38, wrist: -19, thigh: 31, stride: 29, knee: 46, sideBend: 18, close: -6 }),
  Crouch: pose({ fold: 38, lookUp: 30, drop: 234, spread: 26, reach: 12, elbow: 48,
    wrist: 12, thigh: 58, knee: 77, ankle: 19, toeOut: 8 }),
  // Balled up for the roll. In flight a spring carries him into and out of it.
  'u-turn': pose({ lean: 84, fold: 27, lookUp: 4, spread: 17, reach: 42, elbow: 98, palmTurn: 30, wrist: 14,
    thigh: 78, knee: 104, ankle: -14, close: 2, sideLean: 9 }),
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
    gait: {
      // `stride` is metres per two steps, `duty` the share of it a foot is planted.
      // `lead` sets the planted ball's midpoint ahead of the hips. Lengths in mm.
      // `swing` is the ankle's path through the air: share of the swing, forward, height, toes down.
      walk: {
        stride: 1.6, duty: 0.56, lead: 60, carry: 0.3, strikePitch: -16, toeOffPitch: 32,
        swing: [[0.34,-150,205,38],[0.68,250,190,2]],
        track: 330, toeOut: 12, drop: 46, bounce: 22, sway: 42, lean: 5, hunch: 13, jolt: 3,
        pelvisTurn: 3, chestTurn: 9, chestRoll: 5.5, shrug: 8, roundShoulders: 26,
        armCentre: -2, armSwing: 20, armSpread: 24, armRoll: 0, armLead: 0, elbow: 34, elbowSwing: 8,
      },
      run: {
        stride: 5.2, duty: 0.16, lead: 30, carry: 0.22, strikePitch: -4, toeOffPitch: 50,
        swing: [[0.3,-330,540,92],[0.64,270,500,18]],
        track: 230, toeOut: 7, drop: 62, bounce: -32, sway: 16, lean: 18, hunch: 12, jolt: 5,
        pelvisTurn: 8, chestTurn: 17, chestRoll: 5, shrug: 14, roundShoulders: 24,
        armCentre: 4, armSwing: 50, armSpread: 21, armRoll: 0, armLead: 0.1, elbow: 96, elbowSwing: 16,
      },
      shortStride: 0.55, flatFrom: 0.18, heelRise: 0.48, joltShare: 0.2,
      ball: 125, heel: 75, minLeg: 330, maxLeg: 0.995,
      restSpeed: 0.1, maxTurn: 100, turnGap: 8, turnResponse: 11, turnRate: 560, maxTwist: 33,
      pelvisLean: 0.3, headSteady: 0.9,
      absorbPerSpeed: 26, absorbMax: 170, absorbSeconds: 0.13, absorbFold: 0.07,
      skid: {
        threshold: 11, minSpeed: 1.2, response: 12, release: 9,
        lean: 17, drop: 190, front: 450, back: 210, track: 380, armReach: 6, armUneven: 20, armSpread: 50,
        elbow: 46, fist: 18, closed: 0.1,
      },
    },
    hardLanding: {
      // Lengths in mm. Steps are fractions of the time spent standing up.
      hips: 430, sink: 28, sinkSeconds: 0.06, standDrop: 12, frontAcross: 225, backAcross: 140,
      frontReach: 290, kneeOut: 26, backReach: 190, backHeight: 135, backPitch: 80, backKneeOut: 10,
      // The planted fist: across from the middle, ahead of the hips, wrist above the floor.
      fistAcross: 215, fistReach: 340, fistHeight: 117, shoulderReach: 70,
      flungElbow: 12, bow: 34, lookFrom: 0.32, lookTo: 0.72,
      backStep: 0.35, frontStep: 0.72, stepLift: 45, settle: 0.12,
    },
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
      // `left` is the side with the raised knee. The two sides trade roles every few seconds.
      spineForward: 2, spineLeft: 5, headDown: 12, headRight: 13,
      left: {
        collarDrop: 3, shoulderOut: 30, shoulderForward: -6, elbow: 46,
        wristBack: 54, fingerCurl: 8, fingerSpread: 1.15,
        hipForward: 5, hipOut: 9, knee: 30, toesDown: 24,
      },
      right: {
        collarDrop: 2, shoulderOut: 30, shoulderForward: -12, elbow: 40,
        wristBack: 66, fingerCurl: 8, fingerSpread: 1.15,
        hipForward: -3, hipOut: 5, knee: 9, toesDown: 36,
      },
      balance: {
        strength: 1, hipTilt: 0, ribTilt: 0, kneeLift: 44, kneeFold: 26,
        lowWrist: 0, highWrist: 0,
      },
      // The second rest: standing tall with loose fists, held up by the boots alone.
      // `left` is the side with its foot tucked back. The two sides trade roles here too.
      tall: {
        spineForward: -3, spineLeft: -5, headDown: 9, headRight: -8,
        left: {
          shoulderOut: 17, shoulderForward: 2, armRoll: 0, elbow: 16, palmTurn: -45, wristBack: 8, clench: 0.45,
          hipForward: 5, hipOut: 4, knee: 32, toesDown: 22,
        },
        right: {
          shoulderOut: 23, shoulderForward: -5, armRoll: 25, elbow: 28, palmTurn: 20, wristBack: 4, clench: 0.7,
          hipForward: 3, hipOut: 4, knee: 9, toesDown: 24,
        },
        jets: { bootLength: 0.75, bootWidth: 0.13, bootPower: 5.5, colour: '#ffaaf4' },
      },
      // Now and then: one shin folded back, that side's palm open to the front, the other
      // hand a fist out from the hip. `left` is the folded, open-handed side.
      poised: {
        spineForward: 3, spineLeft: 8, headDown: 25, headRight: 27,
        left: {
          shoulderOut: 23, shoulderForward: -2, armRoll: -15, elbow: 38, palmTurn: -70, wristBack: 18, clench: 0,
          hipForward: 37, hipOut: 5, knee: 102, toesDown: 28,
        },
        right: {
          shoulderOut: 42, shoulderForward: 2, armRoll: 45, elbow: 60, palmTurn: 10, wristBack: 0, clench: 1,
          hipForward: 8, hipOut: 3, knee: 20, toesDown: 36,
        },
        // `alongSole` turns the flames from straight down (0) to straight out of the boot (1).
        jets: { palmLength: 0.1, palmPower: 4, bootLength: 0.62, bootPower: 5.5, colour: '#ffd27a', alongSole: 0.5 },
      },
      motion: {
        enabled: true, stillSpeed: 0.45, movingSpeed: 1.4, blendSeconds: 0.36,
        bobMm: 30, bobHz: 0.3, breathHz: 0.21, breathLean: 0, shoulderLiftMm: 4,
        restSeconds: 7, swapSeconds: 2.4, legDelay: 0.52,
        lookMin: 6.6, lookMax: 9.4, lookSeconds: 1.8, lookAngle: 13, chinLift: 3,
        correctionMin: 1, correctionMax: 3, correctionSeconds: 0.85,
        correctionAngle: 2.2, fingerFlex: 4, rollMargin: 2,
      },
      jets: {
        palmLength: 0.34, bootLength: 0.5, palmWidth: 0.12, bootWidth: 0.16,
        palmPower: 4.5, bootPower: 5.5, correctionPower: 0.12, colour: '#ffdcb8',
        edgeGreen: 0.4, edgeBlue: 0.13,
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
    impactShake: 0.24, landingShake: 0.13, landingShakeTime: 0.45, stepDip: 0.035, shakeAmplitude: 0.035, shakeFrequencyX: 11, shakeFrequencyY: 14,
    fovKick: 7, kickDuration: 0.35,
    // Degrees the view swings out in a turn, and a softer spring while he whips round in a U-turn.
    turnSwing: 25, uTurnFrequency: 2.4,
    // Arrow keys: degrees per second, how far over and under him, and the way back after letting go.
    // `level` is how far round the view stops tilting with him and centres on him instead.
    orbit: { turnSpeed: 120, tiltSpeed: 70, highest: 60, lowest: 20, returnDelay: 0.4, returnSeconds: 0.8, level: 35 },
  },
  animation: {
    enabled: true, forcePose: 'Auto' as 'Auto' | 'moving backward' | 'moving right' | 'moving left' | PoseName,
    slowMotion: false, thrustArrows: false,
    blendSeconds: 0.28, slowScale: 0.25, movingSpeed: 0.1,
    // The tuck of a U-turn, how far through the turn he opens out, and how far his head leads it.
    tuck: { lagSeconds: 0.17, damping: 0.62, open: 0.68, lookInto: 28 },
    // Sit back over the feet in a crouch, mm.
    crouchBack: 215,
    // Hit the ground fast, hold, then take longer to stand.
    contactBlend: 0.125, softHold: 0.17, hardHold: 0.85, riseBlend: 0.7, landingFlare: 1.6,
    neckShare: 0.46, spineShare: 0.5, shoulderShare: 0.95,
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
    heightMetres: 1.9, shoulderSpacing: 462, hipSpacing: 190, ankleSpacing: 284,
    shoulderHeight: 1515, upperArmLength: 313, forearmLength: 262,
    chestWidth: 1, chestDepth: 1, waist: 1, hips: 1, neck: 1.17,
    helmetWidth: 1.12, helmetDepth: 1.09, helmetHeight: 1.09, helmetForward: 26,
    deltoid: 1.08, upperArm: 1.06, forearm: 1.07, glove: 1.04, thigh: 1.03, calf: 1.1, boot: 1.12,
  },
  pivots: {
    hips: 992, spine: 1080, chest: 1310, neck: 1585, head: 1690, knee: 545, ankle: 105,
  },
  armour: {
    relief: 1.2,
    // Forms over the one torso shape, mm: breastplate, shoulder blades, spine groove, buttocks.
    breast: 6, blade: 9, spine: 7, glutes: 3, tuck: 9,
    // Where the thigh meets the hips, mm: depth of the cut, and how far the leg slips inside above it,
    // and how far it draws in under the seat between the legs.
    hipJoin: { seam: 2.5, slip: 15, hollow: 5 },
    brow: 1, eyeWidth: 1, eyeHeight: 1, reactorWidth: 94, reactorHeight: 76,
    reactorCentre: 1473, reactorRim: 3,
    fingerLength: 1.18, fingerWidth: 1, fingerSpread: 1.45, jointInset: 0.9,
    // Joints as a share of the finger, bends in degrees, thumb lengths in mm.
    fist: { joints: [0.08,0.435,0.755], bends: [82,98,50], softness: 0.07,
      thumb: { base: -24, length: 102, move: [-18,38,84] } },
    soleHeight: 5, toeHeight: 58, toeSquareness: 0.52,
  },
  stance: { armSpread: 27.5, elbowBend: 16, wristInward: 20, toeOut: 10 },
  metals: {
    red: { colour: '#5C0115', metalness: 0.95, roughness: 0.3, clearcoat: 0.5 },
    gold: { colour: '#9C9160', metalness: 0.9, roughness: 0.41, clearcoat: 0.12 },
    grey: { colour: '#B4B8C0', metalness: 0.9, roughness: 0.3, clearcoat: 0.2 },
    gap: { colour: '#1E2226', metalness: 0.32, roughness: 0.71, clearcoat: 0 },
  },
  finish: {
    coatRoughness: 0.24, environment: 0.6, seamWidth: 1, seamDepth: 1, doubleSpacing: 1,
    // How dark the valleys between plates get, per mm of depth, and how worn the edges are.
    shadow: 0.32, shadowFine: 0.5, wear: 0.1,
  },
  lights: {
    eye: '#B5FFFA', eyePower: 2.1, core: '#B5FFFA', corePower: 4.6,
    rim: '#3FE0DC', rimPower: 1.75, accent: '#4FEBE2', accentPower: 1.9,
    palm: '#DFF6FF', palmPower: 2.6, sole: '#FFF1D6', solePower: 3,
    slitLength: 37, slitWidth: 15, border: 3, bezelHeight: 3, palmRadius: 15, soleRadius: 25,
  },
  bloom: {
    enabled: true, strength: 0.32, radius: 0.32, threshold: 0.85,
  },
};
