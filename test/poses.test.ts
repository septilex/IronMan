import { LineSegments, MathUtils, Mesh, MeshBasicMaterial, Quaternion, Scene, Vector3 } from 'three/webgpu';
import { afterEach, expect, it } from 'vitest';
import type { InputState } from '../src/core/input';
import { TICK_DT } from '../src/core/loop';
import { BoostEffects } from '../src/flight/boostEffects';
import { createCollisionWorld } from '../src/flight/collision';
import { stepSuit } from '../src/flight/controller';
import { createSuitState, type SuitState } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { poseNames } from '../src/suit/poses';
import { setJoint, splitJoint } from '../src/suit/jointLimits';
import { createSuit } from '../src/suit/suit';
import { suitTuning } from '../src/suit/suitTuning';
import { TOWER } from '../src/world/testWorld';

const settings = suitTuning.animation;
const defaults = { ...settings };
const { root, animation, stats } = createSuit();
const idle = createSuitState(new Vector3());
/** The version 8 drift, kept behind a switch along with its poses. */
const strafing = { ...tuning, controls: { ...tuning.controls, strafe: true } };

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

it('reproduces the starting hover angles with balance and motion off', () => {
  const { balance, motion } = suitTuning.poses.staticHover;
  const strength = balance.strength, enabled = motion.enabled;
  const angles = (name: string, tip?: string) => {
    const q = root.getObjectByName(name)!.quaternion.clone();
    if (tip) q.multiply(root.getObjectByName(tip)!.quaternion);
    return splitJoint(q, new Vector3());
  };
  try {
    settings.forcePose = 'Hover';
    balance.strength = 0;
    motion.enabled = false;
    advance(idle);
    const h = suitTuning.poses.staticHover;
    expect(angles('spine','chest').distanceTo(new Vector3(-h.spineForward,h.spineLeft,0))).toBeLessThan(0.02);
    expect(angles('neck','head').distanceTo(new Vector3(-h.headDown,-h.headRight,0))).toBeLessThan(1e-6);
    for (const side of ['left','right'] as const) {
      const pose = h[side];
      expect(angles(side+'Collarbone').z).toBeCloseTo(side === 'left' ? pose.collarDrop : -pose.collarDrop);
      expect(angles(side+'UpperArm').z).toBeCloseTo(pose.shoulderOut);
      expect(angles(side+'UpperArm').x).toBeCloseTo(pose.shoulderForward);
      expect(angles(side+'Elbow').x).toBeCloseTo(pose.elbow);
      expect(angles(side+'Hand').z).toBeCloseTo(pose.wristBack);
      const glove = root.getObjectByName(side+'Hand shell') as Mesh;
      expect(glove.morphTargetInfluences![1]).toBeCloseTo(Math.tan(MathUtils.degToRad(pose.fingerCurl)));
      expect(angles(side+'Thigh').x).toBeCloseTo(pose.hipForward);
      expect(angles(side+'Thigh').z).toBeCloseTo(pose.hipOut);
      expect(angles(side+'Shin').x).toBeCloseTo(-pose.knee);
      expect(angles(side+'Foot').x).toBeCloseTo(-pose.toesDown);
    }
    expect(animation.limits.hits.size).toBe(0);
  } finally {
    balance.strength = strength;
    motion.enabled = enabled;
  }
});

