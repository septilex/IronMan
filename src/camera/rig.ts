import { Box3, MathUtils, Quaternion, Ray, Vector3, type PerspectiveCamera } from 'three/webgpu';
import { axis, type InputState } from '../core/input';
import {
  blend, fromRotationVector, headingOf, noseOf, rightOf, rollToLevel, rotationBetween, upOf,
} from '../flight/math';
import type { SuitState } from '../flight/state';
import type { Tuning } from '../flight/tuning';
import { suitTuning } from '../suit/suitTuning';
import { BUILDINGS } from '../world/testWorld';

const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const RIGHT = new Vector3(1, 0, 0);
const BACK = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);
const c = suitTuning.camera;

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

/** Height of whatever he would fall onto. */
function floorBelow({ x, y, z }: Vector3): number {
  return obstacles.reduce((floor, { min, max }) =>
    x >= min.x && x <= max.x && z >= min.z && z <= max.z && y >= max.y ? Math.max(floor, max.y) : floor, 0);
}

/** Where the player has swung the camera, in radians. Zero is behind him, positive right and up. */
interface Orbit { turn: number; tilt: number }

/** Arrows swing the camera and leave it there. R brings it back behind him. */
function stepOrbit(orbit: Orbit, returning: boolean, input: InputState, lowest: number, dt: number): Orbit {
  const { turnSpeed, tiltSpeed, highest, returnResponse } = c.orbit;
  const keep = returning ? 1 - blend(returnResponse, dt) : 1;
  const turn = orbit.turn * keep + axis(input, 'ArrowRight', 'ArrowLeft') * degToRad(turnSpeed) * dt;
  const tilt = orbit.tilt * keep + axis(input, 'ArrowUp', 'ArrowDown') * degToRad(tiltSpeed) * dt;
  return {
    // Wrapped, so R always takes the short way round.
    turn: MathUtils.euclideanModulo(turn + Math.PI, 2 * Math.PI) - Math.PI,
    tilt: clamp(tilt, lowest, degToRad(highest)),
  };
}

/** 0 for the normal view from behind, 1 once the camera has been swung well away from it. */
function orbitWeight({ turn, tilt }: Orbit): number {
  return smoothstep(Math.hypot(turn, tilt), 0, degToRad(c.orbit.level));
}

/** Swing around him on a level horizon, so he climbs, dives and loops in front of the camera. */
function orbitView(view: Quaternion, horizon: Quaternion, orbit: Orbit): Quaternion {
  const weight = orbitWeight(orbit);
  if (weight === 0) return view;
  const swing = new Quaternion().setFromAxisAngle(UP, orbit.turn)
    .multiply(new Quaternion().setFromAxisAngle(RIGHT, -orbit.tilt));
  // Heading from the right-hand side, which holds still through a loop. The nose does not.
  const ahead = new Vector3().crossVectors(UP, rightOf(horizon));
  const level = ahead.lengthSq() > Number.EPSILON ? headingOf(ahead) : horizon;
  return view.clone().multiply(swing).slerp(level.clone().multiply(swing), weight);
}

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
  // The orbit frame tracks travel. Only the final lens pitches down to the focus point.
  view: Quaternion;
  offset: Vector3;
  fov: number;
  height: number;
  distance: number;
  suitZoom: number;
  lookAhead: number;
}

function framing(speed: number, tuning: Tuning) {
  const bands = tuning.speed;
  const [from, to, low, high] = speed <= bands.cruise
    ? [c.hover, c.cruise, tuning.hover.maxSpeed, bands.cruise] as const
    : speed <= bands.fast
      ? [c.cruise, c.fast, bands.cruise, bands.fast] as const
      : [c.fast, c.boost, bands.fast, bands.boost] as const;
  const t = smoothstep(speed, low, high);
  return {
    distance: lerp(from.distance, to.distance, t),
    height: lerp(from.height, to.height, t),
    fov: lerp(from.fov, to.fov, t),
    suitZoom: lerp(from.suitZoom, to.suitZoom, t),
  };
}

function desiredPose(suit: SuitState, view: Quaternion, tuning: Tuning, time: number): Pose {
  const { speed } = tuning;
  const speedNow = suit.velocity.length();
  const frame = framing(speedNow, tuning);
  const landed = suit.mode === 'Grounded' && suit.touchdown ? suit.touchdown.speed : 0;
  const shake = landed >= tuning.landing.hardSpeed
    ? c.landingShake * Math.min(1, landed / tuning.landing.dropSpeed) * (1 - smoothstep(suit.modeTime, 0, c.landingShakeTime))
    : suit.mode === 'Impact'
      ? c.impactShake * (1 - smoothstep(suit.modeTime, 0, tuning.impact.staggerTime))
      : c.shakeAmplitude * smoothstep(speedNow, (speed.fast + speed.boost) / 2, speed.boost);
  const phase = 2 * Math.PI * time;
  const offset = new Vector3(
    shake * Math.sin(phase * c.shakeFrequencyX),
    shake * Math.sin(phase * c.shakeFrequencyY),
    0,
  );
  if (suit.boost) frame.fov += c.fovKick * (1 - smoothstep(suit.boost.age, 0, c.kickDuration));
  return { view, offset, ...frame, lookAhead: c.lookAhead };
}

