import { MathUtils, PerspectiveCamera, type Quaternion, Vector3 } from 'three/webgpu';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ChaseRig } from '../src/camera/rig';
import { GAME_KEYS, type InputState } from '../src/core/input';
import { TICK_DT, TICK_RATE } from '../src/core/loop';
import { createCollisionWorld } from '../src/flight/collision';
import { bandOf, stepSuit } from '../src/flight/controller';
import { noseOf, upOf, WORLD_UP } from '../src/flight/math';
import { createSuitState, type FlightMode, type SuitState } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { splitJoint } from '../src/suit/jointLimits';
import { createSuit } from '../src/suit/suit';
import { suitTuning } from '../src/suit/suitTuning';
import { TOWER } from '../src/world/testWorld';

const world = await createCollisionWorld(tuning);
const open = await createCollisionWorld(tuning, []);
afterAll(() => { world.free(); open.free(); });

const { radToDeg } = MathUtils;
const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
const c = suitTuning.camera;
const { uTurn } = tuning;
const uTurnTicks = Math.round((uTurn.tuck + uTurn.turn + uTurn.recover) / TICK_DT);

function keys(held: readonly string[] = [], pressed: readonly string[] = [], mouseDx = 0, mouseDy = 0): InputState {
  return { held: new Set(held), pressed: new Set(pressed), mouseDx, mouseDy };
}
const tick = (suit: SuitState, held: readonly string[], pressed: readonly string[] = [], place = world) =>
  stepSuit(suit, keys(held, pressed), tuning, place, TICK_DT);

