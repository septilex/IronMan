import { MathUtils, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import { TICK_DT } from '../core/loop';
import { bandOf, recovering, shiftHeld } from '../flight/controller';
import { SUIT_HEIGHT, type SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { suitTuning, type Pose, type PoseName } from './suitTuning';
import { ThrustArrows } from './thrustArrows';
import { BendPlane, JointLimits, setJoint } from './jointLimits';
import { StaticHover } from './staticHover';
import { MovingBackward } from './movingBackward';
import { HoverDrive, spring } from './hoverDrive';
import { Gait, uprightLevel } from './gait';
import { Touchdown } from './touchdown';
import { MovingSideways, sidewaysLevel } from './movingSideways';

const settings = suitTuning.animation;
export const poseNames = Object.keys(settings.poses) as PoseName[];
const channels = Object.keys(settings.poses.Idle) as (keyof Pose)[];
const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);
const forward = new Vector3(0,0,-1), down = new Vector3(0,-1,0);
const { clamp, degToRad, lerp, smoothstep } = MathUtils;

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
  private duration = 0;
  private target: PoseName = 'Idle';
  private align = false;
  private startAlignment = 0;
  private previousAlignment = 0;
  private alignment = 0;

  tick(target: PoseName, seconds: number) {
    const align = settings.forcePose === 'Auto' &&
      (target === 'Cruise' || target === 'Fast' || target === 'Boost');
    if (target !== this.target || align !== this.align) {
      const contact = target === 'HardLanding' || target === 'SoftLanding';
      this.duration = contact ? settings.contactBlend :
        this.target === 'HardLanding' ? settings.riseBlend : settings.blendSeconds;
      Object.assign(this.start,this.weights);
      this.startAlignment = this.alignment;
      this.align = align;
      this.target = target;
      this.progress = 0;
    }
    const { duration } = this;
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
      if (recovering(state,tuning) && state.modeTime < settings.hardHold) return 'HardLanding';
      if (state.velocity.length() >= settings.movingSpeed) {
        return state.velocity.length() > (tuning.ground.walkSpeed+tuning.ground.runSpeed)/2 ? 'Run' : 'Walk';
      }
      return state.touchdown && state.touchdown.speed < tuning.landing.hardSpeed &&
        state.modeTime < settings.softHold ? 'SoftLanding' : shiftHeld(input) ? 'Crouch' : 'Idle';
    case 'Flight': {
      if (state.brakeTime > 0 || state.manoeuvre?.kind === 'stop') return 'Braking';
      // The tuck is added on top, whatever speed he slows to on the way round.
      if (state.manoeuvre?.kind === 'u-turn') return 'Fast';
      const band = bandOf(state.velocity.length(),tuning.speed);
      return band === 'boost' ? 'Boost' : band === 'fast' ? 'Fast' : 'Cruise';
    }
    case 'Landing': return 'Approach';
    // A deliberate drop braces for the ground long before it gets there.
    case 'Hover': return state.velocity.y < -tuning.landing.hardSpeed ? 'Approach' : 'Hover';
    default: return state.mode;
  }
}

export interface LimbChain {
  sign: number;
  collarbone: Object3D;
  /** The plate over the shoulder. */
  guard: Object3D;
  arm: Object3D;
  elbow: Object3D;
  lowerArm: Object3D;
  wrist: Object3D;
  socket: Object3D;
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
  private readonly level = new Quaternion();
  private readonly posture = new Quaternion();
  readonly limits = new JointLimits();
  readonly hover = new StaticHover();
  readonly backward = new MovingBackward();
  readonly sideways = new MovingSideways();
  private readonly drive = new HoverDrive();
  private readonly bendPlane = new BendPlane();
  private rig!: PoseRig;
  private flare = 0;
  /** Sprung 0 to 1 share of the U-turn tuck. Passes both ends a little. */
  private tuck = { value: 0, rate: 0 };
  private previousTuck = 0;
  private tuckSide = 1;
  private previousMode: SuitState['mode'] = 'Grounded';
  readonly gait = new Gait();
  readonly touchdown = new Touchdown();

  constructor(private root: Object3D) {
    this.arrows = new ThrustArrows(root);
  }

  bind(rig: PoseRig) {
    this.rig = rig;
    this.hover.bind(rig);
    this.gait.bind(rig);
    this.touchdown.bind(rig);
    this.soles = rig.limbs.map(({ ankle }) => ankle.getObjectByName(ankle.name+' emitter')!);
    this.arrows.bind(rig.model);
    this.displayStance();
  }