it('drifts through a lap of rests, with the poised one rare, then releases into moving hover', () => {
  const state: SuitState = { ...idle, mode: 'Hover' };
  const before = JSON.stringify(state);
  const base = { ...stats };
  settings.showJointLimits = true;
  const hips = root.getObjectByName('hips')!;
  const palms = ['left','right'].map(side => root.getObjectByName(side+'Hand emitter')!);
  const down = new Vector3(0,-1,0), v = new Vector3();
  const y = (name: string) => root.getObjectByName(name)!.getWorldPosition(v).y;
  const { restSeconds, swapSeconds, legDelay } = suitTuning.poses.staticHover.motion;
  const rests: string[] = [];
  let low = Infinity, high = -Infinity, worst = 0, step = 0;
  let clearance = Infinity, warnings = 0;
  const bones = ['leftUpperArm','rightElbow','leftForearm','rightHand','leftThigh','rightShin'].map(n => root.getObjectByName(n)!);
  let last: Quaternion[] | null = null;
  advance(state);
  for (let i = 0; i < (14*restSeconds-1)/TICK_DT; i++) {
    advance(state,TICK_DT);
    root.updateMatrixWorld(true);
    if (last) bones.forEach((bone,j) => { step = Math.max(step,MathUtils.radToDeg(bone.quaternion.angleTo(last![j]!))); });
    last = bones.map(bone => bone.quaternion.clone());
    // Settled: after the late legs have finished one change and before the next begins.
    const t = settings.blendSeconds+(i+1)*TICK_DT, into = t%restSeconds, rest = Math.floor(t/restSeconds);
    if (into > legDelay+0.1 && into < restSeconds-swapSeconds-0.1) {
      const firing = root.children.filter(node => node.visible &&
        (node.name === 'hover exhaust' ? node.scale.y > 0.2 : node.name.endsWith(' plume') && node.scale.y > 0.05)).length;
      if (firing === 4) for (const lens of palms) {
        worst = Math.max(worst,v.set(-1,0,0).transformDirection(lens.matrixWorld).distanceTo(down));
      }
      rests[rest] = (y('leftFoot') > y('rightFoot') ? 'left' : 'right')+' '+firing;
    }
    low = Math.min(low,hips.position.y);
    high = Math.max(high,hips.position.y);
    for (const side of ['left','right']) {
      clearance = Math.min(clearance,y(side+'Shoulder')-y(side+'Hand'));
    }
    warnings += animation.limits.hits.size;
  }
  expect(worst).toBeLessThan(1e-6);
  expect(warnings).toBe(0);
  expect(clearance).toBeGreaterThan(0.2);
  expect(high-low).toBeCloseTo(60,1);
  // Level palms fire 4, standing tall 2, and the open hand of the poised rest makes 3.
  expect(rests).toEqual([
    'left 4','right 4','right 3','right 2','left 2','left 4','right 4',
    'right 2','left 2','left 3','left 4','right 4','right 2','left 2',
  ]);
  expect(step).toBeLessThan(2);
  expect(JSON.stringify(state)).toBe(before);
  expect(stats.drawCalls).toBe(base.drawCalls+4);
  expect(stats.triangles).toBe(base.triangles+8);
  advance({...state,velocity:new Vector3(0,0,-4)},1);
  expect(animation.hover.weight).toBe(0);
  expect(stats).toEqual(base);
  expect((root.getObjectByName('leftHand shell') as Mesh).morphTargetInfluences).toEqual([0,0,0,0]);
  expect(root.getObjectByName('rightCollarbone')!.quaternion.w).toBe(1);
});

it('derives reverse thrust from motion in heading space, independently of S and the flight brake', () => {
  const state: SuitState = { ...idle, mode:'Hover', aim:new Vector3(1,0,0), velocity:new Vector3() };
  const settle = (velocity: number, brakeTime = 0) => {
    state.velocity.x = -velocity*tuning.hover.maxSpeed;
    state.brakeTime = brakeTime;
    for (let i=0; i<90; i++) advance(state,TICK_DT);
    return animation.backward.weight;
  };
  advance(state,1,controls(['KeyS']));
  expect(animation.backward.weight).toBe(0);
  expect(settle(-1)).toBe(0);
  expect(settle(0.5)).toBeCloseTo(0.5);
  const jet = root.getObjectByName('leftHand plume')!;
  const half = jet.scale.y;
  expect(settle(1)).toBeCloseTo(1);
  expect(jet.scale.y).toBeGreaterThan(half);
  expect(settle(1,1)).toBe(0);
  expect(jet.visible).toBe(false);
});

