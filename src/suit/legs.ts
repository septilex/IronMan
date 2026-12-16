import { MathUtils, Quaternion, Vector3, type Object3D } from 'three/webgpu';
import { setJoint, splitJoint } from './jointLimits';
import type { LimbChain } from './poses';
import { suitTuning } from './suitTuning';

const g = suitTuning.poses.gait;
const { clamp } = MathUtils;
const X = new Vector3(1,0,0), Y = new Vector3(0,1,0);

/** Ankle relative to the hips' floor point, mm. `pitch` is toes-down, degrees. */
export interface Foot { forward: number; height: number; pitch: number; planted: boolean }

export class LegSolver {
  private readonly target = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly thigh = new Quaternion();
  private readonly flex = new Quaternion();
  private readonly sole = new Quaternion();
  private readonly local = new Vector3();
  private readonly reach = new Vector3();
  private readonly angles = new Vector3();

  /** Two-bone leg from the posed pelvis to the foot target, returning any
   * unmet reach in mm. `side` is the foot's distance right of the hips' floor point,
   * `splay` turns the knee outwards about the hip-to-ankle line, degrees. */
  plant(hips: Object3D, limb: LimbChain, foot: Foot, turn: number, w: number, side: number, splay: number) {
    const { sign, hip, knee, ankle } = limb;
    this.reach.set(side,foot.height,-foot.forward).applyAxisAngle(Y,-turn);
    // Into the mirrored hip socket, where both legs share one convention.
    this.inverse.copy(hips.quaternion).invert();
    this.reach.sub(hips.position).applyQuaternion(this.inverse);
    this.reach.x = (this.reach.x-sign*suitTuning.proportions.hipSpacing/2)*sign;
    const upper = knee.position.length(), lower = ankle.position.length();
    const wanted = this.reach.length();
    const length = clamp(wanted,g.minLeg,(upper+lower)*g.maxLeg);
    const bend = Math.PI-Math.acos(clamp((upper*upper+lower*lower-length*length)/(2*upper*lower),-1,1));
    const flex = this.flex.setFromAxisAngle(X,-bend);
    this.local.copy(ankle.position).applyQuaternion(flex).add(knee.position);
    this.thigh.setFromUnitVectors(this.local.normalize(),this.reach.normalize());
    if (splay) this.thigh.premultiply(this.sole.setFromAxisAngle(this.reach,MathUtils.degToRad(splay)));

    // Sole attitude in the same mirrored frame, less what the leg already turned.
    this.target.setFromAxisAngle(Y,-turn).multiply(setJoint(this.sole,-foot.pitch,0,0)).premultiply(this.inverse);
    if (sign < 0) this.target.set(this.target.x,-this.target.y,-this.target.z,this.target.w);
    this.target.premultiply(this.inverse.copy(this.thigh).multiply(flex).invert());
    splitJoint(this.target,this.angles);
    const { up: raise, down, side: roll } = suitTuning.animation.limits.ankle;
    setJoint(this.target,clamp(this.angles.x,1-down,raise-1),0,clamp(this.angles.z,1-roll,roll-1));

    // Inside the hip's own limits by a hair: the backswing is allowed to run out of hip.
    splitJoint(this.thigh,this.angles);
    const { forward, backward, out, in: across, twist } = suitTuning.animation.limits.hip;
    setJoint(this.thigh,clamp(this.angles.x,0.5-backward,forward-1),
      clamp(this.angles.y,1-twist,twist-1),clamp(this.angles.z,1-across,out-1));
    hip.quaternion.slerp(this.thigh,w);
    knee.quaternion.slerp(flex,w);
    ankle.quaternion.slerp(this.target,w);
    return Math.abs(wanted-length);
  }
}
