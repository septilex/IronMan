import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import type { BandValues } from './tuning';

/** Pure flight maths: nothing here changes its arguments. */

const EPSILON = 1e-6;

export const WORLD_UP: Readonly<Vector3> = new Vector3(0, 1, 0);

/** Fraction of a gap to close this tick, independent of tick length. */
export function blend(response: number, dt: number): number {
  return 1 - Math.exp(-response * dt);
}

/** Moves `from` towards `to` by at most `maxStep`. */
export function approach(from: number, to: number, maxStep: number): number {
  return from + MathUtils.clamp(to - from, -maxStep, maxStep);
}

/** A per-band constant at any speed: linear between bands, flat beyond the ends. */
export function valueAtSpeed(speed: number, bands: BandValues, values: BandValues): number {
  if (speed <= bands.fast) {
    const t = MathUtils.clamp((speed - bands.cruise) / (bands.fast - bands.cruise), 0, 1);
    return MathUtils.lerp(values.cruise, values.fast, t);
  }
  const t = MathUtils.clamp((speed - bands.fast) / (bands.boost - bands.fast), 0, 1);
  return MathUtils.lerp(values.fast, values.boost, t);
}

export function noseOf(q: Quaternion): Vector3 {
  return new Vector3(0, 0, -1).applyQuaternion(q);
}

export function upOf(q: Quaternion): Vector3 {
  return new Vector3(0, 1, 0).applyQuaternion(q);
}

export function rightOf(q: Quaternion): Vector3 {
  return new Vector3(1, 0, 0).applyQuaternion(q);
}

/** World vector → body axes. */
export function toLocal(v: Readonly<Vector3>, q: Quaternion): Vector3 {
  return new Vector3().copy(v).applyQuaternion(q.clone().conjugate());
}

/** Rotation vector (axis × radians) → quaternion. */
export function fromRotationVector(r: Vector3): Quaternion {
  const angle = r.length();
  if (angle < EPSILON) return new Quaternion();
  return new Quaternion().setFromAxisAngle(r.clone().divideScalar(angle), angle);
}

/** Shortest rotation from `from` to `to`, as axis × radians in `from`'s body axes. */
export function rotationBetween(from: Quaternion, to: Quaternion): Vector3 {
  const d = from.clone().conjugate().multiply(to);
  const sign = d.w < 0 ? -1 : 1;
  const axis = new Vector3(d.x, d.y, d.z).multiplyScalar(sign);
  const sin = axis.length();
  if (sin < EPSILON) return new Vector3();
  return axis.multiplyScalar((2 * Math.atan2(sin, d.w * sign)) / sin);
}

/** Turns `q` at a body-axis angular velocity (rad/s) for `dt`. Always returns a unit quaternion. */
export function integrateOrientation(q: Quaternion, bodyRates: Vector3, dt: number): Quaternion {
  return q.clone().multiply(fromRotationVector(bodyRates.clone().multiplyScalar(dt))).normalize();
}

/** Upright orientation facing a direction's compass heading. */
export function headingOf(direction: Vector3): Quaternion {
  return new Quaternion().setFromAxisAngle(WORLD_UP, Math.atan2(-direction.x, -direction.z));
}

/** Pitch and turn in radians (nose up and left positive) that would bring the nose onto `aim`. */
export function aimError(q: Quaternion, aim: Vector3): { pitch: number; turn: number } {
  const local = toLocal(aim, q);
  const off = Math.hypot(local.x, local.y);
  const angle = Math.atan2(off, -local.z);
  // Straight ahead needs nothing; straight behind, pick a turn.
  if (off < EPSILON) return { pitch: 0, turn: angle };
  return { pitch: (local.y / off) * angle, turn: (-local.x / off) * angle };
}

/** Keeps a unit direction within `maxAngle` radians of `centre`. */
export function clampToCone(direction: Vector3, centre: Vector3, maxAngle: number): Vector3 {
  if (centre.angleTo(direction) <= maxAngle) return direction.clone();
  const axis = new Vector3().crossVectors(centre, direction);
  if (axis.length() < EPSILON) return centre.clone();
  return centre.clone().applyAxisAngle(axis.normalize(), maxAngle).normalize();
}

/** Tilts a unit direction up (+) or down (-), stopping at `maxAngle` from the horizon. */
export function tilt(direction: Vector3, radians: number, maxAngle: number): Vector3 {
  const right = new Vector3().crossVectors(direction, WORLD_UP);
  const elevation = Math.atan2(direction.y, right.length());
  const step =
    radians > 0
      ? MathUtils.clamp(maxAngle - elevation, 0, radians)
      : MathUtils.clamp(-maxAngle - elevation, radians, 0);
  if (step === 0 || right.length() < EPSILON) return direction.clone();
  return direction.clone().applyAxisAngle(right.normalize(), step).normalize();
}

/**
 * Axis for "turn left": world up when upright, so turns hold their climb angle, blending to the
 * suit's own up when vertical or inverted, where world up would feel wrong.
 */
export function turnAxis(q: Quaternion): Vector3 {
  const up = upOf(q);
  return up.clone().lerp(WORLD_UP, Math.max(0, up.y)).normalize();
}

/** Roll (radians about the body's Z axis) that brings the body upright without moving the nose. */
export function rollToLevel(q: Quaternion): number {
  const up = toLocal(WORLD_UP, q);
  // Fades out near vertical, where "upright" has no meaning.
  return Math.atan2(-up.x, up.y) * Math.hypot(up.x, up.y);
}

/**
 * Pulls velocity towards the nose at its current speed. Small angles keep almost all speed;
 * hard turns bleed some, which the throttle then has to win back.
 */
export function steerVelocity(velocity: Vector3, nose: Vector3, grip: number, dt: number): Vector3 {
  return velocity.clone().lerp(nose.clone().multiplyScalar(velocity.length()), blend(grip, dt));
}

/** Same direction, new length. Uses `fallback` when there is no direction yet. */
export function withSpeed(velocity: Vector3, speed: number, fallback: Vector3): Vector3 {
  const direction = velocity.length() < EPSILON ? fallback : velocity;
  return direction.clone().setLength(speed);
}