it('forces moving backward with asymmetric arms, alternating knees and four forward jets on their actual axes', () => {
  settings.forcePose = 'moving backward';
  const angle = (name:string) => splitJoint(root.getObjectByName(name)!.quaternion,new Vector3()).x;
  const axis = new Vector3(), direction = new Vector3();
  const base = { ...stats };
  let worst = 0, warnings = 0;
  for (let tick=1; tick<=13/TICK_DT; tick++) {
    advance(idle,TICK_DT);
    warnings += animation.limits.hits.size;
    if (tick < 60) continue;
    root.updateMatrixWorld(true);
    for (const part of ['leftHand','rightHand','leftFoot','rightFoot']) {
      const emitter = root.getObjectByName(part+' emitter')!;
      const plume = root.getObjectByName(part+' plume')!;
      const hand = part.endsWith('Hand');
      axis.set(hand ? -1 : 0,hand ? 0 : -1,0).transformDirection(emitter.matrixWorld);
      direction.set(0,-1,0).transformDirection(plume.matrixWorld);
      worst = Math.max(worst,direction.distanceTo(axis),
        emitter.getWorldPosition(axis).distanceTo(plume.getWorldPosition(new Vector3())));
      if (!plume.visible || direction.z > -0.8 || direction.y >= 0) throw new Error('Wrong jet on '+part);
    }
    if (tick===90 || tick===360 || tick===780) {
      expect(angle('leftUpperArm')).toBeCloseTo(40);
      expect(angle('rightUpperArm')).toBeCloseTo(30);
      expect(angle('leftElbow')).toBeCloseTo(65);
      expect(angle('rightElbow')).toBeCloseTo(55);
      expect(angle('leftShin')).toBeCloseTo(tick===360 ? -25 : -70);
      expect(angle('rightShin')).toBeCloseTo(tick===360 ? -70 : -25);
      const head = root.getObjectByName('head')!;
      expect(direction.set(0,1,0).transformDirection(head.matrixWorld).y).toBeCloseTo(1,5);
    }
  }
  expect(worst).toBeLessThan(1e-6);
  expect(warnings).toBe(0);
  expect(stats.drawCalls).toBe(base.drawCalls+4);
  expect(stats.triangles).toBe(base.triangles+16);
});

it('springs from real forward motion through rest into reverse without snapping or hitting a limit', async () => {
  const world = await createCollisionWorld(tuning);
  let state: SuitState = { ...createSuitState(new Vector3(TOWER.x,TOWER.height+60,TOWER.z)), mode:'Hover' };
  const joints = ['hips','spine','neck','leftUpperArm','rightUpperArm','leftShin','rightShin','leftHand','rightHand']
    .map(name=>root.getObjectByName(name)!);
  const previous = joints.map(node=>node.quaternion.clone());
  let largest = 0, warnings = 0, peak = 0;
  try {
    for (const [key,frames] of [['KeyW',90],['',140],['KeyS',150],['',160]] as const) {
      const input = controls(key ? [key] : []);
      for (let i=1; i<=frames; i++) {
        state = stepSuit(state,input,strafing,world,TICK_DT);
        root.quaternion.copy(state.orientation);
        advance(state,TICK_DT,input);
        warnings += animation.limits.hits.size;
        joints.forEach((joint,index)=>{
          largest = Math.max(largest,previous[index]!.angleTo(joint.quaternion));
          previous[index]!.copy(joint.quaternion);
        });
        if (key==='KeyS') {
          if (i===6) expect(animation.backward.weight).toBeLessThan(0.6);
          if (i===18) expect(animation.backward.weight).toBeGreaterThan(0.95);
          peak = Math.max(peak,splitJoint(joints[3]!.quaternion,new Vector3()).x);
        }
      }
      expect(animation.backward.weight).toBeCloseTo(key==='KeyS' ? 1 : 0);
    }
  } finally { world.free(); }
  expect(peak).toBeGreaterThan(40);
  expect(peak).toBeLessThan(43);
  expect(warnings).toBe(0);
  expect(MathUtils.radToDeg(largest)).toBeLessThan(8);
});

const boneNames = ['hips','spine','neck',...['left','right'].flatMap(side =>
  ['UpperArm','Elbow','Forearm','Hand','Thigh','Shin','Foot'].map(part => side+part))];

/** Signed sideways tilt of a part in degrees, positive to the suit's right. */
function tiltOf(name: string) {
  const up = new Vector3(0,1,0).transformDirection(root.getObjectByName(name)!.matrixWorld);
  return MathUtils.radToDeg(Math.atan2(up.x,up.y));
}

/** Fly hover keys through the real controller. `watch` sees every rendered tick. */
async function flyHover(route: [string[],number][], watch: (keys: string[], tick: number, state: SuitState)=>void) {
  const world = await createCollisionWorld(tuning);
  let state: SuitState = { ...createSuitState(new Vector3(TOWER.x,TOWER.height+60,TOWER.z)), mode:'Hover' };
  try {
    for (const [keys,frames] of route) {
      for (let tick=1; tick<=frames; tick++) {
        const input = controls(keys);
        state = stepSuit(state,input,strafing,world,TICK_DT);
        root.quaternion.copy(state.orientation);
        advance(state,TICK_DT,input);
        root.updateMatrixWorld(true);
        watch(keys,tick,state);
      }
    }
  } finally { world.free(); }
}

