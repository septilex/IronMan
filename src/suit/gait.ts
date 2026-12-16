import { MathUtils, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { blend } from '../flight/math';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import { setJoint, splitJoint } from './jointLimits';
import { LegSolver, type Foot } from './legs';
import type { PoseRig } from './poses';
import { suitTuning } from './suitTuning';

const g = suitTuning.poses.gait;
const { clamp, degToRad, lerp, radToDeg, smoothstep } = MathUtils;
const X = new Vector3(1,0,0), Y = new Vector3(0,1,0), up = new Vector3(0,1,0);
const tau = 2*Math.PI;

type Style = Omit<typeof g.walk,'swing'>;
const mix = (key: keyof Style, run: number) => lerp(g.walk[key],g.run[key],run);

/** Metres covered by a full cycle, i.e. two steps. */
export function strideLength(speed: number) {
  const { walkSpeed, runSpeed } = tuning.ground;
  if (speed <= walkSpeed) return g.walk.stride*lerp(g.shortStride,1,speed/walkSpeed);
  return lerp(g.walk.stride,g.run.stride,(speed-walkSpeed)/(runSpeed-walkSpeed));
}

/** Share of the cycle a foot is planted. A leg only reaches so far, so between walk and
 * run it is the distance covered on one foot that blends, not the share itself. */
export function dutyFactor(stride: number, run: number) {
  const reach = lerp(g.walk.duty*g.walk.stride,g.run.duty*g.run.stride,run);
  return Math.min(g.walk.duty,reach/stride);
}

/** Where a foot belongs at this point of its cycle. It lands at 0, and while it is
 * planted the ball moves back at exactly ground speed, so it stays put in the world. */
export function footAt(phase: number, stride: number, run: number, out: Foot): Foot {
  const t = phase-Math.floor(phase);
  const duty = dutyFactor(stride,run);
  const travel = 1000*stride*duty;
  const strike = mix('strikePitch',run), off = mix('toeOffPitch',run);
  if (t < duty) {
    const s = t/duty;
    const pitch = s < g.flatFrom ? strike*(1-s/g.flatFrom) : off*smoothstep(s,g.heelRise,1);
    return contact(mix('lead',run)+travel*(0.5-s),pitch,out);
  }
  // Swing from toe-off, through the recovery and the knee drive, to the next strike.
  // Carrying part of the ground speed through both ends trails the foot behind at
  // first and draws it back before it lands.
  const s = (t-duty)/(1-duty);
  const carry = -1000*stride*(1-duty)*mix('carry',run);
  contact(mix('lead',run)-travel/2,off,out);
  path[0]!.splice(0,4,0,out.forward,out.height,off);
  g.walk.swing.forEach((key,i) => key.forEach((value,j) => {
    path[i+1]![j] = lerp(value,g.run.swing[i]![j]!,run);
  }));
  contact(mix('lead',run)+travel/2,strike,out);
  path[3]!.splice(0,4,1,out.forward,out.height,strike);
  out.forward = along(s,1,carry);
  out.height = along(s,2,0);
  out.pitch = along(s,3,0);
  out.planted = false;
  return out;
}

const path = Array.from({length:4},() => [0,0,0,0]);
/** Smooth curve through the swing's keys, leaving and arriving at slope `ends`. */
function along(s: number, channel: number, ends: number) {
  const i = s < path[1]![0]! ? 0 : s < path[2]![0]! ? 1 : 2;
  const slope = (k: number) => k === 0 || k === 3 ? ends :
    (path[k+1]![channel]!-path[k-1]![channel]!)/(path[k+1]![0]!-path[k-1]![0]!);
  const from = path[i]!, to = path[i+1]!, span = to[0]!-from[0]!;
  const u = (s-from[0]!)/span, u2 = u*u, u3 = u2*u;
  return (2*u3-3*u2+1)*from[channel]!+(u3-2*u2+u)*span*slope(i)+
    (3*u2-2*u3)*to[channel]!+(u3-u2)*span*slope(i+1);
}

/** Roll over the ball when the heel is up, over the heel when the toes are up. */
function contact(ball: number, pitch: number, out: Foot): Foot {
  const a = degToRad(pitch), { ankle } = suitTuning.pivots;
  const pivot = pitch > 0 ? g.ball : -g.heel;
  out.forward = ball-g.ball+pivot-pivot*Math.cos(a)+ankle*Math.sin(a);
  out.height = ankle*Math.cos(a)+pivot*Math.sin(a);
  out.pitch = pitch;
  out.planted = true;
  return out;
}

/** A jolt that starts as either foot lands and is gone before the next one does. */
function footfall(phase: number) {
  const since = 2*phase-Math.floor(2*phase), u = since/g.joltShare;
  return u*Math.exp(1-u)*(1-since);
}

/** Walk and run. Phase advances with distance covered, never with time. */
export class Gait {
  phase = 0;
  private previousPhase = 0;
  private speed = 0;
  private previousSpeed = 0;
  private turn = 0;
  private previousTurn = 0;
  private reversed = false;
  private skid = 0;
  private previousSkid = 0;
  private skidSide = -1;
  private skidding = false;
  private airborne = true;
  private age = 0;
  private previousAge = 0;
  private absorb = 0;
  private gloves: (number[] | undefined)[] = [];
  private readonly target = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly thigh = new Quaternion();
  private readonly local = new Vector3();
  private readonly legs = new LegSolver();
  private readonly angles = new Vector3();
  private readonly foot: Foot = { forward: 0, height: 0, pitch: 0, planted: true };
  weight = 0;
  /** How hard the last footfall is still landing, 0 to 1. */
  impact = 0;
  /** Unmet leg reach, left then right, in mm. Zero while the feet really meet the ground. */
  readonly short = [0,0];

  bind(rig: PoseRig) {
    this.gloves = rig.limbs.map(({ wrist }) =>
      wrist.children.find((child): child is Mesh => child instanceof Mesh)?.morphTargetInfluences);
  }

  tick(state: SuitState, level: Quaternion, seconds: number, dt: number) {
    this.previousPhase = this.phase;
    this.previousSpeed = this.speed;
    this.previousTurn = this.turn;
    this.previousSkid = this.skid;
    this.previousAge = this.age;
    this.impact = 0;
    if (state.mode !== 'Grounded') {
      // Hold the stride still while the air pose takes over from it.
      this.airborne = true;
      return;
    }
    const landed = this.airborne;
    this.airborne = false;
    this.age = state.modeTime;
    if (this.age < this.previousAge) this.previousAge = this.age;
    this.absorb = state.touchdown && state.touchdown.speed < tuning.landing.hardSpeed
      ? Math.min(g.absorbMax,g.absorbPerSpeed*state.touchdown.speed) : 0;

    const speed = Math.hypot(state.velocity.x,state.velocity.z);
    // Travel direction in the suit's own frame, positive to the right.
    if (speed > g.restSpeed) {
      this.local.copy(state.velocity).setY(0)
        .applyQuaternion(this.inverse.copy(state.orientation).multiply(level).invert());
      let turn = Math.atan2(this.local.x,-this.local.z);
      // Backing away runs the same cycle in reverse. The gap stops it flickering.
      const limit = degToRad(g.maxTurn+(this.reversed ? -g.turnGap : g.turnGap));
      this.reversed = Math.abs(turn) > limit;
      if (this.reversed) turn -= Math.sign(turn)*Math.PI;
      // Hips can only swing round so fast, however suddenly the direction flips.
      const most = degToRad(g.turnRate)*seconds;
      this.turn += this.speed ? clamp((turn-this.turn)*blend(g.turnResponse,seconds),-most,most) : turn-this.turn;
    }
    // Skid when the ground takes speed off faster than a runner could step it off.
    const loss = dt > 0 && !landed ? (this.speed-speed)/dt : 0;
    const skidding = loss > g.skid.threshold && speed > g.skid.minSpeed && !this.reversed;
    if (skidding && !this.skidding) this.skidSide = Math.cos(tau*this.phase) > 0 ? -1 : 1;
    this.skidding = skidding;
    this.skid += (Number(skidding)-this.skid)*blend(skidding ? g.skid.response : g.skid.release,seconds);
    this.speed = speed;
    this.phase += (this.reversed ? -1 : 1)*speed*seconds/strideLength(speed);
    this.impact = footfall(this.phase)*Math.min(1,speed/tuning.ground.runSpeed)*(1-this.skid);
  }

  apply(rig: PoseRig, alpha: number, weight: number) {
    const w = this.weight = weight;
    this.short[0] = this.short[1] = 0;
    if (!w) return;
    const phase = lerp(this.previousPhase,this.phase,alpha);
    const speed = lerp(this.previousSpeed,this.speed,alpha);
    const turn = lerp(this.previousTurn,this.turn,alpha);
    const k = smoothstep(lerp(this.previousSkid,this.skid,alpha),0,1);
    const run = smoothstep(speed,tuning.ground.walkSpeed,tuning.ground.runSpeed);
    const pace = clamp(speed/tuning.ground.walkSpeed,0,1)*(1-k);
    const stride = strideLength(speed);
    const { hips, spine, torso, neck } = rig;
    // +1 with the left leg leading, -1 with the right. At a run the knee drives
    // through well before the foot lands, and the arms go with the knee.
    const left = Math.cos(tau*(phase+mix('armLead',run)));

    // A walk vaults over the planted leg. A run sinks onto it and springs off.
    const beat = Math.cos(2*tau*(phase-dutyFactor(stride,run)/2));
    const t = lerp(this.previousAge,this.age,alpha)/g.absorbSeconds;
    const knees = this.absorb*t*Math.exp(1-t);
    const drop = lerp(mix('drop',run),g.skid.drop,k)-pace*mix('bounce',run)*beat+knees;
    const sway = pace*mix('sway',run)*Math.sin(tau*phase);
    this.local.set(-sway*Math.cos(turn),suitTuning.pivots.hips-drop,-sway*Math.sin(turn));
    hips.position.lerp(this.local,w);

    const pelvis = -degToRad(pace*mix('pelvisTurn',run))*left;
    const lean = degToRad(lerp(pace*mix('lean',run),-g.skid.lean,k));
    this.target.setFromAxisAngle(Y,-turn+pelvis).multiply(this.thigh.setFromAxisAngle(X,-lean*g.pelvisLean));
    hips.quaternion.slerp(this.target,w);
    // The chest turns against the pelvis, and back towards where the player looks.
    const chest = clamp(radToDeg(turn-pelvis)+pace*mix('chestTurn',run)*left,-g.maxTwist,g.maxTwist);
    const hunch = (1-k)*(mix('hunch',run)+pace*mix('jolt',run)*footfall(phase));
    // The weight rolls over whichever leg is carrying it.
    const roll = pace*mix('chestRoll',run)*Math.sin(tau*phase);
    setJoint(this.target,-radToDeg(lean*(1-g.pelvisLean))-knees*g.absorbFold-hunch,chest,roll);
    spine.quaternion.slerp(this.target,w);
    this.target.copy(hips.quaternion).multiply(spine.quaternion).multiply(torso.quaternion).invert();
    splitJoint(this.target,this.angles);
    const { pitch, turn: look } = suitTuning.animation.limits.head;
    setJoint(this.target,clamp(this.angles.x,2-pitch,pitch-2),clamp(this.angles.y,2-look,look-2),this.angles.z);
    neck.quaternion.slerp(this.target,w*g.headSteady);

    rig.limbs.forEach((limb,i) => {
      const { sign, collarbone, arm, elbow, lowerArm, wrist } = limb;
      const foot = footAt(sign < 0 ? phase : phase+0.5,stride,run,this.foot);
      if (k) {
        const front = sign === this.skidSide;
        foot.forward = lerp(foot.forward,front ? g.skid.front : -g.skid.back,k);
        foot.height = lerp(foot.height,suitTuning.pivots.ankle,k);
        foot.pitch *= 1-k;
      }
      const short = this.legs.plant(rig.hips,limb,foot,turn,w,
        sign*lerp(mix('track',run),g.skid.track,k)/2,mix('toeOut',run));
      collarbone.position.y += w*mix('shrug',run);
      collarbone.position.z -= w*(1-k)*mix('roundShoulders',run);
      if (foot.planted) this.short[i] = short;

      // Each arm swings with the opposite leg.
      const swing = sign < 0 ? -left : left;
      const lead = sign === this.skidSide ? -1 : 1;
      setJoint(this.target,
        lerp(mix('armCentre',run)+pace*mix('armSwing',run)*swing,g.skid.armReach+lead*g.skid.armUneven,k),
        lerp(mix('armRoll',run),0,k),lerp(mix('armSpread',run),g.skid.armSpread,k));
      arm.quaternion.slerp(this.target,w);
      const bend = lerp(mix('elbow',run)+pace*mix('elbowSwing',run)*swing,g.skid.elbow,k);
      elbow.quaternion.slerp(this.target.setFromAxisAngle(X,degToRad(bend)),w);
      lowerArm.quaternion.slerp(this.target.identity(),w);
      wrist.quaternion.slerp(this.target,w);
      const fingers = this.gloves[i];
      if (fingers) {
        const clench = 1-k, open = w*k;
        fingers[0] = open;
        fingers[1] = open*Math.tan(degToRad(g.skid.fist));
        fingers[2] = -open*g.skid.closed;
        fingers[3] = w*clench;
      }
    });
  }
}

/** Rotation that stands the drawn suit upright inside a tilted capsule. */
export function uprightLevel(orientation: Quaternion, out: Quaternion, local: Vector3) {
  local.copy(up).applyQuaternion(out.copy(orientation).invert());
  return out.setFromUnitVectors(up,local);
}
