import { MathUtils, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import { bandOf } from '../flight/controller';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { suitTuning, type Pose, type PoseName } from './suitTuning';
import { ThrustArrows } from './thrustArrows';

const settings = suitTuning.animation;
export const poseNames = Object.keys(settings.poses) as PoseName[];
const channels = Object.keys(settings.poses.Idle) as (keyof Pose)[];
const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);
const forward = new Vector3(0,0,-1);
const { degToRad, lerp, smoothstep } = MathUtils;

type Weights = Record<PoseName,number>;
function idleWeights(): Weights {
  return Object.fromEntries(poseNames.map(name => [name,Number(name==='Idle')])) as Weights;
}

/** Restart from the current mix on interruptions, including when a pose is forced mid-blend. */
class PoseBlend {
  readonly weights = idleWeights();
  private readonly start = idleWeights();
  private readonly previous = idleWeights();
  private progress = 1;
  private target: PoseName = 'Idle';
  private align = false;
  private startAlignment = 0;
  private previousAlignment = 0;
  private alignment = 0;

  tick(target: PoseName, seconds: number) {
    const align = settings.forcePose === 'Auto' &&
      (target === 'Cruise' || target === 'Fast' || target === 'Boost');
    if (target !== this.target || align !== this.align) {
      Object.assign(this.start,this.weights);
      this.startAlignment = this.alignment;
      this.align = align;
      this.target = target;
      this.progress = 0;
    }
    const duration = settings.blendSeconds;
    this.progress = duration > 0 ? Math.min(1,this.progress+seconds/duration) : 1;
    const amount = smoothstep(this.progress,0,1);
    this.previousAlignment = this.alignment;
    this.alignment = lerp(this.startAlignment,Number(align),amount);
    for (const name of poseNames) {
      this.previous[name] = this.weights[name];
      this.weights[name] = lerp(this.start[name],Number(name===target),amount);
    }
  }

  sample(alpha: number, out: Weights) {
    for (const name of poseNames) out[name] = lerp(this.previous[name],this.weights[name],alpha);
    return lerp(this.previousAlignment,this.alignment,alpha);
  }
}

function selectPose(state: SuitState, input: InputState): PoseName {
  switch (state.mode) {
    case 'Grounded':
      if (state.velocity.length() < settings.movingSpeed) return 'Idle';
      return input.held.has('ShiftLeft') || input.held.has('ShiftRight') ? 'Run' : 'Walk';
    case 'Flight': {
      if (state.brakeTime > 0 || state.manoeuvre?.kind === 'stop') return 'Braking';
      const band = bandOf(state.velocity.length(),tuning.speed);
      return band === 'boost' ? 'Boost' : band === 'fast' ? 'Fast' : 'Cruise';
    }
    case 'Landing': return 'Approach';
    default: return state.mode;
  }
}

export interface LimbChain {
  sign: number;
  arm: Object3D;
  elbow: Object3D;
  wrist: Object3D;
  hip: Object3D;
  knee: Object3D;
  ankle: Object3D;
}

export interface PoseRig {
  model: Object3D;
  hips: Object3D;
  spine: Object3D;
  torso: Object3D;
  neck: Object3D;
  head: Object3D;
  limbs: LimbChain[];
}

/** Only the visual bones are written. The parent group belongs to flight interpolation. */
export class PoseSystem {
  readonly bootCentre = new Vector3();
  private readonly sole = new Vector3();
  private soles: Object3D[] = [];
  private readonly blend = new PoseBlend();
  readonly weights = idleWeights();
  private readonly pose = { ...settings.poses.Idle };
  private readonly arrows: ThrustArrows;
  private readonly previousVelocity = new Vector3();
  private readonly velocity = new Vector3();
  private readonly local = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly alignment = new Quaternion();
  private readonly rest = new Map<Object3D,Quaternion>();
  private rig!: PoseRig;
  private previousMode: SuitState['mode'] = 'Grounded';
  private approachSpeed = 0;
  private contactTime = 0;

  constructor(private root: Object3D) {
    this.arrows = new ThrustArrows(root);
  }

  bind(rig: PoseRig) {
    this.rig = rig;
    this.soles = rig.limbs.map(({ ankle }) => ankle.getObjectByName(ankle.name+' emitter')!);
    this.arrows.bind(rig.model);
    this.rest.clear();
    rig.model.traverse(node => this.rest.set(node,node.quaternion.clone()));
  }