it('steers sideways with the limbs: small roll, level head, smooth right, left, release and diagonals', async () => {
  const bones = boneNames.map(name => root.getObjectByName(name)!);
  const previous = bones.map(node => node.quaternion.clone());
  let roll = 0, head = 0, chest = 0, step = 0, physical = 0, warnings = 0, overshoot = 0;
  let started = false;
  await flyHover([
    [[],60],[['KeyD'],120],[['KeyA'],120],[[],120],[['KeyW','KeyD'],90],[['KeyS','KeyA'],90],
    [['KeyD'],40],[['KeyS','KeyD'],60],[[],120],
  ],(keys,tick,state) => {
    roll = Math.max(roll,Math.abs(tiltOf('hips')));
    chest = Math.max(chest,Math.abs(tiltOf('chest')));
    // At rest he may cock his head. Steering has to level it.
    if (keys.length) head = Math.max(head,Math.abs(tiltOf('head')));
    const up = new Vector3(0,1,0).applyQuaternion(state.orientation);
    physical = Math.max(physical,MathUtils.radToDeg(Math.abs(Math.atan2(up.x,up.y))));
    warnings += animation.limits.hits.size;
    bones.forEach((bone,i) => {
      if (started) step = Math.max(step,previous[i]!.angleTo(bone.quaternion));
      previous[i]!.copy(bone.quaternion);
    });
    started = true;
    if (tick === 110 && keys.join() === 'KeyD') {
      expect(animation.sideways.weight).toBeCloseTo(1,2);
      expect(tiltOf('hips')).toBeGreaterThan(8);
    }
    if (tick === 80 && keys.length === 2) expect(animation.sideways.weight).toBeCloseTo(0.5,1);
    // Releasing left swings briefly past rest to the right.
    if (!keys.length && state.velocity.x < 0 && animation.sideways.direction > 0) overshoot = Math.max(overshoot,animation.sideways.weight);
  });
  expect(physical).toBeGreaterThan(20); // the lean being hidden is real
  expect(roll).toBeLessThanOrEqual(12.01);
  expect(chest).toBeLessThanOrEqual(4.5);
  expect(head).toBeLessThan(1.5);
  // The fastest case is full right straight into full left. A pop would be a 40+ degree step.
  expect(MathUtils.radToDeg(step)).toBeLessThan(16);
  expect(overshoot).toBeGreaterThan(0.01);
  expect(overshoot).toBeLessThan(0.1);
  expect(warnings).toBe(0);
  expect(animation.sideways.weight).toBe(0);
});

it.each([['moving right',1],['moving left',-1]] as const)('forces %s with mirrored roles and flames away from travel', (force,direction) => {
  settings.forcePose = force;
  for (let i=0; i<120; i++) advance(idle,TICK_DT);
  root.updateMatrixWorld(true);
  const angles = (name: string) => splitJoint(root.getObjectByName(name)!.quaternion,new Vector3());
  const [engine,balance] = direction > 0 ? ['left','right'] : ['right','left'];
  expect(angles(engine+'UpperArm').z).toBeCloseTo(55);
  expect(angles(balance+'UpperArm').z).toBeCloseTo(15);
  expect(angles(balance+'UpperArm').x).toBeCloseTo(20);
  expect(angles(engine+'Elbow').x).toBeCloseTo(40);
  expect(angles(balance+'Elbow').x).toBeCloseTo(70);
  expect(angles(engine+'Thigh').z).toBeCloseTo(25);
  expect(angles(engine+'Shin').x).toBeCloseTo(-65);
  expect(angles(balance+'Shin').x).toBeCloseTo(-20);
  expect(tiltOf('hips')).toBeCloseTo(12*direction);
  expect(tiltOf('head')).toBeCloseTo(0);
  const flame = (part: string) => {
    const plume = root.getObjectByName(part+' plume')!;
    expect(plume.visible).toBe(true);
    return { length: plume.scale.y, aim: new Vector3(0,-1,0).transformDirection(plume.matrixWorld) };
  };
  for (const part of ['Hand','Foot']) {
    const push = flame(engine+part), steady = flame(balance+part);
    expect(push.aim.x*direction).toBeLessThan(-0.6);
    expect(push.aim.y).toBeLessThan(-0.4);
    expect(steady.aim.y).toBeLessThan(-0.95);
    expect(push.length).toBeGreaterThan(1.5*steady.length);
  }
  expect(animation.limits.hits.size).toBe(0);
});

