import { LineSegments, Scene, Vector3 } from 'three/webgpu';
import { afterEach, expect, it } from 'vitest';
import type { InputState } from '../src/core/input';
import { TICK_DT } from '../src/core/loop';
import { BoostEffects } from '../src/flight/boostEffects';
import { createCollisionWorld } from '../src/flight/collision';
import { stepSuit } from '../src/flight/controller';
import { createSuitState, type SuitState } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { poseNames } from '../src/suit/poses';
import { createSuit } from '../src/suit/suit';
import { suitTuning } from '../src/suit/suitTuning';
import { TOWER } from '../src/world/testWorld';

const settings = suitTuning.animation;
const defaults = { ...settings };
const { root, animation } = createSuit();
const idle = createSuitState(new Vector3());

function controls(held: string[] = [], pressed: string[] = []): InputState {
  return { held: new Set(held), pressed: new Set(pressed), mouseDx: 0, mouseDy: 0 };
}

function advance(state: SuitState, seconds = settings.blendSeconds, input = controls()) {
  animation.tick(state, input, seconds);
  animation.render(1);
}

afterEach(() => {
  Object.assign(settings, defaults);
  root.quaternion.identity();
  root.position.setScalar(0);
  advance(idle);
  advance(idle);
});

it('blends forced poses at quarter speed and continues without a jump on interruption', () => {
  settings.slowMotion = true;
  settings.forcePose = 'Hover';
  advance(idle, 2 * settings.blendSeconds);
  expect(animation.weights.Hover).toBeCloseTo(0.5);
  const before = { ...animation.weights };
  settings.forcePose = 'Boost';
  advance(idle, 0);
  expect(animation.weights).toEqual(before);
  advance(idle, 4 * settings.blendSeconds);
  expect(animation.weights.Boost).toBe(1);
  animation.render(0);
  expect(animation.weights).toEqual(before);
});

it('selects locomotion, speed bands, braking and contact poses from flight state', () => {
  const moving = { ...idle, velocity: new Vector3(0, 0, -4) };
  advance(moving);
  expect(animation.weights.Walk).toBe(1);
  advance(moving, settings.blendSeconds, controls(['ShiftLeft']));
  expect(animation.weights.Run).toBe(1);
  for (const [band, name] of [['cruise', 'Cruise'], ['fast', 'Fast'], ['boost', 'Boost']] as const) {
    advance({ ...idle, mode: 'Flight', velocity: new Vector3(0, 0, -tuning.speed[band]) });
    expect(animation.weights[name]).toBe(1);
  }
  advance({ ...moving, mode: 'Flight', brakeTime: TICK_DT });
  expect(animation.weights.Braking).toBe(1);
  for (const [speed, name] of [[1, 'SoftLanding'], [5, 'HardLanding']] as const) {
    advance({ ...idle, mode: 'Landing', velocity: new Vector3(0, -speed, 0) });
    expect(animation.weights.Approach).toBe(1);
    advance(idle);
    expect(animation.weights[name]).toBe(1);
    advance(idle);
    expect(animation.weights.Idle).toBe(1);
  }
});

it('keeps weights convex and all joints finite and normalised over 10,000 random frames', () => {
  let seed = 863;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const direction = () => new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
  let maxError = 0;
  let minWeight = 1;
  const visited = new Set<string>();
  for (let frame = 0; frame < 10_000; frame++) {
    if (frame % 13 === 0) {
      settings.forcePose = random() < 0.3 ? 'Auto' : poseNames[Math.floor(random() * poseNames.length)]!;
    }
    const state = createSuitState(new Vector3());
    state.mode = 'Flight';
    state.velocity.copy(direction()).multiplyScalar(random() * tuning.speed.boost);
    state.orientation.setFromAxisAngle(direction(), random() * Math.PI * 2);
    root.quaternion.copy(state.orientation);
    animation.tick(state, controls(random() < 0.5 ? ['KeyW'] : ['KeyB']), TICK_DT);
    animation.render(random());
    let sum = 0;
    for (const name of poseNames) {
      const weight = animation.weights[name];
      minWeight = Math.min(minWeight, weight);
      if (weight > 0) visited.add(name);
      sum += weight;
    }
    maxError = Math.max(maxError, Math.abs(sum - 1));
    root.traverse(node => {
      if (!Number.isFinite(node.position.lengthSq())) throw new Error('Invalid position on ' + node.name);
      maxError = Math.max(maxError, Math.abs(node.quaternion.lengthSq() - 1));
    });
  }
  expect(visited).toEqual(new Set(poseNames));
  expect(minWeight).toBeGreaterThanOrEqual(0);
  expect(maxError).toBeLessThan(1e-10);
});