function airborne(mode: FlightMode, speed = 0): SuitState {
  return { ...createSuitState(new Vector3(0, 2000, 0)), mode, velocity: new Vector3(0, 0, -speed) };
}
function run(suit: SuitState, seconds: number, held: readonly string[], watch?: (s: SuitState) => void) {
  for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) {
    suit = tick(suit, held);
    watch?.(suit);
  }
  return suit;
}
/** Press S on the first tick, then hold `held`. */
function turnAbout(suit: SuitState, ticks: number, held: readonly string[], watch?: (s: SuitState, i: number) => void) {
  for (let i = 1; i <= ticks; i++) {
    suit = i === 1 ? tick(suit, [...held, 'KeyS'], ['KeyS']) : tick(suit, held);
    watch?.(suit, i);
  }
  return suit;
}
const speedOf = (s: SuitState) => s.velocity.length();
const pitchOf = (s: SuitState) => radToDeg(Math.asin(noseOf(s.orientation).y));
const ground = () => createSuitState(new Vector3(0, 0, 150));
function randoms(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe('keys', () => {
  it('listens to the new keys only, and never Ctrl', () => {
    expect([...GAME_KEYS].sort()).toEqual([
      'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyB', 'KeyD', 'KeyS', 'KeyW',
      'ShiftLeft', 'ShiftRight', 'Space',
    ]);
  });

  it.each(['KeyW', 'KeyA', 'KeyS', 'KeyD'])('starts Fast flight on %s alone, from Hover', (key) => {
    const first = tick(airborne('Hover'), [key], [key]);
    expect(first.mode).toBe('Flight');
    const suit = run(first, 5, [key]);
    expect(speedOf(suit)).toBeGreaterThan(155);
    expect(speedOf(suit)).toBeLessThanOrEqual(tuning.speed.fast + 0.01);
    expect(bandOf(speedOf(suit), tuning.speed)).toBe('fast');
  });

  it('takes as long to reach Fast as W + Shift used to, and B adds Boost on top', () => {
    expect(speedOf(run(airborne('Flight'), 1, ['KeyW']))).toBeCloseTo(80, 0);
    expect(speedOf(run(airborne('Flight'), 2.1, ['KeyW']))).toBeCloseTo(160);
    const boosted = run(airborne('Flight'), 180 / 65 + 0.1, ['KeyW', 'KeyB']);
    expect(speedOf(boosted)).toBeCloseTo(320);
    expect(speedOf(run(boosted, 5, ['KeyW']))).toBeCloseTo(160);
  });

  it('does not fly on B, Space or Shift alone', () => {
    for (const key of ['KeyB', 'Space', 'ShiftLeft']) expect(run(airborne('Hover'), 1, [key]).mode).toBe('Hover');
  });

  it('stops softly to Hover when every direction key is up, but changing keys does not brake', () => {
    const flying = airborne('Flight', 160);
    const swapped = run(run(flying, 0.1, []), 0.5, ['KeyD']);
    expect(swapped.mode).toBe('Flight');
    expect(swapped.manoeuvre).toBeNull();
    let last = 160;
    const end = run(flying, 1.2, [], s => {
      expect(speedOf(s)).toBeLessThanOrEqual(last + 0.4);
      last = speedOf(s);
    });
    expect(end.mode).toBe('Hover');
    const resumed = run(run(flying, 0.6, []), 1, ['KeyW']);
    expect(resumed.mode).toBe('Flight');
    expect(resumed.manoeuvre).toBeNull();
  });

  it('climbs and sinks on Space and either Shift while hovering', () => {
    expect(run(airborne('Hover'), 2, ['Space']).velocity.y).toBeCloseTo(tuning.hover.climbSpeed, -0.5);
    expect(run(airborne('Hover'), 2, ['ShiftRight']).velocity.y).toBeCloseTo(-tuning.hover.climbSpeed, -0.5);
  });
});

describe('steering', () => {
  it('turns at the tuned rate, right on D and left on A, and flies where he points', () => {
    const steady = run(airborne('Flight', 160), 1, ['KeyD']);
    const next = run(steady, 0.5, ['KeyD']);
    const turned = radToDeg(noseOf(steady.orientation).angleTo(noseOf(next.orientation)));
    expect(Math.abs(turned - tuning.turnRate.fast / 2)).toBeLessThan(1.5);
    expect(noseOf(run(airborne('Flight', 160), 0.5, ['KeyD']).orientation).x).toBeGreaterThan(0.3);
    expect(noseOf(run(airborne('Flight', 160), 0.5, ['KeyA']).orientation).x).toBeLessThan(-0.3);
    const out = run(next, 2.5, ['KeyW']);
    expect(radToDeg(out.velocity.angleTo(noseOf(out.orientation)))).toBeLessThan(1);
    expect(upOf(out.orientation).y).toBeGreaterThan(0.999);
  });

  it('pitches up on Space and down on Shift by itself, holds that through a turn, then levels', () => {
    const { climbAngle } = tuning.steering;
    let most = 0;
    const up = run(airborne('Flight', 160), 4, ['KeyW', 'Space'], s => { most = Math.max(most, pitchOf(s)); });
    expect(Math.abs(pitchOf(up) - climbAngle)).toBeLessThan(0.5);
    expect(most).toBeLessThan(climbAngle + 1);
    expect(up.velocity.y).toBeGreaterThan(80);
    expect(Math.abs(pitchOf(run(airborne('Flight', 160), 4, ['KeyW', 'ShiftLeft'])) + climbAngle)).toBeLessThan(0.5);
    expect(Math.abs(pitchOf(run(up, 1.5, ['KeyA', 'Space'])) - climbAngle)).toBeLessThan(3);
    expect(Math.abs(pitchOf(run(up, 4, ['KeyW'])))).toBeLessThan(0.5);
  });
});

describe('on the ground', () => {
  it('walks, then runs on W, skids to a stop, backs up on S and turns on A and D', () => {
    const { runSpeed, walkSpeed } = tuning.ground;
    expect(speedOf(run(ground(), 0.2, ['KeyW']))).toBeLessThan(walkSpeed);
    const running = run(ground(), 2.2, ['KeyW']);
    expect(speedOf(running)).toBeCloseTo(runSpeed, 1);
    expect(running.mode).toBe('Grounded');
    expect(run(ground(), 2, ['KeyS']).velocity.z).toBeCloseTo(walkSpeed, 1);
    const stopped = run(running, 0.7, []);
    expect(speedOf(stopped)).toBe(0);
    const skid = running.position.z - stopped.position.z;
    expect(skid).toBeGreaterThan(2.5);
    expect(skid).toBeLessThan(4.5);
    expect(run(ground(), 0.5, ['KeyD']).aim.x).toBeGreaterThan(0.5);
    expect(run(ground(), 0.5, ['KeyA']).aim.x).toBeLessThan(-0.5);
  });

  it('jumps on Space, and crouching on Shift keeps him where he is', () => {
    expect(tick(ground(), ['Space'], ['Space']).mode).toBe('Takeoff');
    const crouched = run(ground(), 1, ['ShiftLeft', 'KeyW']);
    expect(crouched.mode).toBe('Grounded');
    expect(speedOf(crouched)).toBe(0);
  });

  it('goes tower roof, jump, flight, stop, and down onto a roof again', () => {
    let suit = tick(createSuitState(new Vector3(TOWER.x, TOWER.height, TOWER.z)), ['Space'], ['Space']);
    suit = run(suit, 1.2, []);
    expect(suit.mode).toBe('Hover');
    const modes = new Set<FlightMode>();
    const down = run(suit, 8, ['ShiftLeft'], s => modes.add(s.mode));
    expect([...modes]).toEqual(['Hover', 'Landing', 'Grounded']);
    expect(down.position.y).toBeCloseTo(TOWER.height + 1);
    expect(run(suit, 1, ['KeyW']).mode).toBe('Flight');
  });
});

describe('u-turn', () => {
  it.each([[160, [], 0], [320, ['KeyB'], 0], [160, ['KeyA'], 0.5], [160, ['KeyD'], -0.5], [0, [], 0]] as const)(
    'turns about from %i m/s with %j held, in one smooth roll without flips', (speed, extra, climb) => {
      const start = airborne('Flight');
      start.orientation.setFromAxisAngle(X, climb);
      start.velocity.copy(noseOf(start.orientation)).multiplyScalar(speed);
      const side = extra[0] === 'KeyA' ? 1 : -1;
      let previous = start, most = 0, least = 0, lowest = 1, last = 0, steps = 0;
      const end = turnAbout(start, uTurnTicks, ['KeyW', ...extra], (s, i) => {
        expect(Math.abs(s.orientation.length() - 1)).toBeLessThan(1e-9);
        steps = Math.max(steps, radToDeg(previous.orientation.angleTo(s.orientation)));
        const move = s.manoeuvre;
        expect(move !== null).toBe(i < uTurnTicks);
        if (move?.kind === 'u-turn') {
          expect(Math.abs(radToDeg(last - move.roll))).toBeLessThan(20);
          last = move.roll;
          most = Math.max(most, last * side);
          least = Math.min(least, last * side);
        }
        lowest = Math.min(lowest, upOf(s.orientation).y);
        previous = s;
      });
      expect(steps).toBeLessThan(20);
      expect(least).toBeLessThan(-0.1); // leans away first
      expect(most).toBeGreaterThan(2 * Math.PI); // carries past
      expect(lowest).toBeLessThan(-0.9); // right over
      expect(noseOf(end.orientation).angleTo(Z)).toBeLessThan(0.01);
      expect(end.velocity.angleTo(Z)).toBeLessThan(0.01);
      expect(upOf(end.orientation).y).toBeGreaterThan(0.99);
      if (speed) expect(speedOf(end)).toBeCloseTo(speed);
      // Steering picks up from exactly there.
      expect(tick(end, ['KeyW']).orientation.angleTo(end.orientation)).toBeLessThan(0.06);
    });

  it('does not repeat while S is held, waits out the cooldown, then turns again', () => {
    let suit = turnAbout(airborne('Flight', 160), uTurnTicks, ['KeyS']);
    const heading = noseOf(suit.orientation);
    expect(tick(suit, ['KeyS'], ['KeyS']).manoeuvre).toBeNull();
    for (let i = 0; i < Math.round(uTurn.cooldown * TICK_RATE) + 1; i++) {
      suit = tick(suit, ['KeyS']);
      expect(suit.manoeuvre).toBeNull();
    }
    expect(noseOf(suit.orientation).angleTo(heading)).toBeLessThan(0.02);
    suit = turnAbout(suit, uTurnTicks, ['KeyW']);
    expect(noseOf(suit.orientation).angleTo(heading)).toBeGreaterThan(3.1);
  });

  it('takes over from a barrel roll and from a stop without a jump', () => {
    const jump = (from: SuitState) => radToDeg(from.orientation.angleTo(turnAbout(from, 1, ['KeyW']).orientation));
    let rolling = tick(airborne('Flight', 160), ['KeyD'], ['KeyD']);
    rolling = tick(tick(rolling, ['KeyW']), ['KeyD'], ['KeyD']);
    rolling = run(rolling, 0.25, ['KeyD']);
    expect(rolling.manoeuvre?.kind).toBe('roll');
    expect(jump(rolling)).toBeLessThan(20);
    const stopping = run(airborne('Flight', 160), 0.5, []);
    expect(stopping.manoeuvre?.kind).toBe('stop');
    expect(jump(stopping)).toBeLessThan(20);
  });

  it('gives way to a wall instead of flying through it', () => {
    const start = airborne('Flight', 320);
    start.position.set(0, 100, TOWER.depth / 2 + 2);
    const hit = turnAbout(start, 1, ['KeyB']);
    expect(hit.mode).toBe('Impact');
    expect(hit.manoeuvre).toBeNull();
  });

  it('keeps the camera upright and following smoothly, and ends behind him', () => {
    const start = airborne('Flight', 160);
    const camera = new PerspectiveCamera();
    const rig = new ChaseRig(camera, tuning, start);
    rig.render(start.position, 1);
    let previous = camera.quaternion.clone(), fastest = 0;
    const suit = turnAbout(start, uTurnTicks + 45, ['KeyW'], s => {
      rig.tick(s, TICK_DT, 0, keys());
      rig.render(s.position, 1);
      fastest = Math.max(fastest, radToDeg(previous.angleTo(camera.quaternion)));
      expect(upOf(camera.quaternion).y).toBeGreaterThan(0.95);
      previous = camera.quaternion.clone();
    });
    expect(fastest).toBeLessThan(8);
    const offset = camera.position.clone().sub(suit.position).setY(0).normalize();
    expect(offset.angleTo(noseOf(suit.orientation).setY(0).negate())).toBeLessThan(0.05);
  });
});

describe('camera', () => {
  function setup(suit: SuitState) {
    const camera = new PerspectiveCamera();
    const rig = new ChaseRig(camera, tuning, suit);
    rig.render(suit.position, 1);
    const swing = (seconds: number, input: InputState) => {
      for (let i = 0; i < Math.round(seconds * TICK_RATE); i++) rig.tick(suit, TICK_DT, 0, input);
      rig.render(suit.position, 1);
    };
    return { camera, rig, swing };
  }

  it.each([
    ['arrows', keys(['ArrowRight', 'ArrowUp'])],
    ['mouse', keys([], [], 2 / tuning.controls.mouseSensitivity, -1)],
  ] as const)('waits, then eases back behind him once the %s stop', (_, input) => {
    const suit = airborne('Flight', 160);
    const { camera, swing } = setup(suit);
    const before = camera.position.clone();
    const away = () => camera.position.distanceTo(before);
    swing(1, input);
    swing(c.orbit.returnDelay, keys());
    const held = away();
    expect(camera.position.x).toBeGreaterThan(1); // seen from his right
    swing(c.orbit.returnSeconds / 2, keys());
    expect(away()).toBeLessThan(held);
    expect(away()).toBeGreaterThan(1);
    swing(c.orbit.returnSeconds / 2 + 0.5, keys());
    expect(away()).toBeLessThan(0.1);
  });

  it('ignores the mouse when mouseLook is off', () => {
    const suit = airborne('Hover');
    const { camera, swing } = setup(suit);
    const before = camera.position.clone();
    tuning.controls.mouseLook = false;
    try { swing(0.5, keys([], [], 50, 50)); } finally { tuning.controls.mouseLook = true; }
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-9);
  });

  it.each([['KeyA', 1], ['KeyD', -1]] as const)('swings out about 25 degrees in a turn on %s, then comes back', (key, side) => {
    let suit = airborne('Flight', 160);
    const camera = new PerspectiveCamera();
    const rig = new ChaseRig(camera, tuning, suit);
    const fly = (seconds: number, held: string[]) => {
      suit = run(suit, seconds, held, s => rig.tick(s, TICK_DT, 0, keys()));
      rig.render(suit.position, 1);
      const behind = noseOf(suit.orientation).setY(0).negate();
      const offset = camera.position.clone().sub(suit.position).setY(0);
      return radToDeg(Math.atan2(new Vector3().crossVectors(behind, offset).dot(WORLD_UP), behind.dot(offset)));
    };
    expect(Math.abs(fly(2, [key]) + side * c.turnSwing)).toBeLessThan(3);
    expect(Math.abs(fly(1.8, ['KeyW']))).toBeLessThan(0.5);
  });
});