it('stays inside every joint limit over 10,000 random hover inputs', async () => {
  let seed = 4177;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const route: [string[],number][] = [];
  for (let frames = 0; frames < 10_000;) {
    const count = 3+Math.floor(random()*60);
    route.push([['KeyW','KeyA','KeyS','KeyD'].filter(() => random() < 0.4),count]);
    frames += count;
  }
  let roll = 0, error = 0;
  await flyHover(route,() => {
    if (animation.limits.hits.size) throw new Error('Limit: '+[...animation.limits.hits].map(node => node.name));
    roll = Math.max(roll,Math.abs(tiltOf('hips')));
    for (const name of boneNames) error = Math.max(error,Math.abs(root.getObjectByName(name)!.quaternion.lengthSq()-1));
  });
  expect(roll).toBeLessThanOrEqual(12.01);
  expect(error).toBeLessThan(1e-9);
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
  const moving = { ...idle, velocity: new Vector3(0, 0, -tuning.ground.walkSpeed) };
  advance(moving);
  expect(animation.weights.Walk).toBe(1);
  advance({ ...idle, velocity: new Vector3(0, 0, -tuning.ground.runSpeed) });
  expect(animation.weights.Run).toBe(1);
  for (const [band, name] of [['cruise', 'Cruise'], ['fast', 'Fast'], ['boost', 'Boost']] as const) {
    advance({ ...idle, mode: 'Flight', velocity: new Vector3(0, 0, -tuning.speed[band]) });
    expect(animation.weights[name]).toBe(1);
  }
  advance({ ...moving, mode: 'Flight', brakeTime: TICK_DT });
  expect(animation.weights.Braking).toBe(1);
  for (const [speed, name] of [[1.6, 'SoftLanding'], [15, 'HardLanding']] as const) {
    advance({ ...idle, mode: 'Landing', velocity: new Vector3(0, -speed, 0) });
    expect(animation.weights.Approach).toBe(1);
    const touchdown = { speed };
    advance({ ...idle, touchdown });
    expect(animation.weights[name]).toBe(1);
    advance({ ...idle, touchdown, modeTime: 2 }, 1);
    expect(animation.weights.Idle).toBe(1);
  }
});

/** Run ground keys through the real controller, starting on open ground. */
async function onGround(start: Partial<SuitState>, route: [string[],number][],
                        watch: (state: SuitState, keys: string[], tick: number)=>void, feel = tuning) {
  const world = await createCollisionWorld(tuning,[]);
  let state: SuitState = { ...createSuitState(new Vector3()), ...start };
  for (let i=0; i<60; i++) advance(idle,TICK_DT);
  try {
    for (const [keys,frames] of route) {
      for (let tick=1; tick<=frames; tick++) {
        const input = controls(keys,tick === 1 ? keys : []);
        state = stepSuit(state,input,feel,world,TICK_DT);
        root.position.copy(state.position);
        root.quaternion.copy(state.orientation);
        advance(state,TICK_DT,input);
        root.updateMatrixWorld(true);
        watch(state,keys,tick);
      }
    }
  } finally { world.free(); }
}

