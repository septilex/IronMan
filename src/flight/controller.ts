import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import {
  aimError, approach, blend, clampToCone, fromRotationVector, headingOf, integrateOrientation,
  noseOf, rightOf, rollToLevel, rotationBetween, steerVelocity, tilt, toLocal, turnAxis, upOf,
  valueAtSpeed, withSpeed, WORLD_UP,
} from './math';
import { altitudeOf, SUIT_HEIGHT, type FlightMode, type SuitState } from './state';
import type { BandValues, Tuning } from './tuning';

/** Height of the highest surface at (x, z) that is at or below `feet`. */
export type SurfaceBelow = (x: number, z: number, feet: number) => number;

export type Band = keyof BandValues;

const { degToRad } = MathUtils;
const BODY_Z = new Vector3(0, 0, 1);
/** Below this a horizontal direction is too short to give a heading. */
const MIN_HEADING_LENGTH = 0.01;

/** Advances the suit by one tick. Pure: same inputs, same result, and `suit` is not changed. */
export function stepSuit(
  suit: SuitState,
  input: InputState,
  tuning: Tuning,
  surfaceBelow: SurfaceBelow,
  dt: number,
): SuitState {
  const feet = altitudeOf(suit);
  const height = feet - surfaceBelow(suit.position.x, suit.position.z, feet);
  const mode = nextMode(suit, input, tuning, height);
  const current: SuitState =
    mode === suit.mode
      ? { ...suit, modeTime: suit.modeTime + dt }
      : { ...suit, mode, modeTime: 0, bank: 0, aimOnNose: false };

  const moved =
    mode === 'Flight'
      ? stepFlight(current, input, tuning, dt)
      : stepUpright(current, input, tuning, height, dt);
  moved.position = suit.position.clone().addScaledVector(moved.velocity, dt);
  return restOnSurface(moved, feet, surfaceBelow);
}

function nextMode(suit: SuitState, input: InputState, tuning: Tuning, height: number): FlightMode {
  const { held, pressed } = input;
  const { startHeight } = tuning.landing;
  switch (suit.mode) {
    case 'Grounded':
      return pressed.has('Space') ? 'Takeoff' : 'Grounded';
    case 'Takeoff':
      return suit.modeTime >= tuning.takeoff.duration ? 'Hover' : 'Takeoff';
    case 'Hover':
      if (held.has('KeyW') && shiftHeld(input) && !held.has('KeyS')) return 'Flight';
      if (held.has('KeyC') && !held.has('Space') && height <= startHeight) return 'Landing';
      return 'Hover';
    case 'Flight': {
      const slowing = held.has('KeyS') || throttleBand(input) === undefined;
      return slowing && suit.velocity.length() <= tuning.hover.maxSpeed ? 'Hover' : 'Flight';
    }
    case 'Landing':
      // Touching down is handled by restOnSurface. Drifting off a roof edge cancels.
      return held.has('Space') || height > startHeight ? 'Hover' : 'Landing';
    case 'Impact':
      // Nothing enters Impact until collision exists (M4).
      return suit.modeTime >= tuning.impact.staggerTime ? 'Hover' : 'Impact';
  }
}

/** Grounded, Takeoff, Hover, Landing and Impact: body upright, aim is where the player looks. */
function stepUpright(
  suit: SuitState,
  input: InputState,
  tuning: Tuning,
  height: number,
  dt: number,
): SuitState {
  const { hover, takeoff, landing } = tuning;
  const aim = lookAround(suit, input, tuning, dt);
  const heading = headingOf(aim);

  // Velocity the player wants, in heading axes, as a fraction of hover speed.
  const steerable = suit.mode === 'Hover' || suit.mode === 'Takeoff';
  const wanted = steerable
    ? new Vector3(axis(input, 'KeyD', 'KeyA'), 0, axis(input, 'KeyS', 'KeyW')).clampLength(0, 1)
    : new Vector3();

  let climb = 0;
  let climbResponse = hover.velocityResponse;
  if (suit.mode === 'Hover') {
    const bob = Math.sin(2 * Math.PI * hover.bobFrequency * suit.modeTime) * hover.bobSpeed;
    climb = axis(input, 'Space', 'KeyC') * hover.climbSpeed + bob * (1 - wanted.length());
  } else if (suit.mode === 'Takeoff') {
    climb = takeoff.climbSpeed;
    climbResponse = takeoff.response;
  } else if (suit.mode === 'Landing') {
    climb = -MathUtils.clamp(
      height * landing.descentRate,
      landing.minDescentSpeed,
      landing.maxDescentSpeed,
    );
  }

  const velocity = new Vector3();
  let lean = new Quaternion();
  if (suit.mode !== 'Grounded') {
    const target = wanted.clone().multiplyScalar(hover.maxSpeed).applyQuaternion(heading);
    const follow = blend(hover.velocityResponse, dt);
    velocity.set(
      MathUtils.lerp(suit.velocity.x, target.x, follow),
      MathUtils.lerp(suit.velocity.y, climb, blend(climbResponse, dt)),
      MathUtils.lerp(suit.velocity.z, target.z, follow),
    );

    // Lean into the movement, plus extra for the change in speed still to come.
    const change = toLocal(target.sub(velocity), heading).divideScalar(hover.maxSpeed);
    const push = wanted.addScaledVector(change, hover.accelLean);
    lean = fromRotationVector(
      new Vector3(push.z, 0, -push.x)
        .clampLength(0, 1 + hover.accelLean)
        .multiplyScalar(degToRad(hover.maxLean)),
    );
  }

  // PD spring towards the leaned, upright pose. Under-damped, so it overshoots a little.
  const stiffness = 2 * Math.PI * hover.springFrequency;
  const error = rotationBetween(suit.orientation, heading.multiply(lean));
  const angularVelocity = suit.angularVelocity
    .clone()
    .addScaledVector(error, stiffness * stiffness * dt)
    .divideScalar(1 + 2 * hover.springDamping * stiffness * dt);

  return {
    ...suit,
    aim,
    velocity,
    angularVelocity,
    orientation: integrateOrientation(suit.orientation, angularVelocity, dt),
  };
}

