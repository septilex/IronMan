import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import { axis, type InputState } from '../core/input';
import {
  aimError, approach, blend, clampToCone, fromRotationVector, headingOf, integrateOrientation,
  noseOf, rightOf, rollToLevel, rotationBetween, steerVelocity, tilt, toLocal, turnAxis, upOf,
  valueAtSpeed, withSpeed, WORLD_UP,
} from './math';
import { advanceMove, advanceRoll, commands } from './manoeuvres';
import type { CollisionWorld } from './collision';
import type { FlightMode, SuitState } from './state';
import type { BandValues, Tuning } from './tuning';

export type Band = keyof BandValues;

const { degToRad } = MathUtils;
const BODY_Z = new Vector3(0, 0, 1);
/** Below this a horizontal direction is too short to give a heading. */
const MIN_HEADING_LENGTH = 0.01;

/** Compute the requested velocity first, then constrain this tick against the world. */
export function stepSuit(
  suit: SuitState,
  input: InputState,
  tuning: Tuning,
  collisions: CollisionWorld,
  dt: number,
): SuitState {
  const height = collisions.landingHeight(suit.position, tuning.landing);
  const mode = nextMode(suit, input, tuning, height);
  const current: SuitState =
    mode === suit.mode
      ? { ...suit, modeTime: suit.modeTime + dt }
      : { ...suit, mode, modeTime: 0, bank: 0, aimOnNose: false };

  const braking = input.held.has('KeyS') && (mode === 'Flight' || suit.brakeTime > 0);
  current.brakeTime = braking ? suit.brakeTime + dt : 0;
  const moved = mode === 'Flight'
    ? stepFlight(commands(current, input, tuning.manoeuvres), input, tuning, dt)
    : stepUpright(current, input, tuning, height, dt);
  const result = collisions.move(moved, tuning, dt);
  if (result.mode !== 'Flight') {
    const touchdown = result.mode === 'Grounded' ? result.touchdown : null;
    return { ...result, manoeuvre: null, rollTap: null, boost: null, touchdown };
  }

  // Never replay a pre-contact velocity over a slide.
  if (result.manoeuvre?.kind !== 'roll' && !result.velocity.equals(moved.velocity)) {
    result.manoeuvre = null;
  }
  const held = input.held.has('KeyB') && !braking && moved.manoeuvre?.kind !== 'stop';
  const boost = held && !suit.boost?.held
    ? { held, age: 0 }
    : suit.boost && { held, age: suit.boost.age + dt };
  return { ...result, boost };
}