describe('body', () => {
  const { root, animation } = createSuit();
  const names = ['spine', 'neck', 'head', ...['left', 'right'].flatMap(side =>
    ['UpperArm', 'Elbow', 'Forearm', 'Hand', 'Thigh', 'Shin', 'Foot'].map(part => side + part))];
  const bones = names.map(name => root.getObjectByName(name)!);
  function pose(state: SuitState, input: InputState) {
    root.position.copy(state.position);
    root.quaternion.copy(state.orientation);
    animation.tick(state, input, TICK_DT);
    animation.render(1);
  }
  const limited = () => [...animation.limits.hits].map(node => node.name).join(', ');
  beforeEach(() => { for (let i = 0; i < 90; i++) pose(ground(), keys()); });

  it('crouches on Shift with both feet flat on the ground', () => {
    for (let i = 0; i < 60; i++) pose(ground(), keys(['ShiftLeft']));
    root.updateMatrixWorld(true);
    expect(limited()).toBe('');
    expect(animation.weights.Crouch).toBe(1);
    const v = new Vector3();
    expect(root.getObjectByName('head')!.getWorldPosition(v).y).toBeLessThan(1.5);
    for (const side of ['left', 'right']) {
      const foot = root.getObjectByName(side + 'Foot')!;
      for (const z of [-125, 60]) expect(Math.abs(foot.localToWorld(v.set(0, -105, z)).y)).toBeLessThan(0.03);
    }
  });

  it('curls up in a U-turn, opens out past straight and settles, with no snap or limit', () => {
    let state = airborne('Flight', 160);
    const bend = (part: string) => splitJoint(root.getObjectByName(part)!.quaternion, new Vector3()).x;
    let previous: Quaternion[] = [], snap = 0, straight = 0, arm = 0, warnings = '';
    const knees: number[] = [], arms: number[] = [];
    for (let i = -60; i < 150; i++) {
      const input = i ? keys(['KeyW']) : keys(['KeyW', 'KeyS'], ['KeyS']);
      state = stepSuit(state, input, tuning, open, TICK_DT);
      pose(state, input);
      if (limited()) warnings ||= i + ' ' + limited();
      if (i > 0) bones.forEach((bone, k) => { snap = Math.max(snap, radToDeg(previous[k]!.angleTo(bone.quaternion))); });
      previous = bones.map(bone => bone.quaternion.clone());
      const [knee, reach] = [-bend('leftShin'), bend('leftUpperArm')];
      if (i < 0) [straight, arm] = [knee, reach];
      else { knees.push(knee); arms.push(reach); }
    }
    expect(warnings).toBe('');
    expect(Math.max(...knees)).toBeGreaterThan(95);
    expect(Math.min(...arms)).toBeLessThan(arm - 1);
    expect(knees.at(-1)).toBeCloseTo(straight, 1);
    expect(snap).toBeLessThan(20);
  });

  it('stays inside every joint limit over 10,000 random ticks of the new keys', () => {
    const random = randoms(2209);
    let state: SuitState = { ...createSuitState(new Vector3(0, 400, 0)), mode: 'Hover' };
    let held: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const last = held;
      if (random() < 0.05) {
        held = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyB', 'Space', 'ShiftLeft'].filter(() => random() < 0.35);
      }
      const input = keys(held, held.filter(key => !last.includes(key)));
      state = stepSuit(state, input, tuning, open, TICK_DT);
      pose(state, input);
      seen.add(state.manoeuvre?.kind ?? state.mode);
      if (limited()) throw new Error('Limit at ' + i + ' ' + state.mode + ' ' + state.manoeuvre?.kind + ' ' + limited());
    }
    for (const kind of ['u-turn', 'stop', 'Flight', 'Hover']) expect(seen).toContain(kind);
  });
});