function stepFlight(suit: SuitState, input: InputState, tuning: Tuning, dt: number): SuitState {
  const { speed: bands, roll, steering } = tuning;
  const frame = steeringFrame(suit);
  const speed = suit.velocity.length();
  const maxRate = degToRad(valueAtSpeed(speed, bands, tuning.turnRate));

  // --- Where to point ---
  const arrowPitch = pitchKeys(input, tuning);
  const arrowTurn = axis(input, 'ArrowLeft', 'ArrowRight');
  const arrows = arrowPitch !== 0 || arrowTurn !== 0;
  const assist = axis(input, 'Space', 'KeyC');
  const mouse = input.mouseDx !== 0 || input.mouseDy !== 0;
  const onNose = arrows || (suit.aimOnNose && !mouse && assist === 0);
  const aim = moveReticle(onNose ? noseOf(frame) : suit.aim, frame, input, assist, tuning, dt);

  // While arrows hold the reticle on the nose, mouse movement goes straight into the turn rate.
  const error = aimError(frame, aim);
  const gain = arrows ? 1 / dt : steering.aimGain;
  const towardsAim = new Vector3(error.pitch, error.turn, 0)
    .multiplyScalar(gain)
    .clampLength(0, maxRate);

  // --- Turn rates, in body axes ---
  const pitchRate = towardsAim.x + arrowPitch * maxRate;
  const turnRate = towardsAim.y + arrowTurn * maxRate;
  const rates = new Vector3(pitchRate, towardsAim.y, 0)
    .addScaledVector(toLocal(turnAxis(frame), frame), arrowTurn * maxRate)
    .clampLength(0, maxRate);

  const rollInput = axis(input, 'KeyA', 'KeyD');
  const maxRoll = degToRad(roll.rate);
  if (rollInput !== 0) {
    rates.z += rollInput * maxRoll;
  } else {
    // Pitching hard switches levelling off, so loops stay clean.
    const calm = 1 - Math.min(Math.abs(pitchRate) / maxRate, 1);
    rates.z += MathUtils.clamp(rollToLevel(frame) * roll.levelGain, -maxRoll, maxRoll) * calm;
  }

  const angularVelocity = suit.angularVelocity.clone().lerp(rates, blend(steering.rateResponse, dt));
  const turned = integrateOrientation(frame, angularVelocity, dt);
  const bank = MathUtils.lerp(
    suit.bank,
    MathUtils.clamp(turnRate / maxRate, -1, 1) * degToRad(roll.maxBank),
    blend(roll.bankResponse, dt),
  );

  // --- Velocity ---
  const nose = noseOf(turned);
  const grip = valueAtSpeed(speed, bands, tuning.grip);
  const steered = steerVelocity(suit.velocity, nose, grip, dt);

  return {
    ...suit,
    aim: onNose ? nose : aim,
    aimOnNose: onNose,
    velocity: withSpeed(steered, nextSpeed(steered.length(), input, tuning, dt), nose),
    angularVelocity,
    bank,
    orientation: turned.multiply(new Quaternion().setFromAxisAngle(BODY_Z, bank)).normalize(),
  };
}

/** Speed after one tick of throttle, brake or coasting. */
function nextSpeed(speed: number, input: InputState, tuning: Tuning, dt: number): number {
  const { slowing } = tuning;
  if (input.held.has('KeyS')) return approach(speed, 0, slowing.brake * dt);
  const band = throttleBand(input);
  if (band === undefined) return speed * (1 - blend(slowing.coastDrag, dt));
  const target = tuning.speed[band];
  return approach(speed, target, (speed < target ? tuning.accel[band] : slowing.bandDrop) * dt);
}

