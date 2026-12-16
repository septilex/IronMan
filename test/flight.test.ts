import { Quaternion, Vector3 } from 'three/webgpu';
import { afterAll, describe, expect, it } from 'vitest';
import type { InputState } from '../src/core/input';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { createRandom } from '../src/core/random';
import { contactVelocity, createCollisionWorld } from '../src/flight/collision';
import { steeringFrame, stepSuit } from '../src/flight/controller';
import {
  integrateOrientation, noseOf, rightOf, rotationBetween, upOf, valueAtSpeed,
} from '../src/flight/math';
import { altitudeOf, createSuitState, SUIT_RADIUS, type FlightMode, type SuitState } from '../src/flight/state';
import { tuning, type Tuning } from '../src/flight/tuning';
import { TOWER } from '../src/world/testWorld';

const collisions = await createCollisionWorld(tuning);
afterAll(() => collisions.free());

function keys(held: string[], extra: Partial<InputState> = {}): InputState {
  return { held: new Set(held), pressed: new Set(), mouseDx: 0, mouseDy: 0, ...extra };
}

function step(suit: SuitState, input: InputState, t: Tuning = tuning): SuitState {
  return stepSuit(suit, input, t, collisions, TICK_DT);
}

/** Holds the same input for a while. `watch` sees every tick. */
function run(
  suit: SuitState,
  seconds: number,
  held: string[],
  watch?: (s: SuitState) => void,
  t: Tuning = tuning,
): SuitState {
  const input = keys(held);
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    suit = step(suit, input, t);
    watch?.(suit);
  }
  return suit;
}

/** High above the world, heading -Z. */
function airborne(mode: FlightMode, speed = 0): SuitState {
  return { ...createSuitState(new Vector3(0, 2000, 0)), mode, velocity: new Vector3(0, 0, -speed) };
}

/** The version 8 hover drift, kept behind a switch. */
const strafing: Tuning = { ...tuning, controls: { ...tuning.controls, strafe: true } };
const AHEAD = new Vector3(0, 0, -1);
const onRoof = (): SuitState => createSuitState(new Vector3(TOWER.x, TOWER.height, TOWER.z));
const speedOf = (s: SuitState): number => s.velocity.length();
const noseDirection = (s: SuitState): Vector3 => noseOf(s.orientation);

describe('flight maths', () => {
  it('integrates a body rate that rotationBetween can recover', () => {
    const from = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 1);
    const rates = new Vector3(0.3, -0.5, 0.8);
    const back = rotationBetween(from, integrateOrientation(from, rates, 1));
    expect(back.distanceTo(rates)).toBeLessThan(1e-6);
  });

  it('blends band values by speed', () => {
    const { speed, grip } = tuning;
    expect(valueAtSpeed(0, speed, grip)).toBe(grip.cruise);
    expect(valueAtSpeed(speed.fast, speed, grip)).toBeCloseTo(grip.fast);
    expect(valueAtSpeed(999, speed, grip)).toBe(grip.boost);
    const between = (speed.cruise + speed.fast) / 2;
    expect(valueAtSpeed(between, speed, grip)).toBeCloseTo((grip.cruise + grip.fast) / 2);
  });
});

