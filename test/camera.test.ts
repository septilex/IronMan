import { MathUtils, Matrix4, Mesh, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ChaseRig, clearDistance, spring } from '../src/camera/rig';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { noseOf, rightOf, upOf, WORLD_UP } from '../src/flight/math';
import { createSuitState, type SuitState } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { suitTuning } from '../src/suit/suitTuning';
import { createSuit } from '../src/suit/suit';
import { generateBoxes, TOWER } from '../src/world/testWorld';

const c = suitTuning.camera;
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
  it.each([
    [0, 5.5, 1.2, 60], [70, 6.5, 1.8, 66], [160, 7.5, 2, 72], [320, 8.5, 2.2, 76],
  ])('frames the flight line at %i m/s and looks three metres ahead', (speed, distance, height, fov) => {
    const suit = flying(speed);
    if (!speed) suit.mode = 'Hover';
    const { camera } = setup(suit);
    const offset = camera.position.clone().sub(suit.position);
    expect(offset.z).toBeCloseTo(distance);
    expect(offset.y).toBeCloseTo(height);
    expect(camera.fov).toBe(fov);
    const focus = suit.position.clone().addScaledVector(BACK, -3).project(camera);
    expect(focus.x).toBeCloseTo(0);
    expect(focus.y).toBeCloseTo(0);
    const centre = suit.position.clone().project(camera);
    expect(centre.y).toBeLessThan(0);
    expect(centre.y).toBeGreaterThan(-0.2);
  });

  it('springs distance, height and foreground zoom between profiles, including on abrupt stops', () => {
    const suit = flying(tuning.speed.boost);
    const { camera, rig } = setup(suit);
    suit.velocity.setScalar(0);
    suit.mode = 'Hover';
    rig.tick(suit, TICK_DT);
    rig.render(suit.position, 1);
    expect(camera.position.z).toBeGreaterThan(c.fast.distance);
    expect(camera.position.z).toBeLessThan(c.boost.distance);
    expect(camera.position.y - suit.position.y).toBeGreaterThan(c.fast.height);
    expect(rig.suitZoom).toBeGreaterThan(c.fast.suitZoom);
    for (let i = 0; i < TICK_RATE; i++) rig.tick(suit, TICK_DT);
    rig.render(suit.position, 1);
    expect(camera.position.z).toBeCloseTo(c.hover.distance);
    expect(camera.position.y - suit.position.y).toBeCloseTo(c.hover.height);
    expect(rig.suitZoom).toBeCloseTo(c.hover.suitZoom);
  });

  it('keeps the projected armour near 18% at cruise and above 12% through the Boost kick', () => {
    const { root, animation } = createSuit();
    const point = new Vector3();
    const matrix = new Matrix4();
    function projectedHeight(speed: number, kick = false) {
      const state = flying(speed);
      if (kick) state.boost = { held: true, age: 0 };
      const { camera, rig } = setup(state);
      root.position.copy(state.position);
      root.quaternion.copy(state.orientation);
      animation.tick(state, { held: new Set(), pressed: new Set(), mouseDx: 0, mouseDy: 0 }, 1);
      animation.render(1);
      expect(animation.limits.hits.size).toBe(0);
      root.updateMatrixWorld(true);
      let min = Infinity, max = -Infinity;
      root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        const positions = node.geometry.getAttribute('position');
        matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(node.matrixWorld);
        for (let i = 0; i < positions.count; i++) {
          const y = point.fromBufferAttribute(positions, i).applyMatrix4(matrix).y * rig.suitZoom;
          min = Math.min(min, y);
          max = Math.max(max, y);
        }
      });
      expect(max).toBeLessThan(1);
      expect(min).toBeGreaterThan(-1);
      expect((min + max) / 2).toBeLessThan(0);
      return (max - min) / 2;
    }
    const cruise = projectedHeight(tuning.speed.cruise);
    expect(cruise).toBeCloseTo(0.18, 2);
    const fast = projectedHeight(tuning.speed.fast);
    expect(fast).toBeLessThan(cruise);
    const boost = projectedHeight(tuning.speed.boost);
    expect(boost).toBeLessThan(fast);
    expect(boost).toBeGreaterThanOrEqual(0.12);
    expect(projectedHeight(tuning.speed.boost, true)).toBeGreaterThanOrEqual(0.12);
  });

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
    expect(offset.x).toBeCloseTo(-c.hover.distance);
    expect(offset.y).toBeCloseTo(c.hover.height);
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
      const focus = suit.position.clone().addScaledVector(suit.velocity.clone().normalize(), c.lookAhead);
      expect(noseOf(camera.quaternion).angleTo(focus.sub(camera.position))).toBeLessThan(1e-6);
      maxTilt = Math.max(maxTilt, Math.abs(Math.asin(rightOf(camera.quaternion).dot(WORLD_UP))));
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
      const pitchDown = Math.atan2(c.fast.height, c.fast.distance + c.lookAhead);
      const travel = camera.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(RIGHT, pitchDown));
      expect(noseOf(travel).angleTo(suit.velocity)).toBeLessThan(0.2);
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
    expect(camera.fov).toBeCloseTo((fastFov + c.boost.fov) / 2);
    expect(camera.projectionMatrix.equals(projection)).toBe(false);
    rig.render(suit.position, 1);
    expect(camera.fov).toBe(c.boost.fov);
    expect(camera.position.z).toBeGreaterThan(fastDistance);
    expect(Math.abs(camera.position.x)).toBeGreaterThan(0);
    const position = camera.position.clone();
    rig.render(suit.position, 1);
    expect(camera.position).toEqual(position);
    expect(structuredClone(suit)).toEqual(before);
  });
});

