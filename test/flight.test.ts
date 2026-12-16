import { Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { InputState } from '../src/core/input';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { createRandom } from '../src/core/random';
import { bandOf, steeringFrame, stepSuit } from '../src/flight/controller';
import {
  aimError, clampToCone, integrateOrientation, noseOf, rightOf, rotationBetween, tilt, upOf,
  valueAtSpeed,
} from '../src/flight/math';
import { altitudeOf, createSuitState, type FlightMode, type SuitState } from '../src/flight/state';
import { tuning, type Tuning } from '../src/flight/tuning';
import { surfaceBelow, TOWER } from '../src/world/testWorld';

function keys(held: string[], extra: Partial<InputState> = {}): InputState {
  return { held: new Set(held), pressed: new Set(), mouseDx: 0, mouseDy: 0, ...extra };
}

function step(suit: SuitState, input: InputState, t: Tuning = tuning): SuitState {
  return stepSuit(suit, input, t, surfaceBelow, TICK_DT);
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
    const end = run(start, 20, ['KeyB'], (s) => expect(altitudeOf(s)).toBeGreaterThanOrEqual(0));
    expect(altitudeOf(end)).toBeCloseTo(0);
  });

  it('recovers from Impact', () => {
    expect(run(airborne('Impact', 20), 1, []).mode).toBe('Hover');
  });

  it('does not change the state it is given', () => {
    const before = airborne('Flight', 40);
    const copy = structuredClone(before);
    step(before, keys(['KeyB', 'ArrowUp', 'KeyD'], { mouseDx: 30 }));
    expect(structuredClone(before)).toEqual(copy);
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
  it('reaches 170–180 m/s after 3 s of Boost from rest', () => {
    const speed = speedOf(run(airborne('Flight'), 3, ['KeyB']));
    expect(speed).toBeGreaterThanOrEqual(170);
    expect(speed).toBeLessThanOrEqual(180.001);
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

  it('completes a clean loop with the pitch key held', () => {
    const seconds = 360 / tuning.turnRate.cruise + 1 / tuning.steering.rateResponse;
    let lowestUp = 1;
    let sideways = 0;
    const suit = run(airborne('Flight', 40), seconds, ['KeyW', 'ArrowUp'], (s) => {
      lowestUp = Math.min(lowestUp, upOf(s.orientation).y);
      sideways = Math.max(sideways, Math.abs(s.position.x));
    });
    expect(lowestUp).toBeLessThan(-0.99);
    expect(degrees(noseDirection(suit).angleTo(AHEAD))).toBeLessThan(10);
    expect(upOf(suit.orientation).y).toBeGreaterThan(0.98);
    expect(sideways).toBeLessThan(0.01);
  });

  it('pitches up on Up arrow, or down with invertPitch', () => {
    const held = ['KeyW', 'ArrowUp'];
    const inverted = { ...tuning, controls: { ...tuning.controls, invertPitch: true } };
    const normal = run(airborne('Flight', 40), 0.5, held);
    const flipped = run(airborne('Flight', 40), 0.5, held, undefined, inverted);
    expect(noseDirection(normal).y).toBeGreaterThan(0.3);
    expect(noseDirection(flipped).y).toBeLessThan(-0.3);
  });

  it('turns and banks right on Right arrow, then levels out', () => {
    const turning = run(airborne('Flight', 40), 0.8, ['KeyW', 'ArrowRight']);
    expect(noseDirection(turning).x).toBeGreaterThan(0.5);
    expect(rightOf(turning.orientation).y).toBeLessThan(-0.5);
    expect(Math.abs(noseDirection(turning).y)).toBeLessThan(0.01);
    expect(rightOf(run(turning, 3, ['KeyW']).orientation).y).toBeCloseTo(0, 2);
  });

  it('holds its climb angle through an arrow-key turn', () => {
    const climb = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.5);
    const start = { ...airborne('Flight', 40), orientation: climb, aim: noseOf(climb) };
    const suit = run(start, 1.5, ['KeyW', 'ArrowLeft']);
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

  it('snaps the reticle to the nose under arrow keys, with no bounce on release', () => {
    const turning = run(airborne('Flight', 40), 1, ['KeyW', 'ArrowRight'], (s) => {
      expect(s.aim.angleTo(noseDirection(s))).toBeLessThan(1e-6);
    });
    const from = noseDirection(turning);
    let furthest = 0;
    const end = run(turning, 1.5, ['KeyW'], (s) => {
      furthest = Math.max(furthest, noseDirection(s).angleTo(from));
    });
    expect(degrees(furthest - noseDirection(end).angleTo(from))).toBeLessThan(0.5);
  });

  it('still answers the mouse while arrows are held', () => {
    const fly = (mouseDy: number): SuitState => {
      let suit = airborne('Flight', 40);
      for (let i = 0; i < 30; i++) suit = step(suit, keys(['KeyW', 'ArrowRight'], { mouseDy }));
      return suit;
    };
    expect(noseDirection(fly(-5)).y).toBeGreaterThan(noseDirection(fly(0)).y + 0.1);
  });

  it('rolls right on D without changing the flight path', () => {
    const suit = run(airborne('Flight', 40), 0.4, ['KeyW', 'KeyD']);
    expect(rightOf(suit.orientation).y).toBeLessThan(-0.5);
    expect(degrees(suit.velocity.angleTo(AHEAD))).toBeLessThan(0.1);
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
      const suit = run(airborne('Flight', speed), 1, [...held, 'ArrowRight']);
      const turnRate = steeringFrame(suit).angleTo(steeringFrame(step(suit, keys(held)))) / TICK_DT;
      return suit.velocity.angleTo(noseDirection(suit)) / turnRate;
    };
    expect(slip(180, ['KeyB'])).toBeGreaterThan(slip(40, ['KeyW']) * 1.3);
  });
});