describe('states', () => {
  it('goes roof → Takeoff → Hover → Flight → Hover', () => {
    let suit = step(onRoof(), keys(['Space'], { pressed: new Set(['Space']) }));
    expect(suit.mode).toBe('Takeoff');
    suit = run(suit, 1.5, []);
    expect(suit.mode).toBe('Hover');
    expect(altitudeOf(suit)).toBeGreaterThan(TOWER.height + 3);

    suit = run(suit, 2, ['KeyW']);
    expect(suit.mode).toBe('Flight');
    suit = run(suit, 2, []);
    expect(suit.mode).toBe('Hover');
  });

  it('stays in Flight below hover speed while the throttle is held', () => {
    expect(run(airborne('Flight'), 0.1, ['KeyW']).mode).toBe('Flight');
  });

  it('lands softly on the tower roof with Shift, and stays there', () => {
    const start: SuitState = { ...onRoof(), mode: 'Hover' };
    start.position.y += 15;
    const modes = new Set<FlightMode>();
    let lastFallSpeed = 0;
    const suit = run(start, 8, ['ShiftLeft'], (s) => {
      modes.add(s.mode);
      if (s.mode === 'Landing') lastFallSpeed = -s.velocity.y;
    });
    expect([...modes]).toEqual(['Hover', 'Landing', 'Grounded']);
    expect(altitudeOf(suit)).toBeCloseTo(TOWER.height);
    expect(lastFallSpeed).toBeLessThan(2.5);
  });

  it('never goes below the ground, even flown straight into it at Boost', () => {
    const dive = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    const start = { ...airborne('Flight', 100), orientation: dive, aim: noseOf(dive) };
    start.position.y = 60;
    let bounced = false;
    const end = run(start, 20, ['KeyW', 'KeyB'], (s) => {
      expect(altitudeOf(s)).toBeGreaterThanOrEqual(0);
      if (s.mode === 'Impact' && s.velocity.y > 0) bounced = true;
    });
    expect(bounced).toBe(true);
    expect(end.mode).toBe('Flight');
  });

  it('recovers from Impact', () => {
    expect(run(airborne('Impact', 20), 1, []).mode).toBe('Hover');
  });

  it('does not change the state it is given', () => {
    const before = airborne('Flight', 40);
    const copy = structuredClone(before);
    step(before, keys(['KeyB', 'Space', 'KeyD'], { mouseDx: 30 }));
    expect(structuredClone(before)).toEqual(copy);
  });
});

