import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import { axis, type InputState } from '../core/input';
import {
  approach, blend, fromRotationVector, headingOf, integrateOrientation, noseOf, rollToLevel, rotationBetween,
  steerVelocity, toLocal, turnAxis, upOf, valueAtSpeed, withSpeed, WORLD_UP,
} from './math';
import { advanceRoll, advanceStop, advanceUTurn, commands, steeringFrame } from './manoeuvres';
import type { CollisionWorld } from './collision';
import type { FlightMode, SuitState } from './state';
import type { BandValues, Tuning } from './tuning';

export { steeringFrame };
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
      : { ...suit, mode, modeTime: 0, bank: 0 };

  const braking = mode === 'Flight' && !steering(input);
  current.brakeTime = braking ? suit.brakeTime + dt : 0;
  const moved = mode === 'Flight'
    ? stepFlight(commands(current, input, tuning.manoeuvres), input, tuning, dt)
    : stepUpright(current, input, tuning, height, dt);
  moved.uTurnCooldown = current.manoeuvre?.kind === 'u-turn'
    ? tuning.uTurn.cooldown : Math.max(0, suit.uTurnCooldown - dt);
  const result = collisions.move(moved, tuning, dt);
  if (result.mode !== 'Flight') {
    const touchdown = result.mode === 'Grounded' ? result.touchdown : null;
    return { ...result, manoeuvre: null, rollTap: null, boost: null, touchdown };
  }

  // Never replay a pre-contact velocity over a slide.
  if (result.manoeuvre?.kind !== 'roll' && !result.velocity.equals(moved.velocity)) {
    result.manoeuvre = null;
  }
  const held = input.held.has('KeyB') && !braking;
  const boost = held && !suit.boost?.held
    ? { held, age: 0 }
    : suit.boost && { held, age: suit.boost.age + dt };
  return { ...result, boost };
}

function nextMode(suit: SuitState, input: InputState, tuning: Tuning, height: number): FlightMode {
  const { held, pressed } = input;
  const { startHeight } = tuning.landing;
  const fly = steering(input) && !tuning.controls.strafe;
  const land = height <= startHeight && !held.has('Space') && (shiftHeld(input) || suit.velocity.y < 0);
  switch (suit.mode) {
    case 'Grounded':
      return pressed.has('Space') ? 'Takeoff' : 'Grounded';
    case 'Takeoff':
      return suit.modeTime >= tuning.takeoff.duration ? 'Hover' : 'Takeoff';
    case 'Hover':
      if (fly) return 'Flight';
      return land ? 'Landing' : 'Hover';
    case 'Flight':
      if (steering(input) || (suit.manoeuvre && suit.manoeuvre.kind !== 'roll')) return 'Flight';
      if (suit.velocity.length() > tuning.hover.maxSpeed) return 'Flight';
      return land ? 'Landing' : 'Hover';
    case 'Landing':
      if (fly) return 'Flight';
      // Drifting off a roof edge or commanding a climb cancels the descent.
      return held.has('Space') || height > startHeight ? 'Hover' : 'Landing';
    case 'Impact':
      return suit.modeTime >= tuning.impact.staggerTime ? 'Hover' : 'Impact';
  }
}

/** What the direction keys ask for while upright, in heading axes, and the turn: +1 is left. */
function groundKeys(suit: SuitState, input: InputState, tuning: Tuning) {
  const { held } = input;
  const none = { wanted: new Vector3(), turn: 0, run: false };
  if (suit.mode === 'Impact' || recovering(suit, tuning)) return none;
  if (tuning.controls.strafe) {
    const wanted = new Vector3(axis(input, 'KeyD', 'KeyA'), 0, axis(input, 'KeyS', 'KeyW')).clampLength(0, 1);
    return { wanted, turn: 0, run: shiftHeld(input) && wanted.z <= 0 };
  }
  // Shift crouches on the ground.
  if (suit.mode === 'Grounded' && shiftHeld(input)) return none;
  const ahead = held.has('KeyW') || held.has('KeyA') || held.has('KeyD');
  const back = held.has('KeyS') && suit.mode === 'Grounded';
  return { wanted: new Vector3(0, 0, ahead ? -1 : Number(back)), turn: axis(input, 'KeyA', 'KeyD'), run: ahead };
}