export class ChaseRig {
  suitZoom = 1;
  private horizon: Quaternion;
  private rates = new Vector3();
  private readonly boomRates = { distance: 0, height: 0, suitZoom: 0 };
  private readonly pitch = new Quaternion();
  private time = 0;
  private orbit: Orbit = { turn: 0, tilt: 0 };
  private returning = false;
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
    this.placeBoom(suit.position);
  }

  /** `footfall` dips the view as a heavy step lands, 0 to 1. `input` swings it with the arrows. */
  tick(suit: SuitState, dt: number, footfall = 0, input?: InputState): void {
    this.previous = this.current;
    this.time += dt;
    const { springFrequency } = c;
    const goal = followView(suit, this.horizon, this.tuning, dt);
    this.horizon = goal.horizon;
    if (input) {
      const arrows = axis(input, 'ArrowRight', 'ArrowLeft') !== 0 || axis(input, 'ArrowUp', 'ArrowDown') !== 0;
      this.returning = !arrows && (this.returning || input.pressed.has('KeyR'));
      this.orbit = stepOrbit(this.orbit, this.returning, input, this.lowestTilt(suit.position), dt);
    }
    const view = orbitView(goal.view, goal.horizon, this.orbit);
    const orbit = springView(this.previous.view, view, this.rates, springFrequency, dt);
    this.rates = orbit.rates;
    this.current = desiredPose(suit, orbit.view, this.tuning, this.time);
    this.current.lookAhead *= 1 - orbitWeight(this.orbit);

    for (const key of ['distance', 'height', 'suitZoom'] as const) {
      const step = spring(this.current[key] - this.previous[key], this.boomRates[key], springFrequency, dt);
      this.current[key] = this.previous[key] + step.delta;
      this.boomRates[key] = step.velocity;
    }
    this.current.offset.y -= c.stepDip*footfall;
    this.placeBoom(suit.position);
  }

  /** Stop at the floor under him rather than letting it push the camera into his back. */
  private lowestTilt(position: Vector3): number {
    const { distance, height } = this.previous;
    const drop = floorBelow(position) + c.clipRadius - position.y;
    const tilt = Math.asin(clamp(drop / Math.hypot(distance, height), -1, 0)) - Math.atan2(height, distance);
    return Math.max(tilt, -degToRad(c.orbit.lowest));
  }

  private placeBoom(position: Vector3) {
    const pose = this.current;
    const offset = pose.offset;
    offset.y += pose.height;
    offset.z = pose.distance;
    offset.applyQuaternion(pose.view);
    const length = offset.length();
    const limit = clearDistance(position, offset, c.clipRadius);
    // Pull both axes in immediately. Spring back from that shortened boom once clear.
    if (limit < length) {
      const ratio = limit / length;
      offset.multiplyScalar(ratio);
      pose.height *= ratio;
      pose.distance *= ratio;
      this.boomRates.distance = this.boomRates.height = 0;
    }
  }

  render(target: Vector3, alpha: number): void {
    const { camera, previous, current } = this;
    camera.quaternion.slerpQuaternions(previous.view, current.view, alpha);
    // A corner can block the interpolated boom even when both tick endpoints were clear.
    const offset = camera.position.lerpVectors(previous.offset, current.offset, alpha);
    const limit = clearDistance(target, offset, c.clipRadius);
    const ratio = offset.length() > 0 ? limit / offset.length() : 0;
    offset.multiplyScalar(ratio).add(target);
    // Local pitch preserves the transported horizon through vertical loops. Use the
    // unshaken boom for focus so looking ahead doesn't cancel lateral camera shake.
    const height = lerp(previous.height, current.height, alpha) * ratio;
    const distance = lerp(previous.distance, current.distance, alpha) * ratio;
    const lookAhead = lerp(previous.lookAhead, current.lookAhead, alpha);
    camera.quaternion.multiply(this.pitch.setFromAxisAngle(RIGHT, -Math.atan2(height, distance + lookAhead)));
    this.suitZoom = lerp(previous.suitZoom, current.suitZoom, alpha);
    const fov = lerp(previous.fov, current.fov, alpha);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
