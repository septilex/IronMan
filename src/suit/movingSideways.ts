import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { spring, type HoverDrive } from './hoverDrive';
import { setJoint } from './jointLimits';
import type { PoseRig } from './poses';
import { cycle } from './staticHover';
import { suitTuning } from './suitTuning';

const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const up = new Vector3(0,1,0), X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);

/** Roll (about root Z) that cancels the capsule's sideways lean and leaves its
 * pitch alone. Fades out for steep attitudes, where sideways has no meaning. */
export function sidewaysLevel(orientation: Quaternion, out: Quaternion, local: Vector3) {
  local.copy(up).applyQuaternion(out.copy(orientation).invert());
  const { levelFull, levelNone } = suitTuning.animation;
  const tilt = Math.acos(clamp(local.y,-1,1));
  const amount = 1-smoothstep(tilt,degToRad(levelFull),degToRad(levelNone));
  return out.setFromAxisAngle(Z,amount*Math.atan2(-local.x,local.y));
}

/** Lateral hover. The limbs on the side away from travel are the engine, the
 * other pair balances. Positive values move right throughout. */
export class MovingSideways {
  private drive = 0;
  private rate = 0;
  private previousDrive = 0;
  // The body follows the limbs on its own, slower spring.
  private body = 0;
  private bodyRate = 0;
  private previousBody = 0;
  // Forward or backward thrust competing for the same limbs on a diagonal.
  private along = 0;
  private alongRate = 0;
  private previousAlong = 0;
  private speed = 0;
  private previousSpeed = 0;
  private time = 0;
  private previousTime = 0;
  private readonly target = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly local = new Vector3();
  /** Palm corrections, left then right. */
  readonly pulses = [0,0];
  direction = 1;
  /** Share of the pose, which splits with forward / backward on a diagonal. */
  weight = 0;
  /** Sideways thrust alone, 0..1. Keeps flames full when the pose is shared. */
  thrust = 0;

  get pose() {
    const { movingRight, movingLeft } = suitTuning.poses;
    return this.direction > 0 ? movingRight : movingLeft;
  }

  /** Thrust or balance settings for the limb on this side (-1 left, +1 right). */
  role(sign: number) {
    return sign === this.direction ? this.pose.balance : this.pose.thrust;
  }

  tick(state: SuitState, signal: HoverDrive, seconds: number) {
    const force = suitTuning.animation.forcePose;
    const forced = Number(force === 'moving right')-Number(force === 'moving left');
    const automatic = force === 'Auto' && state.mode === 'Hover' && !state.brakeTime;
    const demand = automatic ? signal.demand.x : forced;
    const along = automatic ? Math.abs(signal.demand.z) : 0;
    this.previousDrive = this.drive;
    this.previousBody = this.body;
    this.previousAlong = this.along;
    this.previousSpeed = this.speed;
    this.previousTime = this.time;
    if (forced) this.speed = 1;
    else if (automatic) {
      this.speed = clamp(Math.abs(signal.speed.x)/Math.max(Number.EPSILON,tuning.hover.maxSpeed),0,1);
    }
    const b = (demand || this.drive) < 0 ? suitTuning.poses.movingLeft : suitTuning.poses.movingRight;
    const small = (value: number) => Math.abs(value) < b.restThreshold;
    const limb = spring(this.drive,this.rate,demand,seconds,b);
    const body = spring(this.body,this.bodyRate,demand,seconds,b.body);
    const other = spring(this.along,this.alongRate,along,seconds,b);
    this.along = other.value;
    this.alongRate = other.rate;
    // Let the release swing through zero; only stop once it has also lost its speed.
    if (small(demand) && small(limb.value) && small(body.value) &&
        small(limb.rate*b.lagSeconds) && small(body.rate*b.lagSeconds)) {
      this.drive = this.rate = this.body = this.bodyRate = this.time = 0;
      return;
    }
    this.drive = limb.value;
    this.rate = limb.rate;
    this.body = body.value;
    this.bodyRate = body.rate;
    this.time += seconds;
  }

