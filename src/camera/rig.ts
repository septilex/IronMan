import { Box3, MathUtils, Quaternion, Ray, Vector3, type PerspectiveCamera } from 'three/webgpu';
import {
  blend, fromRotationVector, headingOf, noseOf, rightOf, rollToLevel, rotationBetween, upOf,
} from '../flight/math';
import type { SuitState } from '../flight/state';
import type { Tuning } from '../flight/tuning';
import { BUILDINGS } from '../world/testWorld';

const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const RIGHT = new Vector3(1, 0, 0);
const BACK = new Vector3(0, 0, 1);

/** Exact critically damped step for a stationary goal. Error is goal minus current value. */
export function spring(error: number, velocity: number, frequency: number, dt: number) {
  const omega = 2 * Math.PI * frequency;
  const decay = Math.exp(-omega * dt);
  const drift = (velocity - omega * error) * dt;
  return {
    delta: error * (1 - decay) + drift * decay,
    velocity: (velocity - omega * drift) * decay,
  };
}

/** Orbit the suit in its moving frame so constant forward speed adds no extra camera lag. */
function springView(view: Quaternion, goal: Quaternion, rates: Vector3, hz: number, dt: number) {
  const error = rotationBetween(view, goal);
  const x = spring(error.x, rates.x, hz, dt);
  const y = spring(error.y, rates.y, hz, dt);
  const z = spring(error.z, rates.z, hz, dt);
  return {
    view: view.clone().multiply(fromRotationVector(new Vector3(x.delta, y.delta, z.delta))).normalize(),
    rates: new Vector3(x.velocity, y.velocity, z.velocity),
  };
}

/** Follow body heading without inheriting hover lean. Keep the player's vertical look. */
function uprightView(suit: SuitState): Quaternion {
  const flat = noseOf(suit.orientation).setY(0);
  const heading = headingOf(flat.lengthSq() > Number.EPSILON ? flat : suit.aim);
  const pitch = Math.asin(clamp(suit.aim.y, -1, 1));
  return heading.multiply(new Quaternion().setFromAxisAngle(RIGHT, pitch));
}

function followView(suit: SuitState, previous: Quaternion, tuning: Tuning, dt: number) {
  if (suit.mode !== 'Flight') {
    const view = uprightView(suit);
    return { horizon: view, view };
  }

  // At takeoff the remaining hover velocity can point sideways or even backwards.
  const speed = suit.velocity.length();
  const weight = smoothstep(speed, tuning.hover.maxSpeed, tuning.speed.cruise);
  const forward = noseOf(suit.orientation);
  if (weight > 0) {
    const turn = new Quaternion().setFromUnitVectors(forward, suit.velocity.clone().normalize());
    forward.applyQuaternion(new Quaternion().slerp(turn, weight));
  }

  // Carry the horizon through vertical instead of rebuilding it from a singular cross product.
  // Relax back to world up outside loops. A full suit roll never accumulates in this frame.
  const horizon = new Quaternion().setFromUnitVectors(noseOf(previous), forward).multiply(previous);
  const c = tuning.camera;
  const loop = smoothstep(Math.abs(suit.angularVelocity.x), 0, degToRad(c.loopPitchRate));
  const level = rollToLevel(horizon) * blend(c.levelResponse * (1 - loop), dt);
  horizon.multiply(new Quaternion().setFromAxisAngle(BACK, level)).normalize();

  const side = -upOf(suit.orientation).dot(rightOf(horizon));
  const bank = side * degToRad(lerp(c.bank, c.loopBank, loop));
  const view = horizon.clone().multiply(new Quaternion().setFromAxisAngle(BACK, bank));
  return { horizon, view };
}

const obstacles = BUILDINGS.map(({ x, z, width, depth, height }) => new Box3(
  new Vector3(x - width / 2, 0, z - depth / 2),
  new Vector3(x + width / 2, height, z + depth / 2),
));