/** The band the player is asking for, or undefined when off the throttle. */
function throttleBand(input: InputState): Band | undefined {
  if (input.held.has('KeyB')) return 'boost';
  if (shiftHeld(input)) return 'fast';
  if (input.held.has('KeyW')) return 'cruise';
  return undefined;
}

/** The band a speed falls in, for display. */
export function bandOf(speed: number, bands: BandValues): Band {
  if (speed > (bands.fast + bands.boost) / 2) return 'boost';
  if (speed > (bands.cruise + bands.fast) / 2) return 'fast';
  return 'cruise';
}

/** Orientation without auto-bank. Steering and the camera use it, so turns keep a level horizon. */
export function steeringFrame(suit: SuitState): Quaternion {
  return suit.orientation.clone().multiply(new Quaternion().setFromAxisAngle(BODY_Z, -suit.bank));
}

/** Mouse, Space and C move the reticle, which can only lead the nose by so much. */
function moveReticle(
  aim: Vector3,
  frame: Quaternion,
  input: InputState,
  assist: number,
  tuning: Tuning,
  dt: number,
): Vector3 {
  const { steering } = tuning;
  const perPixel = degToRad(tuning.controls.mouseSensitivity);
  const nose = noseOf(frame);
  // Entering Flight the aim may already be further out; let it close in rather than jump.
  const limit = Math.max(degToRad(steering.maxAimAngle), nose.angleTo(aim));
  const moved = aim
    .clone()
    .applyAxisAngle(turnAxis(frame), -input.mouseDx * perPixel)
    .applyAxisAngle(rightOf(frame), -input.mouseDy * perPixel)
    .normalize();
  const assisted = tilt(
    moved,
    assist * degToRad(steering.assistRate) * dt,
    degToRad(steering.assistMaxAngle),
  );
  return clampToCone(assisted, nose, limit);
}

/** Free look for every upright mode: turns about world up, tilt clamped short of vertical. */
function lookAround(suit: SuitState, input: InputState, tuning: Tuning, dt: number): Vector3 {
  const { controls } = tuning;
  const perPixel = degToRad(controls.mouseSensitivity);
  const keyStep = degToRad(controls.lookRate) * dt;
  const turn = axis(input, 'ArrowLeft', 'ArrowRight') * keyStep - input.mouseDx * perPixel;
  const raise = pitchKeys(input, tuning) * keyStep - input.mouseDy * perPixel;

  const flat = new Vector3(suit.aim.x, 0, suit.aim.z);
  if (flat.length() < MIN_HEADING_LENGTH) {
    // Coming out of vertical flight the aim has no heading, so take it from the body.
    flat.copy(upOf(suit.orientation)).multiplyScalar(-Math.sign(suit.aim.y)).setY(0);
  }
  if (flat.length() < MIN_HEADING_LENGTH) flat.set(0, 0, -1);
  flat.normalize().applyAxisAngle(WORLD_UP, turn);

  const limit = degToRad(controls.maxLookPitch);
  const elevation = Math.asin(MathUtils.clamp(suit.aim.y, -1, 1)) + raise;
  const clamped = MathUtils.clamp(elevation, -limit, limit);
  return flat.multiplyScalar(Math.cos(clamped)).setY(Math.sin(clamped)).normalize();
}

/** The only solid things before M4: the ground plane, and the surface a Landing is aimed at. */
function restOnSurface(moved: SuitState, oldFeet: number, surfaceBelow: SurfaceBelow): SuitState {
  const { x, z } = moved.position;
  const landing = moved.mode === 'Landing';
  // Measured from last tick's feet, so a fast descent cannot skip past the surface.
  const floor = landing ? surfaceBelow(x, z, oldFeet) : 0;
  if (altitudeOf(moved) > floor) return moved;

  moved.position.y = floor + SUIT_HEIGHT / 2;
  if (landing) return { ...moved, mode: 'Grounded', modeTime: 0, velocity: new Vector3() };
  moved.velocity.y = Math.max(0, moved.velocity.y);
  return moved;
}

/** +1, -1 or 0 from a pair of opposing keys. */
function axis(input: InputState, positive: string, negative: string): number {
  return Number(input.held.has(positive)) - Number(input.held.has(negative));
}

function pitchKeys(input: InputState, tuning: Tuning): number {
  return axis(input, 'ArrowUp', 'ArrowDown') * (tuning.controls.invertPitch ? -1 : 1);
}

function shiftHeld(input: InputState): boolean {
  return input.held.has('ShiftLeft') || input.held.has('ShiftRight');
}
