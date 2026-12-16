import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import { headingOf, noseOf, upOf, WORLD_UP } from './math';
import type { Manoeuvre, SuitState } from './state';
import type { Tuning } from './tuning';

type Settings = Tuning['manoeuvres'];
const RIGHT = new Vector3(1, 0, 0);

const BODY_Z = new Vector3(0, 0, 1);

/** Strip the visual bank and assisted roll before computing the next steering input. */
export function steeringFrame(suit: SuitState): Quaternion {
  const spin = suit.manoeuvre?.kind === 'roll' ? suit.manoeuvre.angle : 0;
  return suit.orientation.clone().multiply(new Quaternion().setFromAxisAngle(BODY_Z, -suit.bank - spin));
}

/** The same angle between -π and π. */
function wrapped(angle: number): number {
  return MathUtils.euclideanModulo(angle + Math.PI, 2 * Math.PI) - Math.PI;
}

/** Heading of an attitude, including one pointing straight up or down. */
function levelled(q: Quaternion): Quaternion {
  const direction = noseOf(q);
  if (Math.hypot(direction.x, direction.z) < 1e-6) {
    direction.copy(upOf(q)).multiplyScalar(-Math.sign(direction.y));
  }
  return headingOf(direction);
}

/** Return a new assist on a command edge, or continue the one already in progress. */
export function commands(suit: SuitState, input: InputState, m: Settings): SuitState {
  const active = suit.manoeuvre;
  if (active?.kind === 'u-turn') return suit;
  const { pressed, held } = input;
  const { velocity, orientation: from } = suit;
  if (pressed.has('KeyS') && suit.uTurnCooldown === 0) {
    const frame = steeringFrame(suit);
    const speed = velocity.length();
    const travel = new Quaternion();
    if (speed > 0) travel.setFromUnitVectors(noseOf(levelled(frame)), velocity.clone().normalize());
    const roll = wrapped(suit.bank + (active?.kind === 'roll' ? active.angle : 0));
    // Carry on round the way he is already turning.
    const direction = held.has('KeyA') && !held.has('KeyD') ? 1 : -1;
    return { ...suit, rollTap: null,
      manoeuvre: { kind: 'u-turn', tick: 0, direction, frame, travel, speed, roll, rollRate: 0 } };
  }
  // A direction key takes over from a stop straight away.
  if (active?.kind === 'stop') return suit.brakeTime > 0 ? suit : { ...suit, manoeuvre: null };
  if (suit.brakeTime > 0 && suit.brakeTime >= m.stopHold) {
    const heading = levelled(from);
    return { ...suit, rollTap: null, manoeuvre: { kind: 'stop', tick: 0, from, velocity, heading } };
  }
  if (active) return suit;
  const direction = Number(pressed.has('KeyA')) - Number(pressed.has('KeyD'));
  if (!direction) return suit;
  const last = suit.rollTap;
  if (last?.direction === direction && suit.modeTime - last.time <= m.doubleTapWindow) {
    return { ...suit, rollTap: null, manoeuvre: { kind: 'roll', tick: 0, direction, angle: 0 } };
  }
  return { ...suit, rollTap: { direction, time: suit.modeTime } };
}

function progress(tick: number, duration: number, dt: number): number {
  return Math.min(1, tick / Math.max(1, Math.round(duration / dt)));
}

/** The assisted spin is added after steering and removed before steering on the next tick. */
export function advanceRoll(
  roll: Extract<Manoeuvre, { kind: 'roll' }>, m: Settings, dt: number,
) {
  const tick = roll.tick + 1;
  const fraction = progress(tick, m.rollDuration, dt);
  if (fraction === 1) return null;
  const angle = roll.direction * 2 * Math.PI * MathUtils.smoothstep(fraction, 0, 1);
  return { ...roll, tick, angle };
}

/**
 * Turn about on S. The heading follows a fixed curve, so it always ends exactly opposite. The roll is
 * a spring chasing its own curve: it lags, carries past and settles. What is left over at the end, or
 * on a collision, stays in `bank`, where the normal steering eases it out without a jump.
 */
export function advanceUTurn(
  suit: SuitState, move: Extract<Manoeuvre, { kind: 'u-turn' }>, speed: number, u: Tuning['uTurn'], dt: number,
): SuitState {
  const tick = move.tick + 1;
  const { direction, frame } = move;
  const { smootherstep, degToRad } = MathUtils;
  const time = tick * dt;
  const wind = smootherstep(time, 0, u.tuck);
  const turned = smootherstep(time, u.tuck, u.tuck + u.turn);
  const level = smootherstep(time, 0, u.tuck + u.turn);

  const stiffness = 2 * Math.PI * u.rollFrequency;
  const target = direction * degToRad(MathUtils.lerp(-u.windUp * wind, u.spin, turned));
  const rollRate = (move.rollRate + stiffness * stiffness * (target - move.roll) * dt) /
    (1 + 2 * u.rollDamping * stiffness * dt);
  const roll = move.roll + rollRate * dt;

  const heading = levelled(frame);
  const yaw = new Quaternion().setFromAxisAngle(WORLD_UP, direction * Math.PI * turned);
  const orientation = frame.clone().slerp(heading, level).premultiply(yaw)
    .multiply(new Quaternion().setFromAxisAngle(BODY_Z, roll)).normalize();
  const path = noseOf(heading)
    .applyQuaternion(move.travel.clone().slerp(new Quaternion(), level)).applyQuaternion(yaw);
  const round = MathUtils.clamp((time - u.tuck) / u.turn, 0, 1);
  const dip = 1 - (1 - u.keepSpeed) * Math.sin(Math.PI * round) ** 2;
  const done = tick >= Math.round((u.tuck + u.turn + u.recover) / dt);
  return {
    ...suit, orientation, bank: wrapped(roll), angularVelocity: new Vector3(), aim: noseOf(orientation),
    velocity: path.setLength(1).multiplyScalar(speed * dip),
    manoeuvre: done ? null : { ...move, tick, speed, roll, rollRate },
  };
}

/** A stop controls the requested velocity, still swept against the world each tick. */
export function advanceStop(
  suit: SuitState, move: Extract<Manoeuvre, { kind: 'stop' }>, m: Settings, dt: number,
): SuitState {
  const tick = move.tick + 1;
  const { stopDuration: duration } = m;
  const fraction = progress(tick, duration, dt);
  const next = {
    ...suit, bank: 0, angularVelocity: new Vector3(),
    manoeuvre: fraction === 1 ? null : { ...move, tick },
  };

  const flare = move.heading.clone().multiply(
    new Quaternion().setFromAxisAngle(RIGHT, MathUtils.degToRad(m.stopPitch)),
  );
  // Rise into the flare, then settle before handing back to the hover spring.
  const peak = MathUtils.clamp(m.stopFlarePeak, dt / duration, 1 - dt / duration);
  const orientation = fraction < peak
    ? move.from.clone().slerp(flare, MathUtils.smootherstep(fraction, 0, peak))
    : flare.slerp(move.heading, MathUtils.smootherstep(fraction, peak, 1));
  // Ease braking in and out instead of applying the largest speed loss on entry.
  const velocity = move.velocity.clone().multiplyScalar(1 - MathUtils.smoothstep(fraction, 0, 1));
  const stopped = { ...next, orientation, velocity, aim: noseOf(move.heading) };
  return fraction === 1 ? { ...stopped, mode: 'Hover', modeTime: 0 } : stopped;
}