  tick(state: SuitState, input: InputState, dt: number) {
    const seconds = dt * (settings.slowMotion ? settings.slowScale : 1);
    this.previousVelocity.copy(this.velocity);
    this.velocity.copy(state.velocity);
    let target = selectPose(state,input);
    if (state.mode === 'Landing' && this.previousMode !== 'Landing') {
      this.approachSpeed = Math.max(0,-state.velocity.y);
    }
    if (state.mode === 'Grounded') {
      if (this.previousMode === 'Landing') this.contactTime = settings.blendSeconds;
      if (this.contactTime > 0 && target === 'Idle') {
        target = this.approachSpeed >= settings.hardLandingSpeed ? 'HardLanding' : 'SoftLanding';
      }
      this.contactTime = Math.max(0,this.contactTime-seconds);
    } else this.contactTime = 0;
    this.previousMode = state.mode;
    this.blend.tick(settings.forcePose === 'Auto' ? target : settings.forcePose,seconds);
  }

  render(alpha: number) {
    const alignWeight = this.blend.sample(alpha,this.weights);
    if (settings.enabled) {
      for (const key of channels) this.pose[key] = 0;
      for (const name of poseNames) {
        const w = this.weights[name];
        if (!w) continue;
        for (const key of channels) this.pose[key] += w*settings.poses[name][key];
      }
      this.applyBase(alpha,alignWeight);
    } else {
      for (const [node,rotation] of this.rest) node.quaternion.copy(rotation);
      this.rig.hips.position.y = suitTuning.pivots.hips;
    }
    // Keep the existing shared glow between the soles as the suit pitches into flight.
    this.bootCentre.setScalar(0);
    for (const sole of this.soles) this.bootCentre.add(sole.getWorldPosition(this.sole));
    this.root.worldToLocal(this.bootCentre.divideScalar(this.soles.length));
    this.arrows.render();
  }

  private applyBase(alpha: number, alignWeight: number) {
    const { hips, spine, torso, neck, head, limbs } = this.rig;
    const p = this.pose;
    hips.position.y = suitTuning.pivots.hips-p.drop;
    hips.quaternion.identity();
    // A flying suit's long axis is +Y. Align that axis to travel without losing the
    // parent group's bank or rolls. Fade alignment near rest where direction is unstable.
    if (alignWeight) {
      this.local.lerpVectors(this.previousVelocity,this.velocity,alpha)
        .applyQuaternion(this.inverse.copy(this.root.quaternion).invert());
      const amount = alignWeight*smoothstep(this.local.length(),tuning.hover.maxSpeed,tuning.speed.cruise);
      if (amount) hips.quaternion.slerp(this.alignment.setFromUnitVectors(forward,this.local.normalize()),amount);
    }
    hips.rotateOnAxis(X,-degToRad(p.lean));
    spine.quaternion.setFromAxisAngle(X,-degToRad(p.fold*settings.spineShare));
    torso.quaternion.setFromAxisAngle(X,-degToRad(p.fold*(1-settings.spineShare)));
    neck.quaternion.setFromAxisAngle(X,degToRad(p.lookUp*settings.neckShare));
    head.quaternion.setFromAxisAngle(X,degToRad(p.lookUp*(1-settings.neckShare)));

    for (const { sign,arm,elbow,wrist,hip,knee,ankle } of limbs) {
      arm.quaternion.setFromAxisAngle(X,degToRad(p.reach-sign*p.swing));
      arm.rotateOnAxis(Z,degToRad(p.spread+sign*p.sideReach));
      elbow.quaternion.setFromAxisAngle(X,degToRad(p.elbow));
      wrist.quaternion.setFromAxisAngle(X,degToRad(p.palmTilt));
      wrist.rotateOnAxis(Y,degToRad(p.palmTurn)).rotateOnAxis(Z,degToRad(p.wrist));
      hip.quaternion.setFromAxisAngle(Z,-degToRad(p.close*settings.thighShare));
      hip.rotateOnAxis(X,degToRad(p.thigh+sign*p.stride));
      knee.quaternion.setFromAxisAngle(Z,-degToRad(p.close*(1-settings.thighShare)));
      knee.rotateOnAxis(X,-degToRad(p.knee+sign*p.sideBend));
      ankle.quaternion.setFromAxisAngle(X,degToRad(p.ankle));
      ankle.rotateOnAxis(Y,-degToRad(p.toeOut));
    }
  }

  readout() {
    if (!settings.enabled) return 'off';
    return 'base ' + poseNames.filter(name=>this.weights[name] > 0.005)
      .map(name=>name+' '+Math.round(100*this.weights[name])+'%').join(' / ');
  }
}