/** A ray against padded boxes slightly overestimates sphere clearance at corners. */
export function clearDistance(origin: Vector3, offset: Vector3, radius: number): number {
  let distance = offset.length();
  if (distance === 0) return 0;
  const ray = new Ray(origin, offset.clone().normalize());
  if (ray.direction.y < 0) {
    distance = Math.min(distance, Math.max(0, origin.y - radius) / -ray.direction.y);
  }
  const bounds = new Box3();
  const hit = new Vector3();
  for (const box of obstacles) {
    if (box.containsPoint(origin)) continue;
    bounds.copy(box).expandByScalar(radius);
    // Within the margin, only allow the boom to point outwards or along the wall.
    if (bounds.containsPoint(origin)) {
      const towardWall = box.clampPoint(origin, hit).sub(origin);
      if (ray.direction.dot(towardWall) > 0) return 0;
      continue;
    }
    if (ray.intersectBox(bounds, hit)) distance = Math.min(distance, origin.distanceTo(hit));
  }
  return distance;
}

interface Pose {
  view: Quaternion;
  offset: Vector3;
  fov: number;
}

function desiredPose(suit: SuitState, view: Quaternion, tuning: Tuning, time: number): Pose {
  const { camera: c, speed } = tuning;
  const speedNow = suit.velocity.length();
  const zoom = smoothstep(speedNow, tuning.hover.maxSpeed, speed.boost);
  const shake = suit.mode === 'Impact'
    ? tuning.impact.shakeAmplitude * (1 - smoothstep(suit.modeTime, 0, tuning.impact.staggerTime))
    : c.shakeAmplitude * smoothstep(speedNow, (speed.fast + speed.boost) / 2, speed.boost);
  const phase = 2 * Math.PI * time;
  const offset = new Vector3(
    shake * Math.sin(phase * c.shakeFrequencyX),
    c.height + shake * Math.sin(phase * c.shakeFrequencyY),
    lerp(c.distance, c.boostDistance, zoom),
  ).applyQuaternion(view);
  const { fovKick, kickDuration } = tuning.boostEffects;
  const kick = suit.boost ? fovKick * (1 - smoothstep(suit.boost.age, 0, kickDuration)) : 0;
  return { view, offset, fov: lerp(c.fov, c.boostFov, zoom) + kick };
}

export class ChaseRig {
  private horizon: Quaternion;
  private rates = new Vector3();
  private extensionRate = 0;
  private time = 0;
  private current: Pose;
  private previous: Pose;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly tuning: Tuning,
    suit: SuitState,
  ) {
    const { horizon, view } = followView(suit, uprightView(suit), tuning, 0);
    this.horizon = horizon;
    this.current = this.previous = desiredPose(suit, view, tuning, 0);
  }

  tick(suit: SuitState, dt: number): void {
    this.previous = this.current;
    this.time += dt;
    const { springFrequency, clipRadius } = this.tuning.camera;
    const goal = followView(suit, this.horizon, this.tuning, dt);
    this.horizon = goal.horizon;
    const orbit = springView(this.previous.view, goal.view, this.rates, springFrequency, dt);
    this.rates = orbit.rates;
    this.current = desiredPose(suit, orbit.view, this.tuning, this.time);

    // Pull in immediately on contact, spring back out once the path clears.
    const { offset } = this.current;
    const length = this.previous.offset.length();
    const arm = spring(offset.length() - length, this.extensionRate, springFrequency, dt);
    offset.setLength(length + arm.delta);
    const limit = clearDistance(suit.position, offset, clipRadius);
    this.extensionRate = limit < offset.length() ? 0 : arm.velocity;
    offset.setLength(limit);
  }

  render(target: Vector3, alpha: number): void {
    const { camera, previous, current } = this;
    camera.quaternion.slerpQuaternions(previous.view, current.view, alpha);
    // A corner can block the interpolated boom even when both tick endpoints were clear.
    const offset = camera.position.lerpVectors(previous.offset, current.offset, alpha);
    offset.setLength(clearDistance(target, offset, this.tuning.camera.clipRadius)).add(target);
    const fov = lerp(previous.fov, current.fov, alpha);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