it.each([
  ['walk',['KeyW']],['run',['KeyW','ShiftLeft']],['run right',['KeyD','ShiftLeft']],['walk back',['KeyS']],
] as const)('plants each foot on the ground and swings the opposite arm in a %s', async (_,held) => {
  const v = new Vector3();
  const last: Record<string, Vector3 | null> = { left: null, right: null };
  const slips: number[] = [];
  let lowest = Infinity, highest = -Infinity, warnings = 0, together = 0, frames = 0;
  await onGround({},[[[...held],240]],(state,_keys,tick) => {
    if (tick < 90) return;
    warnings += animation.limits.hits.size;
    const speed = Math.hypot(state.velocity.x,state.velocity.z);
    const balls = ['left','right'].map(side =>
      root.getObjectByName(side+'Foot')!.localToWorld(v.set(0,-105,-125)).clone());
    balls.forEach((ball,i) => {
      const side = i ? 'right' : 'left';
      lowest = Math.min(lowest,ball.y);
      highest = Math.max(highest,ball.y);
      // The lower foot is the one carrying him.
      const planted = ball.y < 0.02 && ball.y <= balls[1-i]!.y;
      if (planted && last[side]) slips.push(Math.hypot(ball.x-last[side].x,ball.z-last[side].z)/TICK_DT/speed);
      last[side] = planted ? ball : null;
    });
    const forward = (name: string) => -root.worldToLocal(root.getObjectByName(name)!.getWorldPosition(v)).z;
    frames++;
    if (held.length === 2 && held[0] === 'KeyW' || held[0] === 'KeyS') {
      together += Math.sign((forward('leftElbow')-forward('rightElbow'))*(forward('leftShin')-forward('rightShin')));
    }
  },strafing);
  slips.sort((a,b) => a-b);
  expect(slips.length).toBeGreaterThan(20);
  expect(slips[Math.floor(slips.length/2)]!).toBeLessThan(0.15);
  expect(lowest).toBeGreaterThan(-0.04);
  expect(highest).toBeGreaterThan(0.05);
  expect(warnings).toBe(0);
  expect(together/frames).toBeLessThanOrEqual(0);
});

it('takes a hard landing on one foot, one knee and one fist, then stands without sliding', async () => {
  const v = new Vector3();
  const at = (name: string) => root.getObjectByName(name)!.getWorldPosition(v).clone();
  let foot: Vector3 | null = null, slide = 0, warnings = 0, age = 0, checked = false;
  await onGround({ position: new Vector3(0,1.3,0), mode: 'Hover', velocity: new Vector3(0,-22,0) },[[[],140]],state => {
    warnings += animation.limits.hits.size;
    if (state.mode !== 'Grounded') return;
    age = state.modeTime;
    if (age > 0.5 && !checked) {
      checked = true;
      expect(animation.weights.HardLanding).toBe(1);
      expect(at('leftShin').y).toBeLessThan(0.09); // knee joint, inside its armour
      expect(at('leftFoot').y).toBeLessThan(0.16);
      expect(at('rightFoot').y).toBeCloseTo(0.105,2);
      const glove = root.getObjectByName('leftHand shell') as Mesh;
      let knuckles = Infinity;
      for (let i=0; i<glove.geometry.getAttribute('position').count; i++) {
        knuckles = Math.min(knuckles,glove.localToWorld(glove.getVertexPosition(i,v)).y);
      }
      expect(Math.abs(knuckles)).toBeLessThan(0.01);
      expect(at('head').y).toBeLessThan(1.2);
    }
    if (age > 0.2 && age < suitTuning.animation.hardHold+0.2) {
      const now = at('rightFoot');
      if (foot) slide = Math.max(slide,now.distanceTo(foot));
      foot ??= now;
    }
  });
  expect(checked).toBe(true);
  expect(slide).toBeLessThan(0.01);
  expect(warnings).toBe(0);
  expect(age).toBeGreaterThan(1.3);
  expect(animation.weights.Idle).toBe(1);
  expect(at('head').y).toBeGreaterThan(1.6);
});