describe('arrow-key orbit', () => {
  const press = (held: string[], pressed: string[] = []) =>
    ({ held: new Set(held), pressed: new Set(pressed), mouseDx: 0, mouseDy: 0 });
  const swing = (rig: ChaseRig, suit: SuitState, seconds: number, held: string[], pressed: string[] = []) => {
    for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
      rig.tick(suit, TICK_DT, 0, press(held, i === 0 ? pressed : []));
    }
    rig.render(suit.position, 1);
  };
  const hovering = (): SuitState => ({ ...flying(0), mode: 'Hover' });

  it('goes to the side and the front, stays there, and centres on him', () => {
    const suit = hovering();
    const { camera, rig } = setup(suit);
    const quarter = 90 / c.orbit.turnSpeed;
    swing(rig, suit, quarter, ['ArrowLeft']);
    swing(rig, suit, 1, []);
    expect(camera.position.x).toBeLessThan(-5); // his left, seen from his left
    expect(Math.abs(camera.position.z)).toBeLessThan(0.1);
    swing(rig, suit, quarter, ['ArrowLeft']);
    swing(rig, suit, 3, []);
    expect(camera.position.z).toBeLessThan(-5);
    const centre = suit.position.clone().project(camera);
    expect(Math.hypot(centre.x, centre.y)).toBeLessThan(1e-3);
    expect(rightOf(camera.quaternion).y).toBeCloseTo(0);
  });

  it('R takes it back to exactly the view it left', () => {
    const suit = hovering();
    const { camera, rig } = setup(suit);
    const before = camera.position.clone();
    swing(rig, suit, 1.4, ['ArrowRight', 'ArrowUp']);
    expect(camera.position.distanceTo(before)).toBeGreaterThan(5);
    swing(rig, suit, 4, [], ['KeyR']);
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-3);
  });

  it('stops short of overhead, and at the floor he stands on', () => {
    const suit = { ...hovering(), mode: 'Grounded' as const, position: new Vector3(TOWER.x, TOWER.height + 0.95, TOWER.z) };
    const { camera, rig } = setup(suit);
    swing(rig, suit, 5, ['ArrowUp']);
    expect(upOf(camera.quaternion).y).toBeGreaterThan(0);
    swing(rig, suit, 5, ['ArrowDown']);
    expect(camera.position.y).toBeGreaterThan(TOWER.height);
    expect(camera.position.y).toBeLessThan(suit.position.y);
    expect(camera.position.distanceTo(suit.position)).toBeGreaterThan(5);
  });

  it('holds a level side view while he loops', () => {
    const suit = flying();
    const { camera, rig } = setup(suit);
    swing(rig, suit, 90 / c.orbit.turnSpeed, ['ArrowLeft']);
    swing(rig, suit, 1, []);
    const rate = tuning.turnRate.fast * Math.PI / 180;
    const ticks = Math.round(2 * Math.PI / rate * TICK_RATE);
    suit.angularVelocity.set(rate, 0, 0);
    for (let i = 1; i <= ticks; i++) {
      suit.orientation.setFromAxisAngle(RIGHT, rate * i * TICK_DT);
      suit.velocity.copy(noseOf(suit.orientation)).multiplyScalar(tuning.speed.fast);
      swing(rig, suit, TICK_DT, []);
      expect(camera.position.x).toBeLessThan(-5);
      expect(upOf(camera.quaternion).y).toBeGreaterThan(0.9);
    }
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
    expect(camera.position.z - start.z).toBeLessThan(c.hover.distance);
    for (let i = 0; i < TICK_RATE; i++) rig.tick(suit, TICK_DT);
    rig.render(start, 1);
    expect(camera.position.z - start.z).toBeCloseTo(c.hover.distance);
  });
});
