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

type Style = 'thrust' | 'tall' | 'poised';
/** One lap of rests. `right` swaps the sides over. Neighbours differ in style or side, never
 * both, and six ordinary rests separate the rarer poised ones. */
const lap: readonly { style: Style; right: boolean }[] = [
  ['thrust',0],['thrust',1],['poised',1],['tall',1],['tall',0],['thrust',0],['thrust',1],
  ['tall',1],['tall',0],['poised',0],['thrust',0],['thrust',1],['tall',1],['tall',0],
].map(([style,right]) => ({ style: style as Style, right: right === 1 }));

/** How much of each style shows, and which side leads, easing over the end of every rest. */
function restAt(time: number) {
  const t = Math.max(0,time), index = Math.floor(t/motion.restSeconds);
  const now = lap[index%lap.length]!, next = lap[(index+1)%lap.length]!;
  const p = smoothstep(t-index*motion.restSeconds,motion.restSeconds-motion.swapSeconds,motion.restSeconds);
  const share = (style: Style) => lerp(Number(now.style === style),Number(next.style === style),p);
  return { swap: lerp(Number(now.right),Number(next.right),p), tall: share('tall'), poised: share('poised') };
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
    this.weight = this.jets.tall = this.jets.poised = 0;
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
    // The legs follow the arms and chest a moment later.
    const {swap,tall,poised} = restAt(time), late = restAt(time-motion.legDelay), legSwap = late.swap;
    const mix = (thrust: number, upright: number, rare: number) => thrust*(1-tall-poised)+upright*tall+rare*poised;
    const hanging = tall+poised;
    this.jets.tall = tall;
    this.jets.poised = poised;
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
    const s = h.tall, o = h.poised;
    const turned = 1-2*swap;
    setJoint(this.chest,-mix(h.spineForward,s.spineForward,o.spineForward)+motion.breathLean*breath,
      mix(h.spineLeft,s.spineLeft,o.spineLeft)*turned,ribs-pelvis);
    spine.quaternion.slerp(this.chest,w);
    setJoint(this.target,-mix(h.headDown,s.headDown,o.headDown)+motion.chinLift*Math.abs(glance),
      -mix(h.headRight,s.headRight,o.headRight)*turned+motion.lookAngle*glance,0);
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
      this.target.multiply(this.inverse.setFromAxisAngle(Y,roll));
      // Palms that are not holding him up need no solving: their angles are used as they are.
      const c = s.left, d = s.right;
      const hang = (key: keyof typeof c) => hanging &&
        (lerp(c[key],d[key],side)*tall+lerp(o.left[key],o.right[key],side)*poised)/hanging;
      arm.quaternion.slerp(this.target.slerp(setJoint(this.inverse,hang('shoulderForward'),hang('armRoll'),hang('shoulderOut')),hanging),w);
      elbow.quaternion.slerp(this.target.setFromAxisAngle(X,lerp(flexion,degToRad(hang('elbow')),hanging)),w);
      this.down.applyAxisAngle(Y,-roll).applyAxisAngle(X,-flexion);
      const twist = Math.atan2(this.down.z,-this.down.x);
      const maxTwist = degToRad(Math.max(0,limit.forearm.twist-motion.rollMargin));
      lowerArm.quaternion.slerp(this.target.setFromAxisAngle(Y,lerp(clamp(twist,-maxTwist,maxTwist),degToRad(hang('palmTurn')),hanging)),w);
      const bend = Math.asin(clamp(-this.down.y,-1,1));
      wrist.quaternion.slerp(this.target.setFromAxisAngle(Z,lerp(bend,degToRad(hang('wristBack')),hanging)),w);
      const clench = hanging*hang('clench'), open = w*(1-clench);
      const curl = lerp(a.fingerCurl,b.fingerCurl,side)+motion.fingerFlex*pulse;
      this.jets.hand(sign,pulse,1-clench);
      fingers[0] = open;
      fingers[1] = open*Math.tan(degToRad(curl));
      fingers[2] = open*(lerp(a.fingerSpread,b.fingerSpread,side)-suitTuning.armour.fingerSpread);
      fingers[3] = w*clench;

      // Remove the sculpt's built-in A-stance before measuring hip abduction.
      const size = suitTuning.proportions;
      const rest = Math.atan2((size.ankleSpacing-size.hipSpacing)/2,suitTuning.pivots.hips-suitTuning.pivots.ankle);
      socket.quaternion.setFromAxisAngle(Z,(-sign*rest-degToRad(pelvis))*w);
      const lift = shift*(1-leg);
      const stand = (key: 'hipForward' | 'hipOut' | 'knee' | 'toesDown', extra = 0) =>
        (lerp(a[key],b[key],leg)+extra)*(1-late.tall-late.poised)+lerp(c[key],d[key],leg)*late.tall+
        lerp(o.left[key],o.right[key],leg)*late.poised;
      setJoint(this.target,stand('hipForward',lift*balance.kneeLift),0,stand('hipOut'));
      hip.quaternion.slerp(this.target,w);
      knee.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(stand('knee',lift*balance.kneeFold))),w);
      ankle.quaternion.slerp(this.target.setFromAxisAngle(X,-degToRad(stand('toesDown'))),w);
    }
  }

  updateJets(root: Object3D, backward: MovingBackward, sideways: MovingSideways, approach: number) {
    this.jets.approach = approach;
    this.jets.render(root,Math.max(this.weight,approach),this.worldAligned,backward,sideways);
  }
}