describe('collision and landing', () => {
  it('stops a Boost sweep at the first thin wall and staggers before returning to Hover', async () => {
    const wall = { x: 0, z: 0, width: 10, height: 10, depth: 0.1 };
    const world = await createCollisionWorld(tuning, [wall, { ...wall, z: -1 }]);
    try {
      const start = airborne('Flight', tuning.speed.boost);
      start.position.set(0, 5, 1);
      const hit = stepSuit(start, keys(['KeyW', 'KeyB']), tuning, world, TICK_DT);
      expect(hit.mode).toBe('Impact');
      expect(hit.position.z).toBeCloseTo(wall.depth / 2 + SUIT_RADIUS + tuning.collision.skin, 2);
      expect(hit.velocity.z).toBeCloseTo(tuning.speed.boost * tuning.impact.restitution, 1);
      let suit = hit;
      for (let i = 0; i < TICK_RATE * tuning.impact.staggerTime - 1; i++) {
        suit = stepSuit(suit, keys(['KeyW']), tuning, world, TICK_DT);
        expect(suit.mode).toBe('Impact');
      }
      expect(suit.position.z).toBeGreaterThan(hit.position.z);
      for (let i = 0; i < 3; i++) suit = stepSuit(suit, keys([]), tuning, world, TICK_DT);
      expect(suit.mode).toBe('Hover');
    } finally {
      world.free();
    }
  });

  it('slides on glancing hits and bounces on hard inward hits only', () => {
    const normal = new Vector3(0, 0, 1);
    const graze = contactVelocity(new Vector3(100, 1, -24), normal, tuning.impact);
    expect(graze.hard).toBe(false);
    expect(graze.velocity).toEqual(new Vector3(100, 1, 0));
    const hit = contactVelocity(new Vector3(10, 0, -26), normal, tuning.impact);
    expect(hit.hard).toBe(true);
    expect(hit.velocity.x).toBe(10);
    expect(hit.velocity.z).toBeGreaterThan(0);
  });

  it('keeps sliding along the tower under continuous diagonal input', () => {
    const start = createSuitState(new Vector3(0, 40, TOWER.depth / 2 + 1));
    const end = run({ ...start, mode: 'Hover' }, 2, ['KeyW', 'KeyD'], (s) => {
      expect(s.mode).toBe('Hover');
      expect(s.position.z).toBeGreaterThanOrEqual(TOWER.depth / 2 + SUIT_RADIUS - 0.001);
    }, strafing);
    expect(end.position.x).toBeGreaterThan(7);
    expect(end.position.z).toBeCloseTo(TOWER.depth / 2 + SUIT_RADIUS, 1);
  });

  it.each(['Hover', 'Flight'] as const)('auto-lands a slow descent from %s without Shift', (mode) => {
    const start = onRoof();
    start.mode = mode;
    start.position.y += tuning.landing.startHeight;
    start.velocity.y = -2;
    const landing = step(start, keys([]));
    expect(landing.mode).toBe('Landing');
    expect(step(landing, keys(['Space'])).mode).toBe('Hover');
    const end = run(landing, 5, []);
    expect(end.mode).toBe('Grounded');
    expect(altitudeOf(end)).toBeCloseTo(TOWER.height);
  });

  it('allows manual landing from stationary Hover only within reach', () => {
    const start: SuitState = { ...onRoof(), mode: 'Hover' };
    start.position.y += tuning.landing.startHeight + 1;
    expect(step(start, keys(['ShiftLeft'])).mode).toBe('Hover');
    start.position.y -= 2;
    expect(step(start, keys([])).mode).toBe('Hover');
    expect(step(start, keys(['ShiftLeft'])).mode).toBe('Landing');
  });

  it.each([20, 40])('checks the ray normal on a %i degree roof for both landing modes', async (angle) => {
    const radians = angle * Math.PI / 180;
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), radians);
    const roof = { x: 0, z: 0, width: 40, height: 10, depth: 40, rotation };
    const world = await createCollisionWorld(tuning, [roof]);
    try {
      const top = roof.height / 2 * (1 + 1 / Math.cos(radians));
      const start = airborne('Hover');
      start.position.set(0, top + 4, 0);
      start.velocity.y = -1;
      const expected = angle < tuning.landing.maxSlope ? 'Landing' : 'Hover';
      expect(stepSuit(start, keys([]), tuning, world, TICK_DT).mode).toBe(expected);
      start.velocity.y = 0;
      let suit = stepSuit(start, keys(['ShiftLeft']), tuning, world, TICK_DT);
      expect(suit.mode).toBe(expected);
      for (let i = 0; i < 3 * TICK_RATE; i++) {
        suit = stepSuit(suit, keys(['ShiftLeft']), tuning, world, TICK_DT);
      }
      expect(suit.mode).toBe(expected === 'Landing' ? 'Grounded' : 'Hover');
    } finally {
      world.free();
    }
  });

  it('runs off the edge of the roof and straight into Flight', () => {
    let fell = false;
    const start = onRoof();
    const walked = run(start, 0.8, ['KeyW']);
    expect(walked.mode).toBe('Grounded');
    expect(speedOf(walked)).toBeGreaterThan(tuning.ground.walkSpeed);
    expect(altitudeOf(walked)).toBeCloseTo(TOWER.height);
    const end = run(walked, 6, ['KeyW'], (s) => { if (s.mode === 'Hover') fell = true; });
    expect(fell).toBe(true);
    expect(end.mode).toBe('Flight');
    expect(end.position.z).toBeLessThan(-TOWER.depth / 2);
  });

  it('keeps forward speed through a moving touchdown and runs it out', () => {
    const start: SuitState = { ...createSuitState(new Vector3(0, 0.6, 150)), mode: 'Hover', velocity: new Vector3(0, -3, -9) };
    let suit = start;
    while (suit.mode !== 'Grounded') suit = step(suit, keys(['ShiftLeft']));
    expect(suit.touchdown!.speed).toBeLessThan(tuning.landing.hardSpeed);
    expect(speedOf(suit)).toBeGreaterThan(4);
    const after = run(suit, 0.2, []);
    expect(speedOf(after)).toBeGreaterThan(2);
    expect(speedOf(run(after, 1.5, []))).toBe(0);
  });

  it('lands a steep dive out of Flight, but still slides when skimming and bounces off walls', () => {
    const flying = (velocity: Vector3): SuitState => {
      const orientation = new Quaternion().setFromUnitVectors(AHEAD, velocity.clone().normalize());
      return { ...createSuitState(new Vector3(0, 1, 150)), mode: 'Flight', velocity, orientation, aim: noseOf(orientation) };
    };
    const contact = (velocity: Vector3) => {
      let suit = flying(velocity);
      for (let i = 0; i < 60 && suit.mode === 'Flight' && altitudeOf(suit) > 0.02; i++) suit = step(suit, keys(['KeyW']));
      return suit;
    };
    const dive = contact(new Vector3(0, -50, -20));
    expect(dive.mode).toBe('Grounded');
    expect(dive.touchdown!.speed).toBeGreaterThan(40);
    expect(speedOf(dive)).toBeLessThanOrEqual(tuning.landing.keepSpeed);
    expect(contact(new Vector3(0, -5, -60)).mode).toBe('Flight');
    const wall = run({ ...flying(new Vector3(0, 0, -70)), position: new Vector3(0, 50, 25) }, 0.2, ['KeyW']);
    expect(wall.mode).toBe('Impact');
  });

  it('blocks grounded walking at a wall', () => {
    const start = createSuitState(new Vector3(0, 0, TOWER.depth / 2 + 2));
    const end = run(start, 2, ['KeyW']);
    expect(end.mode).toBe('Grounded');
    expect(end.position.z).toBeCloseTo(TOWER.depth / 2 + SUIT_RADIUS, 1);
  });
});