function nextMode(suit: SuitState, input: InputState, tuning: Tuning, height: number): FlightMode {
  const { held, pressed } = input;
  const { startHeight } = tuning.landing;
  const land = height <= startHeight && !held.has('Space') && !dropping(input) &&
    (held.has('KeyC') || suit.velocity.y < 0);
  switch (suit.mode) {
    case 'Grounded':
      return pressed.has('Space') ? 'Takeoff' : 'Grounded';
    case 'Takeoff':
      return suit.modeTime >= tuning.takeoff.duration ? 'Hover' : 'Takeoff';
    case 'Hover':
      if (held.has('KeyW') && shiftHeld(input) && !held.has('KeyS')) return 'Flight';
      return land ? 'Landing' : 'Hover';
    case 'Flight': {
      const move = suit.manoeuvre?.kind;
      if (held.has('KeyS') || move === 'stop' || move === 'reverse') return 'Flight';
      if (suit.velocity.length() > tuning.hover.maxSpeed) return 'Flight';
      if (land) return 'Landing';
      return throttleBand(input) === undefined ? 'Hover' : 'Flight';
    }
    case 'Landing':
      // Drifting off a roof edge or commanding a climb cancels the descent.
      return held.has('Space') || height > startHeight ? 'Hover' : 'Landing';
    case 'Impact':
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
  const aim = lookAround(suit, input, tuning);
  const heading = headingOf(aim);

  // Velocity the player wants, in heading axes, as a fraction of hover speed.
  const steerable = suit.mode !== 'Impact' && !recovering(suit, tuning);
  const forward = suit.brakeTime > 0 ? 0 : axis(input, 'KeyS', 'KeyW');
  const wanted = steerable
    ? new Vector3(axis(input, 'KeyD', 'KeyA'), 0, forward).clampLength(0, 1)
    : new Vector3();

  let climb = 0;
  let climbResponse = hover.velocityResponse;
  if (suit.mode === 'Hover') {
    const bob = Math.sin(2 * Math.PI * hover.bobFrequency * suit.modeTime) * hover.bobSpeed;
    climb = dropping(input)
      ? -landing.dropSpeed
      : axis(input, 'Space', 'KeyC') * hover.climbSpeed + bob * (1 - wanted.length());
  } else if (suit.mode === 'Takeoff') {
    climb = takeoff.climbSpeed;
    climbResponse = takeoff.response;
  } else if (suit.mode === 'Landing') {
    climb = -MathUtils.clamp(
      height * landing.descentRate,
      landing.minDescentSpeed,
      landing.maxDescentSpeed,
    );
    climbResponse = landing.response;
  }

  const velocity = new Vector3();
  let lean = new Quaternion();
  if (suit.mode === 'Grounded') {
    velocity.copy(stepGround(suit, wanted, heading, shiftHeld(input), tuning, dt));
  } else {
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

/** Touched down hard, and still getting up. */
export function recovering(suit: SuitState, { landing }: Tuning): boolean {
  return suit.mode === 'Grounded' && suit.touchdown !== null &&
    suit.touchdown.speed >= landing.hardSpeed && suit.modeTime < landing.hardHold;
}

/** Walking and running carry momentum: feet can only change speed so fast. */
function stepGround(
  suit: SuitState, wanted: Vector3, heading: Quaternion, shift: boolean, tuning: Tuning, dt: number,
): Vector3 {
  const { ground, landing } = tuning;
  const run = shift && wanted.z <= 0;
  const target = wanted.clone().multiplyScalar(run ? ground.runSpeed : ground.walkSpeed).applyQuaternion(heading);
  const current = suit.velocity.clone().setY(0);
  const moving = wanted.lengthSq() > 0;
  // A moving landing runs its speed out over a few steps instead of skidding.
  const runOut = suit.touchdown !== null && suit.touchdown.speed < landing.hardSpeed &&
    suit.modeTime < landing.runOutTime;
  const slowing = target.length() < current.length();
  const rate = !slowing ? ground.accel : moving || runOut ? ground.ease : ground.brake;
  return current.add(target.sub(current).clampLength(0, rate * dt));
}

function stepFlight(suit: SuitState, input: InputState, tuning: Tuning, dt: number): SuitState {
  const move = suit.manoeuvre;
  if (move && move.kind !== 'roll') return advanceMove(suit, move, tuning.manoeuvres, dt);
  const spin = move ? advanceRoll(move, tuning.manoeuvres, dt) : null;
  const { speed: bands, roll, steering } = tuning;
  const frame = steeringFrame(suit);
  const speed = suit.velocity.length();
  const maxRate = degToRad(valueAtSpeed(speed, bands, tuning.turnRate));

  // --- Where to point ---
  const keyTurn = axis(input, 'KeyA', 'KeyD');
  const assist = axis(input, 'Space', 'KeyC');
  const mouse = input.mouseDx !== 0 || input.mouseDy !== 0;
  const onNose = keyTurn !== 0 || (suit.aimOnNose && !mouse && assist === 0);
  const aim = moveReticle(onNose ? noseOf(frame) : suit.aim, frame, input, assist, tuning, dt);

  // While A or D holds the reticle on the nose, mouse movement goes straight into the turn rate.
  const error = aimError(frame, aim);
  const gain = keyTurn !== 0 ? 1 / dt : steering.aimGain;
  const towardsAim = new Vector3(error.pitch, error.turn, 0)
    .multiplyScalar(gain)
    .clampLength(0, maxRate);

  // --- Turn rates, in body axes ---
  const turnRate = towardsAim.y + keyTurn * maxRate;
  const rates = new Vector3(towardsAim.x, towardsAim.y, 0)
    .addScaledVector(toLocal(turnAxis(frame), frame), keyTurn * maxRate)
    .clampLength(0, maxRate);

  // Pitching hard switches levelling off, so loops stay clean.
  const maxRoll = degToRad(roll.rate);
  const hardestPull = Math.min(maxRate, degToRad(steering.maxAimAngle) * steering.aimGain);
  const calm = 1 - Math.min(Math.abs(towardsAim.x) / hardestPull, 1);
  rates.z += MathUtils.clamp(rollToLevel(frame) * roll.levelGain, -maxRoll, maxRoll) * calm;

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
    velocity: withSpeed(steered, nextSpeed(steered, input, tuning, dt), nose),
    manoeuvre: spin,
    angularVelocity,
    bank,
    orientation: turned.multiply(new Quaternion().setFromAxisAngle(BODY_Z, bank + (spin?.angle ?? 0))).normalize(),
  };
}

/** Speed after one tick of throttle, brake or coasting. */
function nextSpeed(velocity: Vector3, input: InputState, tuning: Tuning, dt: number): number {
  const { slowing, dive } = tuning;
  const speed = velocity.length();
  if (input.held.has('KeyS')) return approach(speed, 0, slowing.brake * dt);
  const down = speed > 0 ? -velocity.y / speed : 0;
  const gravity = dive.gravity * MathUtils.smoothstep(down, Math.sin(degToRad(dive.startAngle)), 1);
  const band = throttleBand(input);
  if (band === undefined) return speed * (1 - blend(slowing.coastDrag, dt)) + gravity * dt;

  // Thrust stops at the tuned band. Only gravity can add speed above it.
  const target = tuning.speed[band];
  if (speed < target) return approach(speed, target, tuning.accel[band] * dt) + gravity * dt;
  const limit = target + gravity * dive.gainTime;
  return approach(speed, limit, (speed < limit ? gravity : slowing.bandDrop) * dt);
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

/** Strip the visual bank and assisted roll before computing the next steering input. */
export function steeringFrame(suit: SuitState): Quaternion {
  const spin = suit.manoeuvre?.kind === 'roll' ? suit.manoeuvre.angle : 0;
  return suit.orientation.clone().multiply(new Quaternion().setFromAxisAngle(BODY_Z, -suit.bank - spin));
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
function lookAround(suit: SuitState, input: InputState, tuning: Tuning): Vector3 {
  const { controls } = tuning;
  const perPixel = degToRad(controls.mouseSensitivity);
  const turn = -input.mouseDx * perPixel;
  const raise = -input.mouseDy * perPixel;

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

/** Shift + C: fall on purpose. With W it stays the take-off to Flight. */
function dropping(input: InputState): boolean {
  return shiftHeld(input) && input.held.has('KeyC') && !input.held.has('KeyW') && !input.held.has('Space');
}

function shiftHeld(input: InputState): boolean {
  return input.held.has('ShiftLeft') || input.held.has('ShiftRight');
}
