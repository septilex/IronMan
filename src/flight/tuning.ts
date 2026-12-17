/** Bump whenever flight feel changes, and say why in CHANGELOG.md. */
export const PHYSICS_VERSION = 9;

// Rebuild the map after changing plots. Replaces only the selected NYC footprint.
export const towerPlot = {
  objectId: 241784,
  inventoryHash: 'db1b1369a876def36143ffff62b36da26f478634a7d5f637efa16a7c3bf124e0',
};

// Island-wide life bake (tools/map/build-life.mjs). Metres unless noted.
export const lifeBake = {
  defaultWidth: 10, minTree: 5, maxTree: 17, treePerInch: 0.42,
  greenUses: ['Flagship Park', 'Community Park', 'Neighborhood Park', 'Nature Area', 'Garden', 'Parkway',
    'Historic House Park', 'Mall', 'Recreation Field/Courts', 'Undeveloped'],
  woodedUses: ['Flagship Park', 'Community Park', 'Neighborhood Park', 'Nature Area', 'Parkway', 'Historic House Park', 'Undeveloped'],
  parkSpacing: 11, clearing: 0.85, parkTree: [8, 16],
};

// Offline distances in metres. These take effect on npm run build:midtown.
export const midtownBake = {
  halfTiles:4, parkInset:0.02, maxWidth:50, setback:1.1, zebra:3.6, gap:0.57, bar:0.52,
  paint:0.14, dash:3, period:9, parking:2.35, minLane:2.65, minCrossing:5,
  curbClearance:0.55, coverRadius:0.38, coverPitch:44, curbWidth:0.24,
};

/**
 * Every feel constant lives here, grouped; the debug panel builds one folder per group.
 * Units: metres, seconds, degrees. A "response" is how fast a value closes on its target, per
 * second: 5 means about 63% of the gap is gone after 1/5 s. Higher is snappier.
 */