it('blends out velocity alignment when forcing the current pose and keeps the glow at the boots', () => {
  const flight: SuitState = { ...idle, mode: 'Flight', velocity: new Vector3(120, 0, -300) };
  root.position.set(12, 300, -400);
  root.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.37);
  advance(flight);
  const hips = root.getObjectByName('hips')!;
  const before = hips.quaternion.clone();
  settings.forcePose = 'Boost';
  advance(flight, 0);
  expect(hips.quaternion.angleTo(before)).toBeCloseTo(0);
  advance(flight);
  expect(hips.quaternion.angleTo(before)).toBeGreaterThan(0);
  const effects = new BoostEffects(new Scene(), root, tuning);
  effects.render(flight, flight, 1, animation.bootCentre);
  const left = root.getObjectByName('leftFoot emitter')!.getWorldPosition(new Vector3());
  const right = root.getObjectByName('rightFoot emitter')!.getWorldPosition(new Vector3());
  const glow = effects.glow.getWorldPosition(new Vector3());
  expect(glow.distanceTo(left.lerp(right, 0.5))).toBeLessThan(1e-6);
});

it('draws the four nozzle axes from their lenses, including mirrored limbs', () => {
  settings.thrustArrows = true;
  settings.forcePose = 'Hover';
  advance(idle);
  const arrows = root.children.find(child => child instanceof LineSegments);
  if (!(arrows instanceof LineSegments)) throw new Error('Missing thrust arrows');
  expect(arrows.visible).toBe(true);
  const positions = arrows.geometry.getAttribute('position');
  const lenses = ['leftHand', 'leftFoot', 'rightHand', 'rightFoot'];
  for (const [index, name] of lenses.entries()) {
    const lens = root.getObjectByName(name + ' emitter')!;
    const start = new Vector3().fromBufferAttribute(positions, index * 6);
    const end = new Vector3().fromBufferAttribute(positions, index * 6 + 1);
    expect(start.distanceTo(lens.getWorldPosition(new Vector3()))).toBeLessThan(1e-6);
    expect(start.distanceTo(end)).toBeCloseTo(settings.arrowLength, 6);
    expect(end.y).toBeLessThan(start.y);
  }
});

it('produces byte-identical flight states with visual animation on and off', async () => {
  const route: [number, string[]][] = [
    [1, ['Space']], [89, []], [120, ['KeyW', 'ShiftLeft']], [30, ['KeyB', 'ArrowRight']],
    [120, ['KeyB']], [24, ['KeyQ']], [60, ['KeyB']], [80, ['KeyS']],
  ];
  async function replay(enabled: boolean) {
    const world = await createCollisionWorld(tuning);
    settings.enabled = enabled;
    settings.thrustArrows = enabled;
    const frames: string[] = [];
    let state = createSuitState(new Vector3(TOWER.x, TOWER.height, TOWER.z));
    let last: string[] = [];
    try {
      for (const [ticks, held] of route) {
        for (let i = 0; i < ticks; i++) {
          const input = controls(held, held.filter(key => !last.includes(key)));
          last = held;
          state = stepSuit(state, input, tuning, world, TICK_DT);
          root.position.copy(state.position);
          root.quaternion.copy(state.orientation);
          advance(state, TICK_DT, input);
          // Preserve signed zero, which JSON normally collapses.
          frames.push(JSON.stringify(state, (_, value) => Object.is(value, -0) ? '-0' : value));
        }
      }
    } finally {
      world.free();
    }
    return new TextEncoder().encode(frames.join('\n'));
  }
  const off = await replay(false);
  const on = await replay(true);
  expect(on.byteLength).toBe(off.byteLength);
  expect(on.findIndex((byte, i) => byte !== off[i])).toBe(-1);
});