/** Grounded, Takeoff, Hover, Landing and Impact: body upright, aim is a level heading. */
function stepUpright(
  suit: SuitState,
  input: InputState,
  tuning: Tuning,
  height: number,
  dt: number,
): SuitState {
  const { hover, takeoff, landing } = tuning;
  // Velocity the player wants, in heading axes, as a fraction of the top speed.
  const { wanted, turn, run } = groundKeys(suit, input, tuning);
  const aim = level(suit).applyAxisAngle(WORLD_UP, turn * degToRad(tuning.ground.turnRate) * dt).normalize();
  const heading = headingOf(aim);

  let climb = 0;
  let climbResponse = hover.velocityResponse;
  if (suit.mode === 'Hover') {
    const bob = Math.sin(2 * Math.PI * hover.bobFrequency * suit.modeTime) * hover.bobSpeed;
    const lift = Number(input.held.has('Space')) - Number(shiftHeld(input));
    climb = lift * hover.climbSpeed + bob * (1 - wanted.length());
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
    velocity.copy(stepGround(suit, wanted, heading, run, tuning, dt));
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
  suit: SuitState, wanted: Vector3, heading: Quaternion, run: boolean, tuning: Tuning, dt: number,
): Vector3 {
  const { ground, landing } = tuning;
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
  if (move?.kind === 'stop') return advanceStop(suit, move, tuning.manoeuvres, dt);
  if (move?.kind === 'u-turn') {
    return advanceUTurn(suit, move, steering(input) ? throttle(move.speed, 0, input, tuning, dt) : move.speed, tuning.uTurn, dt);
  }
  const spin = move ? advanceRoll(move, tuning.manoeuvres, dt) : null;
  const { speed: bands, roll, steering: helm } = tuning;
  const frame = steeringFrame(suit);
  const speed = suit.velocity.length();
  const maxRate = degToRad(valueAtSpeed(speed, bands, tuning.turnRate));
  const turn = axis(input, 'KeyA', 'KeyD');

  // The nose finds its own pitch: up on Space, down on Shift, level otherwise.
  const ahead = noseOf(frame);
  const climb = (Number(input.held.has('Space')) - Number(shiftHeld(input))) * degToRad(helm.climbAngle);
  const pitchRate = MathUtils.clamp(
    (climb - Math.asin(MathUtils.clamp(ahead.y, -1, 1))) * helm.pitchGain,
    -degToRad(helm.pitchRate), degToRad(helm.pitchRate),
  );
  const across = new Vector3().crossVectors(ahead, WORLD_UP);
  if (across.length() < MIN_HEADING_LENGTH) across.set(1, 0, 0).applyQuaternion(frame);

  // --- Turn rates, in body axes ---
  const rates = toLocal(turnAxis(frame), frame).multiplyScalar(turn * maxRate)
    .addScaledVector(toLocal(across.normalize(), frame), pitchRate);
  const maxRoll = degToRad(roll.rate);
  rates.z += MathUtils.clamp(rollToLevel(frame) * roll.levelGain, -maxRoll, maxRoll);

  const angularVelocity = suit.angularVelocity.clone().lerp(rates, blend(helm.rateResponse, dt));
  const turned = integrateOrientation(frame, angularVelocity, dt);
  const bank = MathUtils.lerp(suit.bank, turn * degToRad(roll.maxBank), blend(roll.bankResponse, dt));

  // --- Velocity ---
  const nose = noseOf(turned);
  const grip = valueAtSpeed(speed, bands, tuning.grip);
  const steered = steerVelocity(suit.velocity, nose, grip, dt);

  return {
    ...suit,
    aim: nose,
    velocity: withSpeed(steered, nextSpeed(steered, input, tuning, dt), nose),
    manoeuvre: spin,
    angularVelocity,
    bank,
    orientation: turned.multiply(new Quaternion().setFromAxisAngle(BODY_Z, bank + (spin?.angle ?? 0))).normalize(),
  };
}

/** Speed after one tick, including what a steep dive adds. */
function nextSpeed(velocity: Vector3, input: InputState, tuning: Tuning, dt: number): number {
  const { slowing, dive } = tuning;
  const speed = velocity.length();
  if (!steering(input)) return approach(speed, 0, slowing.brake * dt);
  const down = speed > 0 ? -velocity.y / speed : 0;
  return throttle(speed, dive.gravity * MathUtils.smoothstep(down, Math.sin(degToRad(dive.startAngle)), 1), input, tuning, dt);
}

/** Fast, or Boost on B. Thrust stops at the band. Only gravity can add speed above it. */
function throttle(speed: number, gravity: number, input: InputState, tuning: Tuning, dt: number): number {
  const band = input.held.has('KeyB') ? 'boost' : 'fast';
  const target = tuning.speed[band];
  if (speed < target) return approach(speed, target, tuning.accel[band] * dt) + gravity * dt;
  const limit = target + gravity * tuning.dive.gainTime;
  return approach(speed, limit, (speed < limit ? gravity : tuning.slowing.bandDrop) * dt);
}

/** The band a speed falls in, for display. */
export function bandOf(speed: number, bands: BandValues): Band {
  if (speed > (bands.fast + bands.boost) / 2) return 'boost';
  if (speed > (bands.cruise + bands.fast) / 2) return 'fast';
  return 'cruise';
}

/** His heading as a flat unit vector, whatever attitude he arrives in. */
function level(suit: SuitState): Vector3 {
  const flat = new Vector3(suit.aim.x, 0, suit.aim.z);
  if (flat.length() < MIN_HEADING_LENGTH) {
    // Coming out of vertical flight the aim has no heading, so take it from the body.
    flat.copy(upOf(suit.orientation)).multiplyScalar(-Math.sign(suit.aim.y)).setY(0);
  }
  if (flat.length() < MIN_HEADING_LENGTH) flat.set(0, 0, -1);
  return flat.normalize();
}

/** Any of W, A, S or D: the keys that fly. */
function steering({ held }: InputState): boolean {
  return held.has('KeyW') || held.has('KeyA') || held.has('KeyS') || held.has('KeyD');
}

/** Down in the air, crouch on the ground. */
export function shiftHeld({ held }: InputState): boolean {
  return held.has('ShiftLeft') || held.has('ShiftRight');
}