  apply(rig: PoseRig, orientation: Quaternion, alpha: number, hover: number) {
    const drive = lerp(this.previousDrive,this.drive,alpha);
    const along = Math.abs(lerp(this.previousAlong,this.along,alpha));
    const body = hover*clamp(lerp(this.previousBody,this.body,alpha),-1,1);
    const size = Math.abs(drive);
    this.thrust = hover*Math.min(size,1);
    const w = this.weight = this.thrust/Math.max(1,Math.min(size,1)+along);
    if (!w && !body) return;
    if (drive) this.direction = Math.sign(drive);
    const b = this.pose;
    const m = b.motion;
    const time = lerp(this.previousTime,this.time,alpha);
    const speed = lerp(this.previousSpeed,this.speed,alpha);
    const { hips, spine, torso, neck } = rig;

    // The pelvis carries the roll, the waist takes most of it back out and the
    // neck removes the rest. The capsule's own lean is already gone.
    const roll = body*degToRad(lerp(b.slowRoll,b.fastRoll,speed));
    const chest = body*degToRad(b.chestRoll);
    hips.position.x -= body*b.hipShiftMm;
    hips.quaternion.premultiply(this.target.setFromAxisAngle(Z,-roll));
    spine.quaternion.premultiply(this.target.setFromAxisAngle(Z,roll-chest));
    spine.quaternion.multiply(this.target.setFromAxisAngle(X,
      w*degToRad(m.breathAngle)*Math.sin(2*Math.PI*m.breathHz*time)));
    neck.quaternion.premultiply(this.target.setFromAxisAngle(Z,chest));
    // Hold the horizon exactly: undo every joint below the neck and the capsule.
    this.local.copy(up).applyQuaternion(this.inverse.copy(orientation).invert());
    this.target.copy(hips.quaternion).multiply(spine.quaternion).multiply(torso.quaternion).invert()
      .multiply(this.inverse.setFromUnitVectors(up,this.local));
    neck.quaternion.slerp(this.target,w);

    const extension = Math.max(1,size);
    const limits = suitTuning.animation.limits;
    const twistLimit = degToRad(Math.max(0,limits.forearm.twist-b.limitMargin));
    const bendLimit = degToRad(Math.max(0,limits.wrist.bend-b.limitMargin));
    for (const chain of rig.limbs) {
      const { sign, arm, elbow, lowerArm, wrist, hip, knee, ankle } = chain;
      const left = sign < 0;
      const p = this.role(sign);
      const pulse = cycle(time,left ? m.correctionMin : m.correctionMax,
        left ? m.correctionMax : m.correctionMin,m.correctionSeconds);
      this.pulses[left ? 0 : 1] = pulse;

      const flex = degToRad(p.elbow);
      setJoint(this.target,p.reach,p.armRoll,p.shoulderOut*extension);
      arm.quaternion.slerp(this.target,w);
      // Find the exhaust in the mirrored shoulder frame (+X is outwards), allow
      // for the chest roll, then split it between forearm twist and wrist bend.
      this.local.set(0,-1,0)
        .applyAxisAngle(Z,degToRad(p.palmTilt+m.palmAngle*pulse)+sign*chest)
        .applyQuaternion(this.inverse.copy(this.target).invert()).applyAxisAngle(X,-flex);
      elbow.quaternion.slerp(this.target.setFromAxisAngle(X,flex),w);
      const twist = clamp(Math.atan2(this.local.z,-this.local.x),-twistLimit,twistLimit);
      const bend = clamp(Math.asin(clamp(-this.local.y,-1,1)),-bendLimit,bendLimit);
      lowerArm.quaternion.slerp(this.target.setFromAxisAngle(Y,twist),w);
      wrist.quaternion.slerp(this.target.setFromAxisAngle(Z,bend),w);

      setJoint(this.target,p.hipForward,0,p.hipOut*extension);
      hip.quaternion.slerp(this.target,w);
      knee.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(p.knee)),w);
      setJoint(this.target,p.ankleUp,0,p.ankleOut);
      ankle.quaternion.slerp(this.target,w);
    }
  }

  /** Sole exhaust in root axes: down, tilted away from travel. */
  exhaust(sign: number, orientation: Quaternion, out: Vector3) {
    return out.set(0,-1,0).applyAxisAngle(Z,-this.direction*degToRad(this.role(sign).soleTilt))
      .applyQuaternion(sidewaysLevel(orientation,this.target,this.local));
  }
}