  private displayStance() {
    this.limits.clear();
    this.backward.weight = 0;
    this.sideways.weight = this.gait.weight = 0;
    this.stand(0);
    this.hover.reset();
    const { stance, pivots } = suitTuning;
    const { hips, spine, torso, neck, head, limbs } = this.rig;
    hips.position.set(0,pivots.hips,0);
    for (const node of [hips, spine, torso, neck, head]) node.quaternion.identity();
    for (const { arm, elbow, lowerArm, wrist, hip, knee, ankle } of limbs) {
      arm.quaternion.setFromAxisAngle(Z,degToRad(stance.armSpread));
      elbow.quaternion.setFromAxisAngle(X,degToRad(stance.elbowBend));
      lowerArm.quaternion.identity();
      wrist.quaternion.setFromAxisAngle(Z,-degToRad(stance.wristInward));
      hip.quaternion.setFromAxisAngle(Y,-degToRad(stance.toeOut));
      knee.quaternion.identity();
      ankle.quaternion.identity();
    }
  }

  /** Feet stay flat on the ground even while the capsule is still swinging upright. */
  private stand(weight: number) {
    uprightLevel(this.root.quaternion,this.level,this.local);
    const { model } = this.rig;
    model.quaternion.identity().slerp(this.level,weight);
    model.position.set(0,-SUIT_HEIGHT/2,0).applyQuaternion(model.quaternion);
  }

  tick(state: SuitState, input: InputState, dt: number) {
    const seconds = dt * (settings.slowMotion ? settings.slowScale : 1);
    this.previousVelocity.copy(this.velocity);
    this.velocity.copy(state.velocity);
    const target = selectPose(state,input);
    this.tickTuck(state,seconds);
    this.gait.tick(state,uprightLevel(state.orientation,this.level,this.local),seconds,dt);
    this.touchdown.tick(state,seconds);
    if (state.mode === 'Hover') this.drive.sample(state,this.previousVelocity,dt,this.previousMode === 'Hover');
    this.backward.tick(state,this.drive,seconds);
    this.sideways.tick(state,this.drive,seconds);
    this.previousMode = state.mode;
    const selected = settings.forcePose === 'Auto' ? target :
      settings.forcePose === 'moving backward' || settings.forcePose === 'moving right' ||
      settings.forcePose === 'moving left' ? 'Hover' : settings.forcePose;
    this.blend.tick(selected,seconds);
    this.hover.tick(selected === 'Hover',state,seconds,this.drive);
  }

  private tickTuck({ manoeuvre }: SuitState, seconds: number) {
    const { uTurn } = tuning;
    let goal = 0;
    if (manoeuvre?.kind === 'u-turn') {
      this.tuckSide = manoeuvre.direction;
      goal = Number(manoeuvre.tick*TICK_DT < uTurn.tuck+uTurn.turn*settings.tuck.open);
    }
    this.previousTuck = this.tuck.value;
    const next = spring(this.tuck.value,this.tuck.rate,settings.forcePose === 'Auto' ? goal : 0,seconds,settings.tuck);
    const still = !goal && Math.abs(next.value) < 1e-4 && Math.abs(next.rate) < 1e-3;
    this.tuck = still ? { value: 0, rate: 0 } : next;
  }