export const tuning = {
  midtown: {
    roads:{enabled:true,quality:3}, sidewalks:{enabled:true,quality:3},
    plazas:{enabled:true,quality:3}, parks:{enabled:true,quality:3},
    crosswalks:{enabled:true,quality:3}, lanes:{enabled:true,quality:3}, covers:{enabled:true,quality:3},
    water:{enabled:true,quality:3,speed:0.26,ripple:0.32},
    reflection:{enabled:true,quality:3}, foam:{enabled:true,quality:3,width:3.6},
    tower:{enabled:true,quality:3}, accents:{enabled:true,quality:3,power:2.1},
    pad:{enabled:true,quality:3}, lights:{enabled:true,quality:3,power:3.6},
    haze:{enabled:true,quality:3,near:140,far:2650},
  },
  // Whole-island look. Each feature has a switch and a 1-3 quality in the panel.
  city: {
    /** Procedural windows, bays and cornices. detailFade: floors per pixel where windows blend out. */
    facades: { enabled: true, quality: 3, detailFade: 0.42, brightness: 1 },
    /** Water tanks, AC units, vents, lift housings, antennas and roof gardens on near tiles. */
    props: { enabled: true, quality: 3, radius: 560 },
    /** Roof parapets on near tiles, metres above the collision roof. */
    parapets: { enabled: true, quality: 3, height: 1.1 },
    /** Handmade tops; the city boxes underneath stay as collision. */
    landmarks: { enabled: true, quality: 3 },
  },
  // Sky and light. preset: golden, morning, noon, dusk or night.
  sky: {
    preset: 'golden',
    sky: { enabled: true, quality: 3 },
    /** Sun or moon light with cascaded shadows near the player. distance: last cascade (m). */
    shadows: { enabled: true, quality: 3, distance: 650, bias: -0.0004 },
    /** Up to three cloud layers; cover 0 clear to 1 overcast; wind in m/s. */
    clouds: { enabled: true, quality: 3, cover: 0.48, wind: 9, opacity: 0.85 },
    /** Distance haze tinted by the sky; glow brightens it toward the sun (cheap light shafts). */
    haze: { enabled: true, quality: 3, density: 1, glow: 0.65 },
    /** Image-based sky light: glass and metal reflect the sky. */
    reflections: { enabled: true, quality: 3 },
    /** Filmic tone mapping. */
    tone: { enabled: true, exposure: 1 },
    /** Night details: street lights near the player, red aviation blinkers on tall roofs. */
    streetLights: { enabled: true, quality: 3, radius: 700, spacing: 32 },
    aviation: { enabled: true, quality: 3, minHeight: 150 },
  },
  // Graphics tier: auto, low, medium, high or ultra. Auto starts from the backend and steps down if slow.
  graphics: { tier: 'auto', autoTargetFps: 55, autoSeconds: 4 },
  // Trees and city life. Nothing here is solid. season: spring, summer, autumn or winter.
  life: {
    season: 'summer',
    /** Green park ground and canopy tint from the park polygons, island-wide. */
    parks: { enabled: true, quality: 3 },
    /** Asphalt ribbons on every street centreline outside the detailed Midtown slice. */
    roads: { enabled: true, quality: 3 },
    /** Street and park trees near the player. radius in m, sway in m at the crown top. */
    trees: { enabled: true, quality: 3, radius: 520, sway: 0.35, capacity: 9000 },
    /** Moving cars on real lanes and parked cars at the kerb. speed in m/s. */
    cars: { enabled: true, quality: 3, radius: 480, count: 420, speed: 11, parkedSpacing: 7.5, parkedChance: 0.55 },
    /** Flocks circling above the roofs near the player. */
    birds: { enabled: true, quality: 3, flocks: 6, perFlock: 14 },
    /** Boats and ferries on the Hudson and East River, with wakes. */
    boats: { enabled: true, quality: 3, count: 18, speed: 7 },
    /** Steam from street vents near the player, and roof flags waving in the wind. */
    steam: { enabled: true, quality: 3, chance: 0.06 },
    flags: { enabled: true, quality: 3, minHeight: 45, chance: 0.06 },
  },
  streaming: {
    radius: 768, leadSeconds: 2, maxLead: 640, retention: 256, replanDistance: 16,
    readyDistance: 256, uploadsPerFrame: 1, uploadBytes: 400000, attachMs: 2,
  },
  // Map coordinates and roof height in metres. Applied at world creation, independent of the
  // survey origin. The tallest building within 500 m is 425.5 m (BIN 1088817), so keep the
  // roof well above it: test/island.test.ts fails below 10% clear.
  tower: { x: 136, z: 542, height: 500 },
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

export const surfaces = {
  gridAngle:29, texels:512, repeat:12, grassRepeat:72, joints:2, heightStep:0.009,
  plain:0x87858a, park:0x70814c, concrete:0x949495, plaza:0xa5a19b, road:0x48484a,
  walk:0xaaa8a1, curb:0x77736e, median:0x929295, pond:0x436264, crossing:0xe9e5d9,
  white:0xe2dfcf, yellow:0xe7ab3b, covers:0x332e2a,
  river:0x325f70, sky:0xb5cadd, dusk:0xf2dfc5,
  glass:0x234352, bronze:0xb18056, silver:0xb4c2c8, trim:0x152631,
  teal:0x51e4fa, amber:0xffb955, padRadius:15, beaconCount:32, floors:72,
  crown:[6,13,32,23], bladeOffset:18.1, setbacks:[0.95,2.8,4.9,7.1], flare:24,
  glassSize:1024, glassHeight:300, deckSize:2048, deckThickness:1, lobby:5, lampPitch:4,
  waveSmall:[56,16], waveLarge:[76,152], waterLevel:-0.45, foamLift:0.045,
  waveTexels:128, swell:[0.61,1.33,2.4], skyPower:0.64, swellFade:135,
  waterTint:0x316861, foamTint:0xd8efdf, pitch:0.08, glint:240,
};

/**
 * Facade classes, baked per building from footprint year and PLUTO building class.
 * Colours are sRGB. bay: window bay width (m); win: window width and height as a share of
 * bay and floor; gloss: 0 matte masonry to 1 mirror glass; cornice: top band (m); floor:
 * default floor height (m) when PLUTO has no floor count; escapes: fire escapes on some bays.
 */
export const facadeLook = {
  classes: [
    { name: 'brick walk-up', wall: [0x8b4a37, 0xa0583f], trim: 0x3b302b, bay: 2.7, win: [0.48, 0.56], gloss: 0.1, cornice: 1.3, floor: 3.1, escapes: 1 },
    { name: 'brownstone', wall: [0x684838, 0x7d5a45], trim: 0x4a362c, bay: 2.9, win: [0.42, 0.58], gloss: 0.1, cornice: 1.0, floor: 3.4, escapes: 0 },
    { name: 'stone', wall: [0xbcae93, 0xa59a86], trim: 0xd8ccb2, bay: 3.2, win: [0.44, 0.56], gloss: 0.15, cornice: 2.4, floor: 4.0, escapes: 0 },
    { name: 'prewar brick', wall: [0xa67f62, 0xb99474], trim: 0xcdbfa2, bay: 3.0, win: [0.48, 0.56], gloss: 0.12, cornice: 1.6, floor: 3.3, escapes: 0 },
    { name: 'postwar', wall: [0xc9c2b2, 0xb5aa98], trim: 0x8f8f8a, bay: 3.4, win: [0.58, 0.5], gloss: 0.2, cornice: 0.5, floor: 2.9, escapes: 0 },
    { name: 'midcentury', wall: [0x575e66, 0x7a7d80], trim: 0x2b3036, bay: 1.6, win: [0.96, 0.56], gloss: 0.6, cornice: 0.4, floor: 3.8, escapes: 0 },
    { name: 'glass', wall: [0x2c4858, 0x46606c], trim: 0x1d2a33, bay: 1.5, win: [0.94, 0.86], gloss: 0.9, cornice: 0.3, floor: 4.0, escapes: 0 },
    { name: 'concrete', wall: [0x9b978f, 0xaaa59b], trim: 0x77746c, bay: 3.6, win: [0.6, 0.45], gloss: 0.15, cornice: 0.6, floor: 3.5, escapes: 0 },
    { name: 'industrial', wall: [0xb5a993, 0x8f6d55], trim: 0x56534e, bay: 4.2, win: [0.68, 0.66], gloss: 0.2, cornice: 1.1, floor: 4.6, escapes: 1 },
    { name: 'civic', wall: [0x9d9384, 0xb5aa93], trim: 0xcbc1a9, bay: 5.0, win: [0.34, 0.72], gloss: 0.15, cornice: 2.0, floor: 5.5, escapes: 0 },
  ],
  roofs: [0x39393b, 0x86837d, 0xb4b6b8, 0x5b4c42],
  /** Ground floor shop band height (m) and the share of windows lit at night. */
  storefront: 4.6, lit: 0.34,
  /** Unknown construction years fall back by height: low (m) older, tall newer. */
  unknownYear: { low: 1925, tall: 1995, tallFrom: 120 },
  /** Floor heights from PLUTO are clamped to this range (m). */
  floorRange: [2.7, 6.5],
} as const;

/**
 * Time-of-day presets. Angles in degrees: sun elevation above the horizon and azimuth
 * clockwise from map north. Colours sRGB. night: 0 day to 1 full night (lit windows).
 */
export const skyPresets = {
  golden: { elevation: 7, azimuth: 252, sun: 0xffb06a, sunPower: 3.4, sky: 0x9fc3e6, ground: 0x6c5a4b, ambient: 0.85,
    haze: 0xc9b6aa, hazeNear: 220, hazeFar: 5200, turbidity: 7, rayleigh: 2.4, mie: 0.006, exposure: 0.62, night: 0.12,
    cloud: 0xffd3ad, cloudShade: 0x8d7f86 },
  morning: { elevation: 14, azimuth: 105, sun: 0xffd6ad, sunPower: 3.2, sky: 0xa9c8e8, ground: 0x6a6660, ambient: 0.95,
    haze: 0xd7dde6, hazeNear: 260, hazeFar: 5600, turbidity: 5, rayleigh: 2, mie: 0.004, exposure: 0.6, night: 0,
    cloud: 0xfff0e0, cloudShade: 0x9aa2b0 },
  noon: { elevation: 62, azimuth: 185, sun: 0xfff4e6, sunPower: 3.4, sky: 0xa8c9ee, ground: 0x6e6a64, ambient: 0.6,
    haze: 0xc6d6e6, hazeNear: 320, hazeFar: 6800, turbidity: 3, rayleigh: 1.2, mie: 0.003, exposure: 0.42, night: 0,
    cloud: 0xffffff, cloudShade: 0xa5adb8 },
  dusk: { elevation: -1.5, azimuth: 258, sun: 0xff7a52, sunPower: 1.1, sky: 0x5c5f86, ground: 0x2e2a30, ambient: 0.6,
    haze: 0x9a7f8e, hazeNear: 180, hazeFar: 4200, turbidity: 9, rayleigh: 3, mie: 0.01, exposure: 0.95, night: 0.75,
    cloud: 0xf3a08f, cloudShade: 0x4b4258 },
  night: { elevation: -18, azimuth: 300, sun: 0x9fb4d8, sunPower: 0.35, sky: 0x1a2540, ground: 0x0c0d12, ambient: 0.32,
    haze: 0x1b2232, hazeNear: 140, hazeFar: 3600, turbidity: 2, rayleigh: 0.5, mie: 0.002, exposure: 1.25, night: 1,
    cloud: 0x2e3546, cloudShade: 0x151924 },
};
export type SkyPreset = keyof typeof skyPresets;

/** Rooftop clutter rules per building, applied on near tiles. Sizes in metres. */
export const propLook = {
  tank: { chance: 0.62, second: 0.2, minHeight: 18, maxHeight: 140, radius: [2.1, 3.2], height: [4.2, 6.2], legs: 3.2 },
  ac: { perArea: 0.012, max: 7, size: [1.4, 1.1, 1.3] },
  vent: { perArea: 0.01, max: 6, radius: 0.35, height: 1.6 },
  bulkhead: { minHeight: 22, size: [5.5, 4, 3.4] },
  antenna: { chance: 0.35, minHeight: 90, height: [8, 22] },
  garden: { chance: 0.22, minArea: 260 },
  /** Roofs smaller than this (m²) get nothing. */
  minArea: 45,
  capacity: { tank: 6000, ac: 20000, vent: 16000, bulkhead: 6000, antenna: 2000, garden: 2000 },
} as const;

export type Tuning = typeof tuning;
export type BandValues = Tuning['speed'];

/** Leaf colours per season (sRGB): two crown tints, park ground and crown size (0 bare to 1 full). */
export const seasonLook = {
  spring: { leaf: [0x7fae4c,0x9cc15a], ground: 0x6f9a4a, full: 0.85 },
  summer: { leaf: [0x4b7a34,0x5f8c3c], ground: 0x5a8240, full: 1 },
  autumn: { leaf: [0xc0702c,0xd9a23a], ground: 0x7d7a45, full: 0.9 },
  winter: { leaf: [0x6b5d50,0x7a6d60], ground: 0x8a8a7e, full: 0.45 },
} as const;
export type Season = keyof typeof seasonLook;

/** Car body colours (sRGB), picked per car; yellow is the taxi share. */
export const carLook = {
  colours: [0xf2c200,0xf2c200,0xf2c200,0x1c1d20,0xe8e8e6,0x8c9196,0x2d3f5c,0x7a1f1f,0x3c4a3a,0xb8b2a6],
  length: 4.6, width: 1.9, height: 1.45,
} as const;

/**
 * Graphics tiers. Each sets the quality sliders (1-3) and a few switches and distances.
 * Shadow cascades are fixed when the sky is built, from the tier active at load.
 */
export const graphicsTiers = {
  low: { q: 1, shadows: false, shadowDistance: 250, treeRadius: 260, cars: 160, bloom: false,
    reflections: false, steam: false, flags: false, parapets: false, pixelRatio: 1, propsRadius: 300 },
  medium: { q: 2, shadows: true, shadowDistance: 320, treeRadius: 360, cars: 260, bloom: true,
    reflections: true, steam: true, flags: true, parapets: true, pixelRatio: 1, propsRadius: 420 },
  high: { q: 2, shadows: true, shadowDistance: 480, treeRadius: 420, cars: 320, bloom: true,
    reflections: true, steam: true, flags: true, parapets: true, pixelRatio: 1.5, propsRadius: 520 },
  ultra: { q: 3, shadows: true, shadowDistance: 650, treeRadius: 520, cars: 420, bloom: true,
    reflections: true, steam: true, flags: true, parapets: true, pixelRatio: 2, propsRadius: 560 },
} as const;
export type GraphicsTier = keyof typeof graphicsTiers;
