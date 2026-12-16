import { MathUtils, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Material, type Object3D } from 'three/webgpu';
import type { PoseRig } from './poses';
import { suitTuning } from './suitTuning';

const { clamp, degToRad, radToDeg } = MathUtils;
const settings = suitTuning.animation;
const Y = new Vector3(0, 1, 0);
const axis = new Vector3();
const rotation = new Quaternion();
const epsilon = 1e-10;

/** Anatomical rest is the unrotated local rig, before applying the display stance.
 * Swing is the shortest rotation away from Y, expressed as X/Z rotation-vector
 * components in degrees. Twist is the remaining signed rotation about local Y. */
export function splitJoint(q: Quaternion, out: Vector3) {
  const { x, y, z, w } = q;
  const n = Math.hypot(w, y);
  if (n < epsilon) {
    // A half turn across the bone has no unique twist. Keep its swing axis.
    return out.set(x, 0, z).normalize().multiplyScalar(180);
  }
  const sx = (x*w + z*y) / n;
  const sz = (z*w - x*y) / n;
  const length = Math.hypot(sx, sz);
  const scale = length < epsilon ? 0 : radToDeg(2*Math.atan2(length, n)) / length;
  const twist = 2*Math.atan2(w < 0 ? -y : y, Math.abs(w));
  return out.set(sx*scale, radToDeg(twist), sz*scale);
}

export function setJoint(q: Quaternion, x: number, twist: number, z: number) {
  const angle = Math.hypot(x, z);
  if (angle > epsilon) {
    axis.set(x/angle, 0, z/angle);
    q.setFromAxisAngle(axis, degToRad(Math.min(180, angle)));
  } else q.identity();
  return q.multiply(rotation.setFromAxisAngle(Y, degToRad(twist))).normalize();
}

/** Rotate the two-bone bend plane about the requested shoulder-to-hand or
 * hip-to-foot line. This preserves both the endpoint and the authored flexion.
 * Parent space is mirrored at the shoulder / hip socket, never at the hinge. */
export class BendPlane {
  private readonly line = new Vector3();
  private readonly pole = new Vector3();
  private readonly normal = new Vector3();
  private readonly bend = new Vector3();
  private readonly correction = new Quaternion();

  aim(upper: Object3D, hinge: Object3D, end: Object3D, arm: boolean) {
    const p = settings.poles;
    if (arm) this.pole.set(0, -p.elbowDown, p.elbowBack);
    else this.pole.set(p.kneeOut, 0, -p.kneeForward);
    this.pole.normalize();
    this.line.copy(end.position).applyQuaternion(hinge.quaternion).add(hinge.position)
      .applyQuaternion(upper.quaternion).normalize();
    this.normal.set(arm ? 1 : -1, 0, 0).applyQuaternion(upper.quaternion);
    this.bend.crossVectors(this.line, this.normal).normalize();
    this.normal.crossVectors(this.line, this.bend);
    // Leave the projection unnormalised. At straight extension or near a
    // collinear pole the anatomical hinge plane stays defined, without a flip.
    const weight = clamp(p.influence, 0, 1);
    const along = Math.max(0, this.bend.dot(this.pole));
    const across = this.normal.dot(this.pole);
    const turn = Math.atan2(weight*across, Math.max(epsilon, 1-weight + weight*along));
    upper.quaternion.premultiply(this.correction.setFromAxisAngle(this.line, turn));
  }
}

/** Final pass on the rendered rig. Neither the simulation root nor the whole-body
 * orientation of the pelvis is an anatomical joint. */
export class JointLimits {
  readonly hits = new Set<Object3D>();
  private readonly angles = new Vector3();
  private readonly total = new Quaternion();
  private readonly red = new MeshBasicMaterial({ toneMapped: false });
  private readonly highlighted = new Map<Mesh, Material | Material[]>();

  private limit(q: Quaternion, minX: number, maxX: number, minZ: number, maxZ: number, twist = 0) {
    const a = splitJoint(q, this.angles);
    const x = clamp(a.x, minX, maxX);
    const y = clamp(a.y, -twist, twist);
    const z = clamp(a.z, minZ, maxZ);
    if (Math.max(Math.abs(x-a.x), Math.abs(y-a.y), Math.abs(z-a.z)) > epsilon) {
      setJoint(q, x, y, z);
      return true;
    }
    // Reaching a movable axis's end stop also counts. A locked axis at zero does not.
    return (minX < maxX && (x <= minX+epsilon || x >= maxX-epsilon)) ||
      (minZ < maxZ && (z <= minZ+epsilon || z >= maxZ-epsilon)) ||
      (twist > 0 && Math.abs(y) >= twist-epsilon);
  }

  private chain(base: Object3D, tip: Object3D, share: number, min: number, max: number, side: number, turn: number) {
    this.total.multiplyQuaternions(base.quaternion, tip.quaternion);
    if (this.limit(this.total, min, max, -side, side, turn)) {
      this.hits.add(base);
      this.hits.add(tip);
    }
    base.quaternion.identity().slerp(this.total, clamp(share, 0, 1));
    tip.quaternion.copy(base.quaternion).invert().multiply(this.total);
  }

  clear() {
    this.hits.clear();
    for (const [mesh, material] of this.highlighted) mesh.material = material;
    this.highlighted.clear();
  }

  /** Spread the bend along the spine. Safe to repeat, so a hand can be placed from the final chest. */
  shareSpine(rig: PoseRig) {
    const { spine } = settings.limits;
    this.chain(rig.spine, rig.torso, settings.spineShare, -spine.forward, spine.backward, spine.side, spine.twist);
  }

  apply(rig: PoseRig) {
    this.clear();
    const { head, shoulder, elbow, forearm, wrist, hip, knee, ankle } = settings.limits;
    this.shareSpine(rig);
    this.chain(rig.neck, rig.head, settings.neckShare, -head.pitch, head.pitch, head.tilt, head.turn);
    for (const limb of rig.limbs) {
      const { arm, lowerArm, hip: thigh, knee: shin, ankle: foot } = limb;
      if (this.limit(arm.quaternion, -shoulder.backward, shoulder.forward, -shoulder.across, shoulder.out, shoulder.twist))
        this.hits.add(arm);
      if (this.limit(limb.elbow.quaternion, 0, elbow.bend, 0, 0)) this.hits.add(limb.elbow);
      if (this.limit(lowerArm.quaternion, 0, 0, 0, 0, forearm.twist)) this.hits.add(lowerArm);
      if (this.limit(limb.wrist.quaternion, -wrist.side, wrist.side, -wrist.bend, wrist.bend)) this.hits.add(limb.wrist);
      if (this.limit(thigh.quaternion, -hip.backward, hip.forward, -hip.in, hip.out, hip.twist)) this.hits.add(thigh);
      if (this.limit(shin.quaternion, -knee.bend, 0, 0, 0)) this.hits.add(shin);
      if (this.limit(foot.quaternion, -ankle.down, ankle.up, -ankle.side, ankle.side)) this.hits.add(foot);
    }
    if (settings.showJointLimits && this.hits.size) {
      this.red.color.set(settings.limitColour);
      for (const joint of this.hits) {
        // The elbow hinge and the forearm swivel share one rigid shell.
        const shell = joint.children.find(node => node instanceof Mesh) ??
          joint.children[0]?.children.find(node => node instanceof Mesh);
        if (shell instanceof Mesh && !this.highlighted.has(shell)) {
          this.highlighted.set(shell, shell.material);
          shell.material = this.red;
        }
      }
    }
  }
}
