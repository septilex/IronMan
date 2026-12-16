import { Quaternion, Vector3 } from 'three/webgpu';
import { afterAll, describe, expect, it } from 'vitest';
import type { InputState } from '../src/core/input';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { createRandom } from '../src/core/random';
import { contactVelocity, createCollisionWorld } from '../src/flight/collision';
import { bandOf, steeringFrame, stepSuit } from '../src/flight/controller';
import {
  aimError, clampToCone, integrateOrientation, noseOf, rightOf, rotationBetween, tilt, upOf,
  valueAtSpeed,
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

const AHEAD = new Vector3(0, 0, -1);
const onRoof = (): SuitState => createSuitState(new Vector3(TOWER.x, TOWER.height, TOWER.z));
const speedOf = (s: SuitState): number => s.velocity.length();
const degrees = (radians: number): number => (radians * 180) / Math.PI;
const noseDirection = (s: SuitState): Vector3 => noseOf(s.orientation);

describe('flight maths', () => {
  it('finds the turn towards a direction, with the right signs', () => {
    const level = new Quaternion();
    expect(aimError(level, new Vector3(1, 0, 0)).turn).toBeCloseTo(-Math.PI / 2);
    expect(aimError(level, new Vector3(0, 1, 0)).pitch).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(aimError(level, new Vector3(0, 0, 1)).turn)).toBeCloseTo(Math.PI);
    expect(aimError(level, AHEAD).turn).toBeCloseTo(0);
  });

  it('integrates a body rate that rotationBetween can recover', () => {
    const from = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 1);
    const rates = new Vector3(0.3, -0.5, 0.8);
    const back = rotationBetween(from, integrateOrientation(from, rates, 1));
    expect(back.distanceTo(rates)).toBeLessThan(1e-6);
  });

  it('clamps to a cone and to a climb angle', () => {
    expect(clampToCone(new Vector3(1, 0, 0), AHEAD, 0.4).angleTo(AHEAD)).toBeCloseTo(0.4);
    expect(Math.asin(tilt(AHEAD, 2, 1).y)).toBeCloseTo(1);
    expect(Math.asin(tilt(AHEAD, -2, 1).y)).toBeCloseTo(-1);
    // Already steeper than the limit: left alone, not pulled back.
    const steep = new Vector3(0, Math.sin(1.3), -Math.cos(1.3));
    expect(tilt(steep, 0.1, 1).distanceTo(steep)).toBeLessThan(1e-9);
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

    suit = run(suit, 1, ['KeyW']);
    expect(suit.mode).toBe('Hover');
    suit = run(suit, 2, ['KeyW', 'ShiftLeft']);
    expect(suit.mode).toBe('Flight');
    suit = run(suit, 2, ['KeyS']);
    expect(suit.mode).toBe('Hover');
  });

  it('stays in Flight below hover speed while the throttle is held', () => {
    expect(run(airborne('Flight'), 0.1, ['KeyW']).mode).toBe('Flight');
  });

  it('coasts down to Hover with no keys held', () => {
    expect(run(airborne('Flight', 40), 10, []).mode).toBe('Hover');
  });

  it('lands softly on the tower roof with C, and stays there', () => {
    const start: SuitState = { ...onRoof(), mode: 'Hover' };
    start.position.y += 15;
    const modes = new Set<FlightMode>();
    let lastFallSpeed = 0;
    const suit = run(start, 8, ['KeyC'], (s) => {
      modes.add(s.mode);
      if (s.mode === 'Landing') lastFallSpeed = -s.velocity.y;
    });
    expect([...modes]).toEqual(['Hover', 'Landing', 'Grounded']);
    expect(altitudeOf(suit)).toBeCloseTo(TOWER.height);
    expect(lastFallSpeed).toBeLessThan(2.5);
  });

  it('never goes below the ground, even diving at Boost', () => {
    const dive = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
    const start = { ...airborne('Flight', 100), orientation: dive, aim: noseOf(dive) };
    let bounced = false;
    const end = run(start, 20, ['KeyB'], (s) => {
      expect(altitudeOf(s)).toBeGreaterThanOrEqual(0);
      if (s.mode === 'Impact' && s.velocity.y > 0) bounced = true;
    });
    expect(bounced).toBe(true);
    expect(end.mode).toBe('Hover');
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
      const hit = stepSuit(start, keys(['KeyB']), tuning, world, TICK_DT);
      expect(hit.mode).toBe('Impact');
      expect(hit.position.z).toBeCloseTo(wall.depth / 2 + SUIT_RADIUS + tuning.collision.skin, 2);
      expect(hit.velocity.z).toBeCloseTo(tuning.speed.boost * tuning.impact.restitution, 1);
      let suit = hit;
      for (let i = 0; i < TICK_RATE * tuning.impact.staggerTime - 1; i++) {
        suit = stepSuit(suit, keys(['KeyW', 'ShiftLeft']), tuning, world, TICK_DT);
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
    });
    expect(end.position.x).toBeGreaterThan(7);
    expect(end.position.z).toBeCloseTo(TOWER.depth / 2 + SUIT_RADIUS, 1);
  });

  it.each(['Hover', 'Flight'] as const)('auto-lands a slow descent from %s without C', (mode) => {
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
    expect(step(start, keys(['KeyC'])).mode).toBe('Hover');
    start.position.y -= 2;
    expect(step(start, keys([])).mode).toBe('Hover');
    expect(step(start, keys(['KeyC'])).mode).toBe('Landing');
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
      let suit = stepSuit(start, keys(['KeyC']), tuning, world, TICK_DT);
      expect(suit.mode).toBe(expected);
      for (let i = 0; i < 3 * TICK_RATE; i++) {
        suit = stepSuit(suit, keys(['KeyC']), tuning, world, TICK_DT);
      }
      expect(suit.mode).toBe(expected === 'Landing' ? 'Grounded' : 'Hover');
    } finally {
      world.free();
    }
  });

  it('walks on the roof and enters Hover when walking off the edge', () => {
    const start = onRoof();
    const walked = run(start, 2, ['KeyW']);
    expect(walked.mode).toBe('Grounded');
    expect(speedOf(walked)).toBeCloseTo(tuning.ground.walkSpeed);
    expect(altitudeOf(walked)).toBeCloseTo(TOWER.height);
    const end = run(walked, 12, ['KeyW']);
    expect(end.mode).toBe('Hover');
    expect(end.position.z).toBeLessThan(-TOWER.depth / 2);
  });

  it('runs with Shift, builds up to speed, and skids to a stop', () => {
    const { runSpeed, walkSpeed } = tuning.ground;
    const held = ['KeyW', 'ShiftLeft'];
    const ground = createSuitState(new Vector3(0, 0, 150));
    expect(speedOf(run(ground, 0.2, held))).toBeLessThan(runSpeed / 2);
    const running = run(ground, 2.2, held);
    expect(speedOf(running)).toBeCloseTo(runSpeed, 1);
    expect(speedOf(run(ground, 2, ['KeyS', 'ShiftLeft']))).toBeCloseTo(walkSpeed, 1);
    const stopped = run(running, 0.7, []);
    expect(speedOf(stopped)).toBe(0);
    const skid = running.position.z - stopped.position.z;
    expect(skid).toBeGreaterThan(2.5);
    expect(skid).toBeLessThan(4.5);
  });

  it('keeps forward speed through a moving touchdown and runs it out', () => {
    const start: SuitState = { ...createSuitState(new Vector3(0, 3, 150)), mode: 'Hover', velocity: new Vector3(0, 0, -8) };
    let suit = start;
    while (suit.mode !== 'Grounded') suit = step(suit, keys(['KeyC', 'KeyW']));
    expect(suit.touchdown!.speed).toBeLessThan(tuning.landing.hardSpeed);
    expect(speedOf(suit)).toBeGreaterThan(6);
    const after = run(suit, 0.4, []);
    expect(speedOf(after)).toBeGreaterThan(3);
    expect(speedOf(run(after, 1.5, []))).toBe(0);
  });

  it('lands hard from a Shift + C drop, holds, then moves; a late release softens it', () => {
    const start: SuitState = { ...createSuitState(new Vector3(0, 20, 150)), mode: 'Hover' };
    let suit = start;
    while (suit.mode !== 'Grounded') suit = step(suit, keys(['KeyC', 'ShiftLeft']));
    expect(suit.touchdown!.speed).toBeGreaterThan(15);
    expect(altitudeOf(suit)).toBeCloseTo(0);
    expect(speedOf(run(suit, tuning.landing.hardHold - 0.05, ['KeyW']))).toBe(0);
    expect(speedOf(run(suit, tuning.landing.hardHold + 0.5, ['KeyW']))).toBeGreaterThan(1);
    const hop = run(suit, 0.1, []);
    const up = step(hop, keys(['Space'], { pressed: new Set(['Space']) }));
    expect(up.mode).toBe('Takeoff');
    expect(up.touchdown).toBeNull();

    let soft = start;
    while (soft.mode !== 'Grounded') {
      soft = step(soft, keys(altitudeOf(soft) > tuning.landing.startHeight ? ['KeyC', 'ShiftLeft'] : []));
    }
    expect(soft.touchdown!.speed).toBeLessThan(tuning.landing.hardSpeed);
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
  it('moves relative to the heading, up to hover speed', () => {
    const facingRight = { ...airborne('Hover'), aim: new Vector3(1, 0, 0) };
    const suit = run(facingRight, 4, ['KeyW']);
    expect(suit.velocity.x).toBeGreaterThan(7.5);
    expect(speedOf(suit)).toBeLessThanOrEqual(8.01);
    expect(run(facingRight, 4, ['KeyD']).velocity.z).toBeGreaterThan(7.5);
  });

  it('leans into movement, then overshoots upright slightly and settles', () => {
    const moving = run(airborne('Hover'), 3, ['KeyW']);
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

describe('speed bands', () => {
  it.each([
    ['KeyW', 70, 1.6], ['ShiftLeft', 160, 2], ['KeyB', 320, 180 / 65],
  ] as const)('retains the time from rest to the new %s target', (key, target, seconds) => {
    expect(speedOf(run(airborne('Flight'), seconds / 2, [key]))).toBeCloseTo(target / 2, 0);
    expect(speedOf(run(airborne('Flight'), seconds + 0.1, [key]))).toBeCloseTo(target);
  });

  it.each([
    ['cruise', ['KeyW']],
    ['fast', ['KeyW', 'ShiftLeft']],
    ['boost', ['KeyW', 'ShiftLeft', 'KeyB']],
  ] as const)('settles at %s', (band, held) => {
    const speed = speedOf(run(airborne('Flight', 60), 6, [...held]));
    expect(speed).toBeCloseTo(tuning.speed[band]);
    expect(bandOf(speed, tuning.speed)).toBe(band);
  });

  it('brakes faster than it accelerates', () => {
    const gained = speedOf(run(airborne('Flight', 50), 1, ['KeyB'])) - 50;
    const lost = 150 - speedOf(run(airborne('Flight', 150), 1, ['KeyS']));
    expect(lost).toBeGreaterThan(gained);
  });
});

describe('steering', () => {
  it('keeps a unit quaternion through 10,000 random ticks', () => {
    const random = createRandom(7);
    const all = [
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyB', 'KeyC', 'Space', 'ShiftLeft',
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

  it('completes a clean loop while the mouse keeps pulling up', () => {
    const seconds = 360 / tuning.turnRate.cruise + 1 / tuning.steering.rateResponse;
    let lowestUp = 1;
    let sideways = 0;
    let suit = airborne('Flight', 40);
    for (let i = 0; i < seconds / TICK_DT; i++) {
      suit = step(suit, keys(['KeyW'], { mouseDy: -60 }));
      lowestUp = Math.min(lowestUp, upOf(suit.orientation).y);
      sideways = Math.max(sideways, Math.abs(suit.position.x));
    }
    expect(lowestUp).toBeLessThan(-0.99);
    expect(degrees(noseDirection(suit).angleTo(AHEAD))).toBeLessThan(10);
    expect(upOf(suit.orientation).y).toBeGreaterThan(0.98);
    expect(sideways).toBeLessThan(0.01);
  });

  it.each(['Flight', 'Hover', 'Grounded'] as const)('leaves %s alone under the arrow keys', (mode) => {
    const start = mode === 'Grounded' ? createSuitState(new Vector3()) : airborne(mode, mode === 'Flight' ? 40 : 0);
    const held = mode === 'Grounded' ? [] : ['KeyW'];
    expect(run(start, 1, [...held, 'ArrowUp', 'ArrowRight'])).toEqual(run(start, 1, held));
  });

  it('turns and banks right on D, then levels out', () => {
    const turning = run(airborne('Flight', 40), 0.8, ['KeyW', 'KeyD']);
    expect(noseDirection(turning).x).toBeGreaterThan(0.5);
    expect(rightOf(turning.orientation).y).toBeLessThan(-0.5);
    expect(Math.abs(noseDirection(turning).y)).toBeLessThan(0.01);
    expect(rightOf(run(turning, 3, ['KeyW']).orientation).y).toBeCloseTo(0, 2);
  });

  it('holds its climb angle through a turn on A', () => {
    const climb = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.5);
    const start = { ...airborne('Flight', 40), orientation: climb, aim: noseOf(climb) };
    const suit = run(start, 1.5, ['KeyW', 'KeyA']);
    expect(Math.abs(Math.asin(noseDirection(suit).y) - 0.5)).toBeLessThan(0.08);
  });

  it('flies to a mouse-aimed reticle without exceeding the turn rate', () => {
    let suit = step(airborne('Flight', 40), keys(['KeyW'], { mouseDx: 150, mouseDy: -60 }));
    const aim = suit.aim.clone();
    expect(aim.x).toBeGreaterThan(0);
    expect(aim.y).toBeGreaterThan(0);
    suit = run(suit, 3, ['KeyW'], (s) => {
      const { x, y } = s.angularVelocity;
      expect(degrees(Math.hypot(x, y))).toBeLessThanOrEqual(tuning.turnRate.cruise + 0.01);
    });
    expect(degrees(noseDirection(suit).angleTo(aim))).toBeLessThan(0.5);
    expect(degrees(suit.velocity.angleTo(aim))).toBeLessThan(1);
  });

  it('keeps the reticle within reach of the nose', () => {
    const suit = step(airborne('Flight', 40), keys(['KeyW'], { mouseDx: 500 }));
    expect(degrees(suit.aim.angleTo(AHEAD))).toBeCloseTo(tuning.steering.maxAimAngle);
  });

  it('snaps the reticle to the nose under A and D, with no bounce on release', () => {
    const turning = run(airborne('Flight', 40), 1, ['KeyW', 'KeyD'], (s) => {
      expect(s.aim.angleTo(noseDirection(s))).toBeLessThan(1e-6);
    });
    const from = noseDirection(turning);
    let furthest = 0;
    const end = run(turning, 1.5, ['KeyW'], (s) => {
      furthest = Math.max(furthest, noseDirection(s).angleTo(from));
    });
    expect(degrees(furthest - noseDirection(end).angleTo(from))).toBeLessThan(0.5);
  });

  it('still answers the mouse while D is held', () => {
    const fly = (mouseDy: number): SuitState => {
      let suit = airborne('Flight', 40);
      for (let i = 0; i < 30; i++) suit = step(suit, keys(['KeyW', 'KeyD'], { mouseDy }));
      return suit;
    };
    expect(noseDirection(fly(-5)).y).toBeGreaterThan(noseDirection(fly(0)).y + 0.1);
  });

  it('climbs with Space and dives with C, stopping short of vertical', () => {
    const limit = tuning.steering.assistMaxAngle;
    const up = run(airborne('Flight', 40), 4, ['KeyW', 'Space']);
    const down = run(airborne('Flight', 40), 4, ['KeyW', 'KeyC']);
    expect(Math.abs(degrees(Math.asin(noseDirection(up).y)) - limit)).toBeLessThan(1);
    expect(Math.abs(degrees(Math.asin(noseDirection(down).y)) + limit)).toBeLessThan(1);
  });

  it('drifts more at Boost than at Cruise for the same turn rate', () => {
    const slip = (speed: number, held: string[]): number => {
      const suit = run(airborne('Flight', speed), 1, [...held, 'KeyD']);
      const turnRate = steeringFrame(suit).angleTo(steeringFrame(step(suit, keys(held)))) / TICK_DT;
      return suit.velocity.angleTo(noseDirection(suit)) / turnRate;
    };
    expect(slip(tuning.speed.boost, ['KeyB'])).toBeGreaterThan(slip(tuning.speed.cruise, ['KeyW']) * 1.3);
  });
});