describe('hover', () => {
  it('leans into movement, then overshoots upright slightly and settles', () => {
    const moving = run(airborne('Hover'), 3, ['KeyW'], undefined, strafing);
    expect(noseDirection(moving).y).toBeLessThan(-0.25);

    let highestNose = -1;
    const rested = run(moving, 5, [], (s) => {
      highestNose = Math.max(highestNose, noseDirection(s).y);
    });
    expect(highestNose).toBeGreaterThan(0.02);
    expect(upOf(rested.orientation).y).toBeGreaterThan(0.999);
  });

  it('rights itself after entering Hover inverted', () => {
    const inverted = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
    const suit = run({ ...airborne('Hover'), orientation: inverted }, 4, []);
    expect(upOf(suit.orientation).y).toBeGreaterThan(0.99);
  });
});

describe('steering', () => {
  it('keeps a unit quaternion through 10,000 random ticks', () => {
    const random = createRandom(7);
    const all = [
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyB', 'Space', 'ShiftLeft',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    ];
    const seen = new Set<FlightMode>();
    let suit = onRoof();
    let held: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      if (i % 20 === 0) held = all.filter(() => random() < 0.3);
      const mouseDx = (random() - 0.5) * 200;
      const mouseDy = (random() - 0.5) * 200;
      suit = step(suit, keys(held, { mouseDx, mouseDy, pressed: new Set(held) }));
      seen.add(suit.mode);
      expect(Math.abs(suit.orientation.length() - 1)).toBeLessThan(1e-9);
      expect(Math.abs(suit.aim.length() - 1)).toBeLessThan(1e-9);
      expect(Number.isFinite(suit.position.length() + speedOf(suit))).toBe(true);
    }
    expect(seen).toContain('Flight');
    expect(seen).toContain('Hover');
  });

  it.each(['Flight', 'Hover', 'Grounded'] as const)('leaves %s alone under the arrow keys and the mouse', (mode) => {
    const start = mode === 'Grounded' ? createSuitState(new Vector3()) : airborne(mode, mode === 'Flight' ? 40 : 0);
    const held = mode === 'Grounded' ? [] : ['KeyW'];
    let looking = start;
    for (let i = 0; i < TICK_RATE; i++) {
      looking = step(looking, keys([...held, 'ArrowUp', 'ArrowRight'], { mouseDx: 40, mouseDy: -25 }));
    }
    expect(looking).toEqual(run(start, 1, held));
  });

  it('turns and banks right on D, then levels out', () => {
    const turning = run(airborne('Flight', 40), 0.8, ['KeyW', 'KeyD']);
    expect(noseDirection(turning).x).toBeGreaterThan(0.5);
    expect(rightOf(turning.orientation).y).toBeLessThan(-0.5);
    expect(Math.abs(noseDirection(turning).y)).toBeLessThan(0.01);
    expect(rightOf(run(turning, 3, ['KeyW']).orientation).y).toBeCloseTo(0, 2);
  });

  it('drifts more at Boost than at Fast for the same turn rate', () => {
    const slip = (speed: number, held: string[]): number => {
      const suit = run(airborne('Flight', speed), 1, [...held, 'KeyD']);
      const turnRate = steeringFrame(suit).angleTo(steeringFrame(step(suit, keys([...held, 'KeyD'])))) / TICK_DT;
      return suit.velocity.angleTo(noseDirection(suit)) / turnRate;
    };
    expect(slip(tuning.speed.boost, ['KeyW', 'KeyB'])).toBeGreaterThan(slip(tuning.speed.fast, ['KeyW']) * 1.3);
  });
});
