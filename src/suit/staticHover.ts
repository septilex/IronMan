import { MathUtils, Mesh, Quaternion, Vector3, type Object3D } from 'three/webgpu';
import { type SuitState } from '../flight/state';
import { setJoint } from './jointLimits';
import type { LimbChain, PoseRig } from './poses';
import { suitTuning } from './suitTuning';
import { HoverJets } from './hoverJets';
import type { MovingBackward } from './movingBackward';
import type { MovingSideways } from './movingSideways';
import type { HoverDrive } from './hoverDrive';

const h = suitTuning.poses.staticHover;
const motion = h.motion;
const { clamp, degToRad, lerp, smoothstep } = MathUtils;
const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), Z = new Vector3(0,0,1);
const tau = 2*Math.PI;

// Alternate short and long intervals. Sampling the animation clock directly makes
// inspection repeatable at any frame rate, even during an interrupted blend.
export function cycle(time: number, short: number, long: number, duration: number, swap = false) {
  const period = short + long;
  if (period <= 0 || duration <= 0) return 0;
  const t = Math.max(0, time) % period;
  const first = t < short;
  const remaining = first ? short-t : period-t;
  const p = clamp(1-remaining / Math.min(duration, first ? short : long), 0, 1);
  if (swap) return first ? smoothstep(p,0,1) : 1-smoothstep(p,0,1);
  return (first ? 1 : -1)*Math.sin(Math.PI*p)**2;
}

interface HoverLimb {
  chain: LimbChain;
  fingers: number[];
  shoulderY: number;
}

/** A visual layer over the ordinary moving hover. All transforms are local to
 * the sculpt and are resampled from the base pose, never accumulated. */
export class StaticHover {
  private active = false;
  private worldAligned = false;
  private age = 0;
  private previousAge = 0;
  private still = 0;
  private previousStill = 0;
  private rig!: PoseRig;
  private limbs: HoverLimb[] = [];
  private readonly target = new Quaternion();
  private readonly chest = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly down = new Vector3();
  private readonly jets = new HoverJets();
  weight = 0;

  get jetDrawCalls() { return this.jets.drawCalls; }
  get jetTriangles() { return this.jets.triangles; }

  bind(rig: PoseRig) {
    this.rig = rig;
    this.limbs = rig.limbs.map(chain => {
      const glove = chain.wrist.children.find(child => child instanceof Mesh);
      if (!(glove instanceof Mesh) || !glove.morphTargetInfluences) throw new Error('Missing glove shapes');
      return { chain, fingers: glove.morphTargetInfluences, shoulderY: chain.collarbone.position.y };
    });
    this.jets.bind(rig);
  }

  tick(hover: boolean, state: SuitState, dt: number, drive: HoverDrive) {
    this.previousAge = this.age;
    this.previousStill = this.still;
    if (hover) {
      this.worldAligned = state.mode === 'Hover' && suitTuning.animation.forcePose === 'Auto';
      // Lateral swings start from the relaxed pose. Only longitudinal travel
      // and climbing should bring in the swept-back moving-hover arms.
      const force = suitTuning.animation.forcePose;
      const target = force === 'moving backward' ? 0 : force !== 'Auto' ? 1 :
        1-smoothstep(Math.hypot(drive.speed.z,drive.speed.y),motion.stillSpeed,motion.movingSpeed);
      if (!this.active) {
        this.previousAge = this.age = 0;
        this.previousStill = this.still = target;
      }
      const step = motion.blendSeconds > 0 ? dt/motion.blendSeconds : 1;
      this.still += clamp(target-this.still,-step,step);
    }
    this.active = hover;
    if (motion.enabled) this.age += dt;
  }

  reset() {
    this.weight = 0;
    for (const {chain,fingers,shoulderY} of this.limbs) {
      chain.collarbone.position.y = shoulderY;
      chain.collarbone.quaternion.identity();
      chain.socket.quaternion.identity();
      fingers.fill(0);
    }
  }

