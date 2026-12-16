import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ChaseRig, clearDistance, spring } from '../src/camera/rig';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { noseOf, upOf, WORLD_UP } from '../src/flight/math';
import { createSuitState, type SuitState } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { generateBoxes, TOWER } from '../src/world/testWorld';

const c = tuning.camera;
const RIGHT = new Vector3(1, 0, 0);
const BACK = new Vector3(0, 0, 1);

function flying(speed = tuning.speed.fast): SuitState {
  return {
    ...createSuitState(new Vector3(0, 500, 0)),
    mode: 'Flight',
    velocity: new Vector3(0, 0, -speed),
  };
}

function setup(suit: SuitState) {
  const camera = new PerspectiveCamera();
  const rig = new ChaseRig(camera, tuning, suit);
  rig.render(suit.position, 0);
  return { camera, rig };
}

describe('chase rig', () => {
  it('follows the critically damped solution independently of tick size', () => {
    const hz = c.springFrequency;
    const omega = 2 * Math.PI * hz;
    const first = spring(1, 0, hz, TICK_DT);
    const second = spring(1 - first.delta, first.velocity, hz, TICK_DT);
    const whole = spring(1, 0, hz, 2 * TICK_DT);
    const t = omega * 2 * TICK_DT;
    expect(whole.delta).toBeCloseTo(1 - (1 + t) * Math.exp(-t), 10);
    expect(first.delta + second.delta).toBeCloseTo(whole.delta, 10);
    expect(second.velocity).toBeCloseTo(whole.velocity, 10);
  });

  it.each(['Grounded', 'Hover'] as const)('stays above and behind the heading in %s', (mode) => {
    const suit = flying(0);
    suit.mode = mode;
    suit.orientation.setFromAxisAngle(WORLD_UP, -Math.PI / 2);
    suit.velocity.set(0, 0, tuning.hover.maxSpeed);
    const { camera } = setup(suit);
    const offset = camera.position.clone().sub(suit.position);
    expect(offset.x).toBeCloseTo(-c.distance);
    expect(offset.y).toBeCloseTo(c.height);
    expect(offset.z).toBeCloseTo(0);
    expect(camera.fov).toBe(60);
  });

  it('tracks travel through a full roll with a drifting nose and limits camera bank', () => {
    const suit = flying();
    const yaw = new Quaternion().setFromAxisAngle(WORLD_UP, 0.4);
    const { camera, rig } = setup(suit);
    let maxTilt = 0;
    for (let i = 1; i <= TICK_RATE * 2; i++) {
      const roll = new Quaternion().setFromAxisAngle(BACK, Math.PI * i * TICK_DT);
      suit.orientation.copy(yaw).multiply(roll);
      rig.tick(suit, TICK_DT);
      rig.render(suit.position, 1);
      expect(noseOf(camera.quaternion).angleTo(suit.velocity)).toBeLessThan(1e-6);
      maxTilt = Math.max(maxTilt, upOf(camera.quaternion).angleTo(WORLD_UP));
    }
    expect(maxTilt).toBeGreaterThan(0);
    expect(MathUtils.radToDeg(maxTilt)).toBeLessThanOrEqual(c.bank);
  });

  it('passes both verticals without flipping and follows more bank during a loop', () => {
    const suit = flying();
    const { camera, rig } = setup(suit);
    suit.angularVelocity.x = Math.PI / 2;
    const roll = new Quaternion().setFromAxisAngle(BACK, Math.PI / 2);
    let maxBank = 0;
    for (let i = 1; i <= TICK_RATE * 4; i++) {
      const pitch = new Quaternion().setFromAxisAngle(RIGHT, suit.angularVelocity.x * i * TICK_DT);
      suit.orientation.copy(pitch).multiply(roll);
      suit.velocity.copy(noseOf(pitch)).multiplyScalar(tuning.speed.fast);
      const previous = camera.quaternion.clone();
      rig.tick(suit, TICK_DT);
      rig.render(suit.position, 1);
      expect(previous.angleTo(camera.quaternion)).toBeLessThan(0.1);
      expect(noseOf(camera.quaternion).angleTo(suit.velocity)).toBeLessThan(0.2);
      maxBank = Math.max(maxBank, Math.abs(upOf(camera.quaternion).x));
    }
    expect(maxBank).toBeGreaterThan(Math.sin(MathUtils.degToRad(c.bank)));
    expect(upOf(camera.quaternion).y).toBeGreaterThan(0.8);
  });

  it('shakes briefly on impact and settles by the end of the stagger', () => {
    const suit = flying(0);
    suit.mode = 'Impact';
    const { camera, rig } = setup(suit);
    rig.tick(suit, TICK_DT);
    rig.render(suit.position, 1);
    expect(Math.abs(camera.position.x)).toBeGreaterThan(0);
    suit.modeTime = tuning.impact.staggerTime;
    rig.tick(suit, TICK_DT);
    rig.render(suit.position, 1);
    expect(camera.position.x).toBeCloseTo(0);
  });

  it('interpolates FOV, extends the boom and adds repeatable shake only at Boost', () => {
    const suit = flying();
    const { camera, rig } = setup(suit);
    const fastFov = camera.fov;
    const fastDistance = camera.position.z;
    const projection = camera.projectionMatrix.clone();
    expect(fastFov).toBeGreaterThan(60);
    expect(fastFov).toBeLessThan(80);
    rig.tick(suit, TICK_DT);
    rig.render(suit.position, 1);
    expect(camera.position.x).toBe(0);
    suit.velocity.setLength(tuning.speed.boost);
    const before = structuredClone(suit);
    rig.tick(suit, TICK_DT);
    rig.render(suit.position, 0.5);
    expect(camera.fov).toBeCloseTo((fastFov + 80) / 2);
    expect(camera.projectionMatrix.equals(projection)).toBe(false);
    rig.render(suit.position, 1);
    expect(camera.fov).toBe(80);
    expect(camera.position.z).toBeGreaterThan(fastDistance);
    expect(Math.abs(camera.position.x)).toBeGreaterThan(0);
    const position = camera.position.clone();
    rig.render(suit.position, 1);
    expect(camera.position).toEqual(position);
    expect(structuredClone(suit)).toEqual(before);
  });
});

