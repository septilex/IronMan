import { MathUtils, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { LegSolver, type Foot } from './legs';
import type { PoseRig } from './poses';
import { suitTuning } from './suitTuning';

const b = suitTuning.poses.hardLanding;
const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const X = new Vector3(1,0,0);

/** A three-point landing: front foot flat, back knee and toes down, one fist planted.
 * The torso and the flung arm come from the HardLanding pose. Both feet stay down while the
 * suit stands, then the back foot steps in under the hips. */
export class Touchdown {
  private age = Infinity;
  private previousAge = Infinity;
  private readonly legs = new LegSolver();
  private readonly foot: Foot = { forward: 0, height: 0, pitch: 0, planted: true };
  private readonly goal = new Vector3();
  private readonly line = new Vector3();
  private readonly reach = new Quaternion();
  private readonly flex = new Quaternion();
  private gloves: (number[] | undefined)[] = [];
  private fist = 0;
  weight = 0;

  bind(rig: PoseRig) {
    this.gloves = rig.limbs.map(({ wrist }) =>
      wrist.children.find((child): child is Mesh => child instanceof Mesh)?.morphTargetInfluences);
  }

  tick(state: SuitState, seconds: number) {
    this.previousAge = this.age;
    const hard = state.mode === 'Grounded' && state.touchdown !== null &&
      state.touchdown.speed >= tuning.landing.hardSpeed;
    // Leaving early lets the crouch play on while the next pose fades in over it.
    this.age = hard ? state.modeTime : state.mode === 'Grounded' ? Infinity : this.age+seconds;
    if (this.previousAge > this.age) this.previousAge = this.age;
  }

  /** `moving` hands the legs over early if the player runs out of the crouch. */
  apply(rig: PoseRig, alpha: number, ground: number, moving: number) {
    this.weight = this.fist = 0;
    const { hardHold, riseBlend, contactBlend } = suitTuning.animation;
    const end = hardHold+riseBlend;
    if (!(this.age < end+b.settle)) return;
    const age = lerp(this.previousAge,this.age,alpha);
    const down = contactBlend > 0 ? smoothstep(age,0,contactBlend) : 1;
    const rise = smoothstep(age,hardHold,end);
    const w = this.weight = ground*down*(1-smoothstep(age,end-b.settle,end+b.settle))*(1-moving);
    if (!w) return;

    // Sink past the crouch and come back, as the knees take the hit.
    const t = age/b.sinkSeconds;
    const sink = b.sink*t*Math.exp(1-t);
    const { hips, limbs } = rig;
    hips.position.y = lerp(hips.position.y,lerp(b.hips-sink,suitTuning.pivots.hips-b.standDrop,rise),w);
    const { ankle } = suitTuning.pivots;
    limbs.forEach((limb,i) => {
      const front = limb.sign > 0;
      const { foot } = this;
      if (front) {
        const step = smoothstep(rise,b.frontStep,1);
        foot.forward = b.frontReach*(1-step);
        foot.height = ankle+b.stepLift*Math.sin(Math.PI*step);
        foot.pitch = 0;
      } else {
        const step = smoothstep(rise,b.backStep,b.frontStep);
        foot.forward = -b.backReach*(1-step);
        foot.height = lerp(b.backHeight,ankle,step)+b.stepLift*Math.sin(Math.PI*step);
        foot.pitch = b.backPitch*(1-step);
      }
      this.legs.plant(hips,limb,foot,0,w,limb.sign*(front ? b.frontAcross : b.backAcross),
        (front ? b.kneeOut : b.backKneeOut)*(1-rise));
      const hold = w*(1-rise);
      const fingers = this.gloves[i];
      if (fingers) fingers[3] = hold;
      if (front) limb.elbow.quaternion.slerp(this.flex.setFromAxisAngle(X,degToRad(b.flungElbow)),hold);
      else {
        limb.collarbone.position.z -= b.shoulderReach*hold;
        this.fist = hold;
      }
    });
    // He lands with his head down, then raises it to look ahead.
    const bow = b.bow*(1-smoothstep(age,b.lookFrom,b.lookTo));
    rig.neck.quaternion.multiply(this.flex.setFromAxisAngle(X,-degToRad(bow)*w));
  }

  /** Two-bone arm that keeps the fist on one spot of ground while the body sinks and settles.
   * Runs once the spine has its final shape. */
  plantFist(rig: PoseRig) {
    const w = this.fist;
    if (!w) return;
    const { sign, arm, elbow, lowerArm, wrist } = rig.limbs.find(limb => limb.sign < 0)!;
    const shoulder = arm.parent!;
    shoulder.updateWorldMatrix(true,false);
    shoulder.worldToLocal(rig.model.localToWorld(this.goal.set(sign*b.fistAcross,b.fistHeight,-b.fistReach)));
    const upper = elbow.position.length(), lower = wrist.position.length();
    const length = clamp(this.goal.length(),Math.abs(upper-lower)+1,upper+lower-1);
    const bend = Math.PI-Math.acos(clamp((upper*upper+lower*lower-length*length)/(2*upper*lower),-1,1));
    this.flex.setFromAxisAngle(X,bend);
    this.line.copy(wrist.position).applyQuaternion(this.flex).add(elbow.position).normalize();
    arm.quaternion.slerp(this.reach.setFromUnitVectors(this.line,this.goal.normalize()),w);
    elbow.quaternion.slerp(this.flex,w);
    lowerArm.quaternion.slerp(this.reach.identity(),w);
    wrist.quaternion.slerp(this.reach,w);
  }
}