it('never snaps or hits a limit through random running, stopping, hopping and landing', async () => {
  let seed = 977, warnings = '', step = 0, worst = '';
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const route: [string[],number][] = Array.from({length:160},() => [
    ['KeyW','KeyA','KeyS','KeyD','ShiftLeft','Space'].filter(key => random() < (key === 'Space' ? 0.12 : 0.4)),
    5+Math.floor(random()*50)]);
  const bones = ['hips','spine','neck','leftThigh','rightThigh','leftShin','rightShin','leftUpperArm','rightUpperArm']
    .map(name => root.getObjectByName(name)!);
  const previous = bones.map(bone => bone.quaternion.clone());
  let started = false;
  const modes = new Set<string>();
  await onGround({ position: new Vector3(0,9,0), mode: 'Hover' },route,state => {
    modes.add(state.mode);
    if (animation.limits.hits.size) warnings ||= state.mode+' '+[...animation.limits.hits].map(node => node.name);
    bones.forEach((bone,i) => {
      const turn = MathUtils.radToDeg(previous[i]!.angleTo(bone.quaternion));
      if (started && state.mode !== 'Flight' && turn > step) { step = turn; worst = bone.name+' '+state.mode+' '+state.modeTime.toFixed(2)+' '+turn.toFixed(1)+' '+state.touchdown?.speed; }
      previous[i]!.copy(bone.quaternion);
    });
    started = true;
  },strafing);
  expect(modes).toContain('Grounded');
  expect(modes).toContain('Landing');
  expect(warnings).toBe('');
  // A sprinting knee really does swing about 1,100 degrees a second, 18 a tick.
  expect(step,worst).toBeLessThan(20);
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
    if (animation.limits.hits.size) {
      throw new Error('Unexpected limit at frame ' + frame + ' ' + [...animation.limits.hits].map(node => node.name));
    }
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
    expect(end.y).toBeCloseTo(start.y-settings.arrowLength,6);
    expect(end.x).toBeCloseTo(start.x,6);
    expect(end.z).toBeCloseTo(start.z,6);
  }
});

it('keeps every joint inside its anatomical range over 10,000 random out-of-range pose inputs', () => {
  // Independently recover swing from the transformed bone direction, then remove it
  // to measure twist. This also detects wrong multiplication order and residual shear.
  const limits = settings.limits;
  const up = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const swing = new Quaternion();
  const total = new Quaternion();
  let error = 0;
  function check(q: Quaternion, low: number, high: number, inside: number, outside: number, twist = 0) {
    direction.copy(up).applyQuaternion(q);
    swing.setFromUnitVectors(up, direction);
    const length = Math.hypot(swing.x, swing.z);
    const scale = length ? MathUtils.radToDeg(2 * Math.atan2(length, swing.w)) / length : 0;
    const x = swing.x * scale, z = swing.z * scale;
    const residual = swing.invert().multiply(q);
    const y = MathUtils.radToDeg(2 * Math.atan2(Math.abs(residual.y), Math.abs(residual.w)));
    error = Math.max(error, low - x, x - high, inside - z, z - outside, y - twist,
      Math.abs(residual.x), Math.abs(residual.z), Math.abs(q.lengthSq() - 1));
  }
  const bone = (name: string) => root.getObjectByName(name)!.quaternion;
  const limbs = ['left', 'right'].map(side => ({
    arm: bone(side+'UpperArm'), elbow: bone(side+'Elbow'), forearm: bone(side+'Forearm'),
    hand: bone(side+'Hand'), thigh: bone(side+'Thigh'), shin: bone(side+'Shin'), foot: bone(side+'Foot'),
  }));
  const spine = bone('spine'), chest = bone('chest'), neck = bone('neck'), head = bone('head');
  const pose = settings.poses.Impact;
  const original = { ...pose };
  settings.forcePose = 'Impact';
  const hits = new Set<string>();
  let seed = 2401;
  const angle = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 340 * (seed / 2 ** 32 - 0.5);
  };
  try {
    advance(idle);
    for (let frame = 0; frame < 10_000; frame++) {
      for (const key of Object.keys(pose) as (keyof typeof pose)[]) pose[key] = angle();
      advance(idle, TICK_DT);
      for (const hit of animation.limits.hits) hits.add(hit.name);
      const { shoulder: s, hip: h, wrist: w, ankle: a, spine: b, head: n } = limits;
      check(total.multiplyQuaternions(spine, chest), -b.forward, b.backward, -b.side, b.side, b.twist);
      check(total.multiplyQuaternions(neck, head), -n.pitch, n.pitch, -n.tilt, n.tilt, n.turn);
      for (const limb of limbs) {
        check(limb.arm, -s.backward, s.forward, -s.across, s.out, s.twist);
        check(limb.elbow, 0, limits.elbow.bend, 0, 0);
        check(limb.forearm, 0, 0, 0, 0, limits.forearm.twist);
        check(limb.hand, -w.side, w.side, -w.bend, w.bend);
        check(limb.thigh, -h.backward, h.forward, -h.in, h.out, h.twist);
        check(limb.shin, -limits.knee.bend, 0, 0, 0);
        check(limb.foot, -a.down, a.up, -a.side, a.side);
      }
    }
    expect(hits.size).toBe(18);
    expect(error).toBeLessThan(1e-6);
  } finally {
    Object.assign(pose, original);
  }
});