describe('camera clearance', () => {
  it('allows the camera to move away from a wall when already inside its margin', () => {
    const start = new Vector3(0, 100, -TOWER.depth / 2 - c.clipRadius / 2);
    expect(clearDistance(start, new Vector3(0, 0, 8), c.clipRadius)).toBe(0);
    expect(clearDistance(start, new Vector3(0, 0, -8), c.clipRadius)).toBe(8);
  });

  it('checks the floor, tower roof and the padded edge of a generated box', () => {
    const radius = c.clipRadius;
    const down = new Vector3(0, -10, 0);
    expect(clearDistance(new Vector3(0, 4, 2000), down, radius)).toBeCloseTo(4 - radius);
    expect(clearDistance(new Vector3(0, TOWER.height + 2, 0), down, radius)).toBeCloseTo(2 - radius);
    const box = generateBoxes()[0]!;
    const start = new Vector3(box.x + box.width / 2 + radius / 2, 10, box.z - box.depth / 2 - 3);
    expect(clearDistance(start, new Vector3(0, 0, 8), radius)).toBeCloseTo(3 - radius);
  });

  it('clamps the interpolated camera at the wall and eases back out after clearing it', () => {
    const suit = createSuitState(new Vector3(0, 100, -TOWER.depth / 2 - 10));
    const { camera, rig } = setup(suit);
    const start = suit.position.clone();
    suit.position.z += 7;
    rig.tick(suit, TICK_DT);
    rig.render(start.clone().lerp(suit.position, 0.5), 0.5);
    const wall = -TOWER.depth / 2 - c.clipRadius;
    expect(camera.position.z).toBeLessThanOrEqual(wall);
    rig.render(suit.position, 1);
    expect(camera.position.z).toBeCloseTo(wall);
    suit.position.copy(start);
    rig.tick(suit, TICK_DT);
    rig.render(start, 1);
    expect(camera.position.z - start.z).toBeGreaterThan(3 - c.clipRadius);
    expect(camera.position.z - start.z).toBeLessThan(c.distance);
    for (let i = 0; i < TICK_RATE; i++) rig.tick(suit, TICK_DT);
    rig.render(start, 1);
    expect(camera.position.z - start.z).toBeCloseTo(c.distance);
  });
});
