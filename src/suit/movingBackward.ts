import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import { spring, type HoverDrive } from './hoverDrive';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { setJoint } from './jointLimits';
import type { PoseRig } from './poses';
import { cycle } from './staticHover';
import { suitTuning } from './suitTuning';

const b = suitTuning.poses.movingBackward;
const { clamp, degToRad, lerp } = MathUtils;
const up = new Vector3(0,1,0), X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);

export class MovingBackward {
  private drive = 0;
  private rate = 0;
  private previousDrive = 0;
  private speed = 0;
  private previousSpeed = 0;
  private time = 0;
  private previousTime = 0;
  private readonly target = new Quaternion();
  private readonly level = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly local = new Vector3();
  readonly exhaust = new Vector3();
  readonly pulses = [0,0];
  weight = 0;

  tick(state: SuitState, signal: HoverDrive, seconds: number) {
    const force = suitTuning.animation.forcePose;
    const forced = force === 'moving backward';
    const automatic = force === 'Auto' && state.mode === 'Hover' && !state.brakeTime;
    const speed = clamp(signal.speed.z/Math.max(Number.EPSILON,tuning.hover.maxSpeed),0,1);
    const demand = forced ? 1 : automatic ? Math.max(signal.demand.z,b.coast*speed) : 0;
    this.previousDrive = this.drive;
    this.previousSpeed = this.speed;
    this.previousTime = this.time;
    this.speed = forced ? 1 : automatic ? speed : this.speed;
    if (!this.drive && !this.rate && demand <= b.restThreshold) {
      this.time = 0;
      return;
    }
    const next = spring(this.drive,this.rate,demand,seconds,b);
    this.drive = next.value;
    this.rate = next.rate;
    if (demand <= b.restThreshold && this.drive < b.restThreshold && this.rate <= 0) {
      this.drive = this.rate = 0;
    }
    this.time += seconds;
  }

  apply(rig: PoseRig, orientation: Quaternion, alpha: number, hover: number) {
    const drive = lerp(this.previousDrive,this.drive,alpha);
    const w = this.weight = hover*clamp(drive,0,1);
    if (!w) return;
    const time = lerp(this.previousTime,this.time,alpha);
    const m = b.motion;
    const swap = cycle(time,m.swapMin,m.swapMax,m.swapSeconds,true);
    const speed = lerp(this.previousSpeed,this.speed,alpha);
    const breathe = m.breathAngle*Math.sin(2*Math.PI*m.breathHz*time);
    const lean = degToRad(lerp(b.slowLean,b.fastLean,speed)+breathe);
    const pelvis = degToRad(b.pelvisPitch);

    // Remove the already simulated tilt before adding the visual lean. Keep
    // the root untouched and counter-rotate the neck to hold the horizon.
    this.local.copy(up).applyQuaternion(this.inverse.copy(orientation).invert());
    this.level.setFromUnitVectors(up,this.local);
    const { hips, spine, neck } = rig;
    hips.position.y += w*m.bobMm*Math.sin(2*Math.PI*m.bobHz*time);
    hips.quaternion.slerp(this.target.setFromAxisAngle(X,lean+pelvis).premultiply(this.level),w);
    spine.quaternion.slerp(this.target.setFromAxisAngle(X,-pelvis),w);
    neck.quaternion.slerp(this.target.setFromAxisAngle(X,-lean),w);

    const tilt = Math.atan2(tuning.hover.maxSpeed*tuning.hover.velocityResponse,b.gravity);
    this.exhaust.set(0,-1,0).applyAxisAngle(X,tilt).applyQuaternion(this.level);
    for (const chain of rig.limbs) {
      const { arm, elbow, lowerArm, wrist, hip, knee, ankle } = chain;
      const left = chain.sign < 0;
      const pulse = cycle(time,left ? m.correctionMin : m.correctionMax,
        left ? m.correctionMax : m.correctionMin,m.correctionSeconds);
      this.pulses[left ? 0 : 1] = pulse;
      // Once the spring passes full extension, carry the overshoot in the
      // shoulder and thigh rather than extrapolating the entire skeleton.
      const extension = Math.max(1,drive);
      const reach = (left ? b.leftReach : b.rightReach)*extension;
      const flex = degToRad(left ? b.leftElbow : b.rightElbow);
      setJoint(this.target,reach,b.armRoll,b.armSpread);
      arm.quaternion.slerp(this.target,w);
      // Transform the exhaust into the mirrored elbow frame. As in stationary
      // hover, the forearm supplies twist and the wrist supplies extension.
      this.local.set(0,-1,0).applyAxisAngle(X,tilt-lean+degToRad(m.palmAngle*pulse))
        .applyQuaternion(this.inverse.copy(this.target).invert()).applyAxisAngle(X,-flex);
      elbow.quaternion.slerp(this.target.setFromAxisAngle(X,flex),w);
      const limits = suitTuning.animation.limits;
      const twistLimit = degToRad(Math.max(0,limits.forearm.twist-b.limitMargin));
      const bendLimit = degToRad(Math.max(0,limits.wrist.bend-b.limitMargin));
      const twist = clamp(Math.atan2(this.local.z,-this.local.x),-twistLimit,twistLimit);
      const bend = clamp(Math.asin(clamp(-this.local.y,-1,1)),-bendLimit,bendLimit);
      lowerArm.quaternion.slerp(this.target.setFromAxisAngle(Y,twist),w);
      wrist.quaternion.slerp(this.target.setFromAxisAngle(Z,bend),w);

      const phase = left ? swap : 1-swap;
      setJoint(this.target,extension*lerp(b.raisedHip,b.trailingHip,phase),0,b.legSpread);
      hip.quaternion.slerp(this.target,w);
      knee.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(lerp(b.raisedKnee,b.trailingKnee,phase))),w);
      ankle.quaternion.slerp(this.target.setFromAxisAngle(X,degToRad(b.ankleUp)),w);
    }
  }
}