it('keeps swing and twist distinct for both quaternion signs and handles the half-turn singularity', () => {
  const q = setJoint(new Quaternion(), 55, -63, 30);
  const expected = new Vector3(55, -63, 30);
  expect(splitJoint(q, new Vector3()).distanceTo(expected)).toBeLessThan(1e-9);
  expect(splitJoint(new Quaternion(-q.x,-q.y,-q.z,-q.w), new Vector3()).distanceTo(expected)).toBeLessThan(1e-9);
  expect(splitJoint(new Quaternion(1,0,0,0), new Vector3()).toArray()).toEqual([180,0,0]);
});

it('keeps elbows and knees on the intended side of the target line throughout normal blends', () => {
  const poles = settings.poles;
  const elbow = new Vector3(0, -poles.elbowDown, poles.elbowBack);
  const knee = new Vector3(poles.kneeOut, 0, -poles.kneeForward);
  const mid = new Vector3(), end = new Vector3(), projection = new Vector3();
  const chains = ['left', 'right'].flatMap(side => [
    { root: 'UpperArm', mid: 'Elbow', end: 'Hand', pole: elbow },
    { root: 'Thigh', mid: 'Shin', end: 'Foot', pole: knee },
  ].map(chain => ({
    parent: root.getObjectByName(side+chain.root)!.parent!,
    joint: root.getObjectByName(side+chain.mid)!,
    tip: root.getObjectByName(side+chain.end)!,
    pole: chain.pole,
  })));
  let minimum = Infinity;
  for (const from of poseNames) {
    for (const to of poseNames) {
      settings.forcePose = from;
      advance(idle);
      settings.forcePose = to;
      for (let t = 0; t < settings.blendSeconds; t += TICK_DT) {
        advance(idle, TICK_DT);
        if (animation.limits.hits.size) throw new Error('Limit hit during ' + from + ' to ' + to);
        for (const { parent, joint, tip, pole } of chains) {
          parent.worldToLocal(joint.getWorldPosition(mid));
          parent.worldToLocal(tip.getWorldPosition(end));
          projection.copy(mid).projectOnVector(end);
          minimum = Math.min(minimum, mid.sub(projection).dot(pole));
        }
      }
    }
  }
  expect(minimum).toBeGreaterThan(0);
});

it('keeps braking palms forward/down and restores the original finish after a limit warning', () => {
  settings.forcePose = 'Braking';
  settings.showJointLimits = true;
  advance(idle);
  for (const side of ['left', 'right']) {
    const lens = root.getObjectByName(side+'Hand emitter')!;
    lens.updateWorldMatrix(true, false);
    const palm = new Vector3(-1, 0, 0).transformDirection(lens.matrixWorld);
    expect(palm.y).toBeLessThan(0);
    expect(palm.z).toBeLessThan(0);
  }
  const glove = root.getObjectByName('leftHand shell');
  if (!(glove instanceof Mesh)) throw new Error('Missing glove');
  const material = glove.material;
  const normal = settings.poses.Braking.wrist;
  try {
    settings.poses.Braking.wrist = settings.limits.wrist.bend;
    advance(idle);
    expect(animation.limits.hits.size).toBe(2);
    settings.poses.Braking.wrist = 95;
    advance(idle);
    expect(animation.readout()).toContain('leftHand');
    expect(glove.material).toBeInstanceOf(MeshBasicMaterial);
    expect(glove.material.color.getHexString()).toBe(settings.limitColour.slice(1));
    settings.showJointLimits = false;
    advance(idle);
    expect(glove.material).toBe(material);
    expect(animation.limits.hits.size).toBe(2);
  } finally {
    settings.poses.Braking.wrist = normal;
  }
});

it('produces byte-identical flight states with visual animation on and off', async () => {
  const route: [number, string[]][] = [
    [1, ['Space']], [89, []], [40, ['KeyD']], [40, ['KeyA', 'KeyW']], [120, ['KeyW', 'ShiftLeft']], [30, ['KeyW', 'KeyB', 'ArrowRight']],
    [120, ['KeyW', 'KeyB']], [100, ['KeyS']], [60, ['KeyW', 'KeyB']], [80, []],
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
