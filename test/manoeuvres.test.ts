import { Line3, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three/webgpu';
import { afterAll, describe, expect, it } from 'vitest';
import { ChaseRig } from '../src/camera/rig';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { BoostEffects } from '../src/flight/boostEffects';
import { createCollisionWorld } from '../src/flight/collision';
import { stepSuit } from '../src/flight/controller';
import { noseOf, rightOf, upOf } from '../src/flight/math';
import { advanceMove } from '../src/flight/manoeuvres';
import { createSuitState, type SuitState } from '../src/flight/state';
import { createSuitPlaceholder } from '../src/flight/suitPlaceholder';
import { tuning } from '../src/flight/tuning';
import { suitTuning } from '../src/suit/suitTuning';
import { TOWER } from '../src/world/testWorld';

const world = await createCollisionWorld(tuning);
afterAll(() => world.free());

function flying(speed = tuning.speed.boost): SuitState {
  return {
    ...createSuitState(new Vector3(0, 2000, 0)),
    mode: 'Flight', velocity: new Vector3(0, 0, -speed),
  };
}

function tick(suit: SuitState, held: string[], pressed: string[] = []): SuitState {
  return stepSuit(suit, {
    held: new Set(held), pressed: new Set(pressed), mouseDx: 0, mouseDy: 0,
  }, tuning, world, TICK_DT);
}

describe('assisted manoeuvres', () => {
  it.each(Object.values(tuning.speed))('eases a stop from %i m/s and settles before Hover', (speed) => {
    let suit = flying(speed);
    const move = {
      kind: 'stop' as const, tick: 0, from: suit.orientation.clone(),
      velocity: suit.velocity.clone(), heading: new Quaternion(),
    };
    const count = Math.round(tuning.manoeuvres.stopDuration / TICK_DT);
    const losses: number[] = [];
    for (let i = 0; i < count; i++) {
      const previous = suit;
      suit = advanceMove(suit, { ...move, tick: i }, tuning.manoeuvres, TICK_DT);
      losses.push(previous.velocity.length() - suit.velocity.length());
      expect(suit.velocity.z).toBeLessThanOrEqual(0);
      expect(losses[i]).toBeGreaterThanOrEqual(0);
      if (i === count - 1) {
        expect(previous.orientation.angleTo(suit.orientation)).toBeLessThan(0.001);
      }
    }
    const middle = losses[Math.floor(count / 2)];
    if (middle === undefined) throw new Error('Stop must span simulation ticks');
    expect(losses[0]).toBeLessThan(middle / 10);
    expect(losses[count - 1]).toBeLessThan(middle / 10);
    expect(suit.velocity.length()).toBe(0);
    expect(suit.orientation.angleTo(move.heading)).toBeLessThan(1e-6);
    expect(suit.mode).toBe('Hover');
  });

  it.each(['KeyA', 'KeyD'])('double-tapping %s rolls once without changing the path', (key) => {
    let suit = tick(flying(), ['KeyB', key], [key]);
    for (let i = 0; i < 5; i++) suit = tick(suit, ['KeyB']);
    let reference = suit;
    for (let i = 1; i <= 36; i++) {
      const steering = ['KeyB', 'ArrowRight'];
      reference = tick(reference, steering);
      suit = i === 1 ? tick(suit, [...steering, key], [key]) : tick(suit, steering);
      expect(suit.velocity.distanceTo(reference.velocity)).toBeLessThan(1e-8);
      expect(suit.position.distanceTo(reference.position)).toBeLessThan(1e-8);
      if (i === 9) {
        const roll = rightOf(suit.orientation).dot(upOf(reference.orientation));
        expect(roll * (key === 'KeyA' ? 1 : -1)).toBeGreaterThan(0.8);
      }
      if (i === 18) expect(upOf(suit.orientation).dot(upOf(reference.orientation))).toBeCloseTo(-1);
    }
    expect(suit.manoeuvre).toBeNull();
    expect(suit.orientation.angleTo(reference.orientation)).toBeLessThan(1e-6);
  });

  it('ignores a late second tap and opposite taps', () => {
    let suit = tick(flying(), ['KeyA'], ['KeyA']);
    suit = tick(suit, []);
    suit = tick(suit, ['KeyD'], ['KeyD']);
    expect(suit.manoeuvre).toBeNull();
    for (let i = 0; i < TICK_RATE; i++) suit = tick(suit, []);
    expect(tick(suit, ['KeyD'], ['KeyD']).manoeuvre).toBeNull();
  });

  it('reverses actual velocity, nose and aim in 24 ticks without repeating on hold', () => {
    let suit = flying();
    suit.velocity.set(1, 1, -3).setLength(tuning.speed.boost);
    const initial = suit.velocity.clone();
    for (let i = 1; i <= 24; i++) {
      suit = tick(suit, ['KeyQ', 'KeyB'], i === 1 ? ['KeyQ'] : []);
      if (i === 12) expect(suit.velocity.dot(initial)).toBeCloseTo(0);
    }
    expect(suit.velocity.distanceTo(initial.negate())).toBeLessThan(1e-8);
    expect(noseOf(suit.orientation).angleTo(initial)).toBeLessThan(1e-6);
    expect(suit.aim.angleTo(initial)).toBeLessThan(1e-6);
    expect(tick(suit, ['KeyQ', 'KeyB']).manoeuvre).toBeNull();
  });

  it('interrupts the reversal on impact instead of replaying its entry velocity', () => {
    const start = flying();
    start.position.set(0, 100, TOWER.depth / 2 + 2);
    const hit = tick(start, ['KeyQ'], ['KeyQ']);
    expect(hit.mode).toBe('Impact');
    expect(hit.manoeuvre).toBeNull();
    expect(tick(hit, []).velocity.z).toBeGreaterThan(0);
  });

  it.each(Object.values(tuning.speed))('brakes on a tap and flares to Hover from %i m/s', (speed) => {
    let suit = tick(flying(speed), ['KeyS']);
    expect(suit.velocity.length()).toBeCloseTo(speed - tuning.slowing.brake * TICK_DT);
    expect(suit.manoeuvre).toBeNull();
    let peak = 0;
    for (let i = 1; i < 2 * TICK_RATE; i++) {
      suit = tick(suit, ['KeyS']);
      peak = Math.max(peak, noseOf(suit.orientation).y);
      expect(suit.velocity.z).toBeLessThanOrEqual(0);
      if (i === 29) expect(suit.mode).toBe('Flight');
    }
    expect(peak).toBeGreaterThan(0.5);
    expect(suit.mode).toBe('Hover');
    expect(suit.velocity.z).toBeCloseTo(0);
    expect(tick(tick(suit, []), ['KeyS']).velocity.z).toBeGreaterThan(0);
  });

  it.each([['KeyW', tuning.speed.cruise], ['ShiftLeft', tuning.speed.fast], ['KeyB', tuning.speed.boost]] as const)(
    'adds gravity beyond the %s target only on steep dives', (key, speed) => {
      const pitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
      let suit = flying(speed);
      suit.orientation = pitch;
      suit.aim = noseOf(pitch);
      suit.velocity.copy(suit.aim).multiplyScalar(speed);
      for (let i = 0; i < TICK_RATE; i++) suit = tick(suit, [key]);
      expect(suit.velocity.length()).toBeCloseTo(speed + tuning.dive.gravity);
      expect(tick(flying(speed), [key]).velocity.length()).toBeCloseTo(speed);
    },
  );
});

it('kicks the FOV once per Boost press, expands the ring and brightens the thruster', () => {
  const scene = new Scene();
  const mesh = createSuitPlaceholder();
  const effects = new BoostEffects(scene, mesh, tuning);
  const camera = new PerspectiveCamera();
  const start = flying(tuning.speed.fast);
  const rig = new ChaseRig(camera, tuning, start);
  rig.render(start.position, 1);
  const base = camera.fov;
  let suit = tick(start, ['KeyB']);
  effects.render(start, suit, 1);
  rig.tick(suit, TICK_DT);
  rig.render(suit.position, 1);
  expect(camera.fov).toBeGreaterThan(base + suitTuning.camera.fovKick - 1);
  const { ring, glow } = effects;
  const radius = ring.scale.x;
  const size = glow.scale.x;
  const intensity = glow.material.emissiveIntensity;
  expect(ring.visible).toBe(true);
  for (let i = 1; i <= TICK_RATE; i++) {
    const previous = suit;
    suit = tick(previous, ['KeyB']);
    effects.render(previous, suit, 1);
    rig.tick(suit, TICK_DT);
    if (i === 10) expect(ring.scale.x).toBeGreaterThan(radius);
  }
  expect(ring.visible).toBe(false);
  rig.render(suit.position, 1);
  const baseline = new PerspectiveCamera();
  new ChaseRig(baseline, tuning, { ...suit, boost: null }).render(suit.position, 1);
  expect(camera.fov).toBeCloseTo(baseline.fov);
  expect(glow.scale.x).toBeGreaterThan(size);
  expect(glow.material.emissiveIntensity).toBeGreaterThan(intensity);
  expect(tick(tick(suit, []), ['KeyB']).boost?.age).toBe(0);
});

/** Launch from the tower, roll on the outbound leg, reverse and stop past the roof. */
function flyRoute() {
  const route: [number, string[]][] = [
    [1, ['Space']], [89, []], [120, ['KeyW', 'ShiftLeft']],
    [1, ['KeyB', 'KeyD']], [5, ['KeyB']], [1, ['KeyB', 'KeyD']], [113, ['KeyB']],
    [24, ['KeyB', 'KeyQ']], [120, ['KeyB']], [80, ['KeyS']],
  ];
  const checkpoint = new Vector3(-62, TOWER.height + 18, 44);
  let suit = createSuitState(new Vector3(TOWER.x, TOWER.height, TOWER.z));
  let last: string[] = [];
  let ticks = 0;
  let arrival = Infinity;
  for (const [count, held] of route) {
    for (let i = 0; i < count; i++) {
      const start = suit.position;
      suit = tick(suit, held, held.filter(key => !last.includes(key)));
      last = held;
      ticks++;
      // At 320 m/s a tick can span the entire checkpoint.
      const nearest = new Line3(start, suit.position).closestPointToPoint(checkpoint, true, new Vector3());
      if (nearest.distanceTo(checkpoint) <= 2) arrival = Math.min(arrival, ticks * TICK_DT);
    }
  }
  return { arrival, mode: suit.mode, position: suit.position.toArray() };
}

it('bot pilot reaches the return checkpoint on time and repeats the same flight', () => {
  const first = flyRoute();
  expect(first.arrival).toBeGreaterThanOrEqual(8.1);
  expect(first.arrival).toBeLessThanOrEqual(8.5);
  expect(first.mode).toBe('Hover');
  expect(flyRoute()).toEqual(first);
});