  apply(alpha: number, hover: number, orientation: Quaternion) {
    const w = hover*lerp(this.previousStill,this.still,alpha);
    if (!w) {
      if (this.weight) this.reset();
      return;
    }
    this.weight = w;
    const time = motion.enabled ? lerp(this.previousAge,this.age,alpha) : 0;
    const swap = cycle(time,motion.swapMin,motion.swapMax,motion.swapSeconds,true);
    const legSwap = cycle(time-motion.legDelay,motion.swapMin,motion.swapMax,motion.swapSeconds,true);
    const glance = cycle(time,motion.lookMin,motion.lookMax,motion.lookSeconds);
    const breath = Math.sin(tau*motion.breathHz*time);
    const { hips, spine, neck } = this.rig;
    hips.position.y += w*motion.bobMm*Math.sin(tau*motion.bobHz*time);
    // Keep the authored standing angles independently inspectable. The pelvis
    // rocks under the rib cage as support transfers from one side to the other.
    const balance = h.balance;
    const shift = balance.strength;
    const pelvis = -balance.hipTilt*shift*(1-2*legSwap);
    const ribs = balance.ribTilt*shift*(1-2*swap);
    hips.rotateOnAxis(Z,degToRad(w*pelvis));
    setJoint(this.chest,-h.spineForward+motion.breathLean*breath,h.spineLeft*(1-2*swap),ribs-pelvis);
    spine.quaternion.slerp(this.chest,w);
    setJoint(this.target,-h.headDown+motion.chinLift*Math.abs(glance),-h.headRight*(1-2*swap)+motion.lookAngle*glance,0);
    neck.quaternion.slerp(this.target,w);

    for (const {chain,fingers,shoulderY} of this.limbs) {
      const {sign,collarbone,arm,elbow,lowerArm,wrist,socket,hip,knee,ankle} = chain;
      const left = sign < 0;
      const side = left ? swap : 1-swap;
      const leg = left ? legSwap : 1-legSwap;
      const a = h.left, b = h.right;
      const pulse = left
        ? cycle(time,motion.correctionMin,motion.correctionMax,motion.correctionSeconds)
        : cycle(time,motion.correctionMax,motion.correctionMin,motion.correctionSeconds);
      this.jets.correction(sign,pulse);
      const drop = lerp(a.collarDrop,b.collarDrop,side);
      collarbone.position.y = shoulderY + w*breath*motion.shoulderLiftMm;
      collarbone.quaternion.setFromAxisAngle(Z,-sign*degToRad(drop*w));

      // Transform gravity through the whole spine and the mirrored collar. Work
      // in the shoulder frame, so left/right use the same hinge convention.
      this.down.set(0,-1,0);
      if (this.worldAligned) this.down.applyQuaternion(this.inverse.copy(orientation).invert());
      this.down.applyAxisAngle(Z,-degToRad(pelvis)).applyQuaternion(this.inverse.copy(this.chest).invert());
      this.down.x *= sign;
      this.down.applyAxisAngle(Z,degToRad(drop));
      const reach = lerp(a.shoulderForward,b.shoulderForward,side);
      const spread = lerp(a.shoulderOut,b.shoulderOut,side);
      const flexion = degToRad(lerp(a.elbow,b.elbow,side) + pulse*motion.correctionAngle);
      const extension = degToRad(lerp(a.wristBack,b.wristBack,side) +
        shift*lerp(balance.lowWrist,balance.highWrist,side));
      setJoint(this.target,reach,0,spread);
      this.down.applyQuaternion(this.inverse.copy(this.target).invert());

      // Solve the free upper-arm roll for the requested wrist extension, then
      // pronate the forearm so the actual palm normal (-X) points down.
      const {x,y,z} = this.down;
      const plane = Math.hypot(x,z)*Math.sin(flexion);
      const ratio = plane ? (-Math.sin(extension)-y*Math.cos(flexion))/plane : 0;
      const limit = suitTuning.animation.limits;
      const maxRoll = degToRad(Math.max(0,limit.shoulder.twist-motion.rollMargin));
      const roll = clamp(Math.atan2(z,-x)-Math.asin(clamp(ratio,-1,1)),-maxRoll,maxRoll);
      arm.quaternion.slerp(this.target.multiply(this.inverse.setFromAxisAngle(Y,roll)),w);
      elbow.quaternion.slerp(this.target.setFromAxisAngle(X,flexion),w);
      this.down.applyAxisAngle(Y,-roll).applyAxisAngle(X,-flexion);
      const twist = Math.atan2(this.down.z,-this.down.x);
      const maxTwist = degToRad(Math.max(0,limit.forearm.twist-motion.rollMargin));
      lowerArm.quaternion.slerp(this.target.setFromAxisAngle(Y,clamp(twist,-maxTwist,maxTwist)),w);
      const bend = Math.asin(clamp(-this.down.y,-1,1));
      wrist.quaternion.slerp(this.target.setFromAxisAngle(Z,bend),w);
      const curl = lerp(a.fingerCurl,b.fingerCurl,side)+motion.fingerFlex*pulse;
      fingers[0] = w;
      fingers[1] = w*Math.tan(degToRad(curl));
      fingers[2] = w*(lerp(a.fingerSpread,b.fingerSpread,side)-suitTuning.armour.fingerSpread);

      // Remove the sculpt's built-in A-stance before measuring hip abduction.
      const size = suitTuning.proportions;
      const rest = Math.atan2((size.ankleSpacing-size.hipSpacing)/2,suitTuning.pivots.hips-suitTuning.pivots.ankle);
      socket.quaternion.setFromAxisAngle(Z,(-sign*rest-degToRad(pelvis))*w);
      const lift = shift*(1-leg);
      setJoint(this.target,lerp(a.hipForward,b.hipForward,leg)+lift*balance.kneeLift,0,lerp(a.hipOut,b.hipOut,leg));
      hip.quaternion.slerp(this.target,w);
      knee.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(lerp(a.knee,b.knee,leg)+lift*balance.kneeFold)),w);
      ankle.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(lerp(a.toesDown,b.toesDown,leg))),w);
    }
  }

  updateJets(root: Object3D, backward: MovingBackward, sideways: MovingSideways) {
    this.jets.render(root,this.weight,this.worldAligned,backward,sideways);
  }
}