  /** Curl up and open out again, leaning and looking into the turn. */
  private applyTuck(amount: number) {
    const tucked = settings.poses['u-turn'];
    for (const key of channels) {
      // These are already near an end stop in flight, so only the rest carries past.
      const w = key === 'lookUp' || key === 'fold' || key === 'knee' || key === 'elbow' ? clamp(amount,0,1) : amount;
      this.pose[key] = lerp(this.pose[key],tucked[key]*(key === 'sideLean' ? this.tuckSide : 1),w);
    }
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
      const tuck = lerp(this.previousTuck,this.tuck.value,alpha);
      if (tuck) this.applyTuck(tuck);
      this.applyBase(alpha,alignWeight);
      this.rig.head.quaternion.setFromAxisAngle(Y,degToRad(settings.tuck.lookInto)*tuck*this.tuckSide);
      const { Idle, Walk, Run, SoftLanding, HardLanding, Approach, Crouch } = this.weights;
      this.rig.hips.position.z += Crouch*settings.crouchBack;
      this.stand(clamp(Crouch+Idle+Walk+Run+SoftLanding+HardLanding,0,1));
      // In hover the limbs steer, so hide the capsule's sideways lean. Everything
      // after this sees the attitude the pelvis is really drawn at.
      sidewaysLevel(this.root.quaternion,this.level,this.local);
      this.level.slerp(this.inverse.identity(),1-this.weights.Hover);
      this.rig.hips.quaternion.premultiply(this.level);
      this.posture.copy(this.root.quaternion).multiply(this.level);
      this.hover.apply(alpha,this.weights.Hover,this.posture);
      this.backward.apply(this.rig,this.root.quaternion,alpha,this.weights.Hover);
      this.sideways.apply(this.rig,this.root.quaternion,alpha,this.weights.Hover);
      const moving = clamp(Walk+Run,0,1);
      this.touchdown.apply(this.rig,alpha,clamp(Idle+HardLanding+moving,0,1),moving);
      if (this.touchdown.weight) {
        this.limits.shareSpine(this.rig);
        this.touchdown.plantFist(this.rig);
      }
      this.gait.apply(this.rig,alpha,moving);
      this.flare = Approach;
      this.limits.apply(this.rig);
    } else {
      this.flare = 0;
      this.displayStance();
    }
    this.coverShoulders();
    // Keep the existing shared glow between the soles as the suit pitches into flight.
    this.bootCentre.setScalar(0);
    for (const sole of this.soles) this.bootCentre.add(sole.getWorldPosition(this.sole));
    this.root.worldToLocal(this.bootCentre.divideScalar(this.soles.length));
    this.hover.updateJets(this.root,this.backward,this.sideways,this.flare);
    this.arrows.render();
  }

  /** The shoulder plates ride part of the way up with the arms, but do not twist with them. */
  coverShoulders() {
    for (const { guard, arm } of this.rig.limbs) {
      this.alignment.setFromUnitVectors(down,this.local.copy(down).applyQuaternion(arm.quaternion));
      guard.quaternion.identity().slerp(this.alignment,settings.shoulderShare);
    }
  }

  private applyBase(alpha: number, alignWeight: number) {
    const { hips, spine, torso, neck, head, limbs } = this.rig;
    const p = this.pose;
    hips.position.set(0,suitTuning.pivots.hips-p.drop,0);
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
    setJoint(spine.quaternion,-p.fold,0,p.sideLean);
    torso.quaternion.identity();
    neck.quaternion.setFromAxisAngle(X,degToRad(p.lookUp));
    head.quaternion.identity();

    const shoulders = suitTuning.proportions.shoulderHeight-suitTuning.pivots.chest;
    for (const { sign,collarbone,arm,elbow,lowerArm,wrist,hip,knee,ankle } of limbs) {
      collarbone.position.set(0,shoulders,0);
      setJoint(arm.quaternion,p.reach-sign*p.swing,0,p.spread+sign*p.sideReach);
      elbow.quaternion.setFromAxisAngle(X,degToRad(p.elbow));
      lowerArm.quaternion.setFromAxisAngle(Y,degToRad(p.palmTurn));
      setJoint(wrist.quaternion,p.palmTilt,0,p.wrist);
      setJoint(hip.quaternion,p.thigh+sign*p.stride,-p.toeOut,-p.close);
      knee.quaternion.setFromAxisAngle(X,-degToRad(p.knee+sign*p.sideBend));
      ankle.quaternion.setFromAxisAngle(X,degToRad(p.ankle));
      this.bendPlane.aim(arm,elbow,wrist,true);
      this.bendPlane.aim(hip,knee,ankle,false);
    }
  }

  readout() {
    if (!settings.enabled) return 'off';
    const active = poseNames.filter(name=>this.weights[name] > 0.005)
      .map(name=>name+' '+Math.round(100*this.weights[name])+'%').join(' / ');
    const hits = settings.showJointLimits && this.limits.hits.size
      ? '\nlimited  ' + Array.from(this.limits.hits, joint => joint.name).join(', ') : '';
    const reverse = this.backward.weight ? '\nmoving backward ' + Math.round(this.backward.weight*100)+'%' : '';
    const side = this.sideways.weight ? '\nmoving ' + (this.sideways.direction > 0 ? 'right ' : 'left ') +
      Math.round(this.sideways.weight*100)+'%' : '';
    return 'base ' + active + reverse + side + hits;
  }
}
