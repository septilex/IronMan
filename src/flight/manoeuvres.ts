import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import { headingOf, noseOf, upOf } from './math';
import type { Manoeuvre, SuitState } from './state';
import type { Tuning } from './tuning';

type Settings = Tuning['manoeuvres'];
const RIGHT = new Vector3(1, 0, 0);

/** Return a new assist on a command edge, or continue the one already in progress. */
export function commands(suit: SuitState, input: InputState, m: Settings): SuitState {
  const active = suit.manoeuvre;
  if (active?.kind === 'stop') return suit;
  const from = suit.orientation;
  const velocity = suit.velocity;
  if (suit.brakeTime > 0 && suit.brakeTime >= m.stopHold) {
    const direction = noseOf(from);
    if (Math.hypot(direction.x, direction.z) < Number.EPSILON) {
      direction.copy(upOf(from)).multiplyScalar(-Math.sign(direction.y));
    }
    const heading = headingOf(direction);
    return { ...suit, rollTap: null, manoeuvre: { kind: 'stop', tick: 0, from, velocity, heading } };
  }
  if (active?.kind === 'reverse') return suit;
  if (input.pressed.has('KeyQ') && velocity.lengthSq() > 0) {
    // Align to actual travel during the flip, even when the nose is drifting in a turn.
    const travel = new Quaternion()
      .setFromUnitVectors(noseOf(from), velocity.clone().normalize()).multiply(from);
    return { ...suit, rollTap: null, manoeuvre: { kind: 'reverse', tick: 0, travel, from, velocity } };
  }
  if (active) return suit;
  const direction = Number(input.pressed.has('KeyA')) - Number(input.pressed.has('KeyD'));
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

/** Reversals and stops control the requested velocity, still swept against the world each tick. */
export function advanceMove(
  suit: SuitState,
  move: Exclude<Manoeuvre, { kind: 'roll' }>,
  m: Settings,
  dt: number,
): SuitState {
  const tick = move.tick + 1;
  const duration = move.kind === 'reverse' ? m.reversalDuration : m.stopDuration;
  const fraction = progress(tick, duration, dt);
  const eased = MathUtils.smoothstep(fraction, 0, 1);
  const next = {
    ...suit, bank: 0, angularVelocity: new Vector3(), aimOnNose: false,
    manoeuvre: fraction === 1 ? null : { ...move, tick },
  };
  if (move.kind === 'reverse') {
    const turn = new Quaternion().setFromAxisAngle(upOf(move.travel), Math.PI * eased);
    const orientation = move.from.clone().slerp(move.travel, eased).premultiply(turn).normalize();
    const velocity = move.velocity.clone().applyQuaternion(turn);
    return { ...next, orientation, velocity, aim: noseOf(orientation), aimOnNose: true };
  }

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
