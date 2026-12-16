import {
  AdditiveBlending, BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter,
  MathUtils, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Sprite, SpriteMaterial, Vector3, type Object3D,
} from 'three/webgpu';
import type { PoseRig } from './poses';
import type { MovingBackward } from './movingBackward';
import type { MovingSideways } from './movingSideways';
import { suitTuning } from './suitTuning';

const settings = suitTuning.poses.staticHover.jets;
const resolution = 64;
const { lerp } = MathUtils;
const down = new Vector3(0,-1,0);
const reverse = suitTuning.poses.movingBackward.jets;

// Two intersecting ribbons share a draw. Their long axis stays on the nozzle
// in 3D even if the camera looks at the side of the suit.
function plumeGeometry() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute([
    -0.5,0,0, 0.5,0,0, -0.5,-1,0, 0.5,-1,0,
    0,0,-0.5, 0,0,0.5, 0,-1,-0.5, 0,-1,0.5,
  ],3));
  geometry.setAttribute('uv',new Float32BufferAttribute([0,1,1,1,0,0,1,0, 0,1,1,1,0,0,1,0],2));
  geometry.setIndex([0,2,1,2,3,1,4,6,5,6,7,5]);
  return geometry;
}

/** Stationary and directional exhaust share the lenses and falloff texture. */
export class HoverJets {
  private readonly inverse = new Matrix4();
  private readonly direction = new Vector3();
  private readonly aim = new Quaternion();
  private readonly tint = new Color();
  private readonly geometry = plumeGeometry();
  private readonly map = new DataTexture(new Uint8Array(resolution*resolution*4),resolution,resolution);
  private readonly jets = Array.from({length:4}, () => {
    const sprite = new Sprite(new SpriteMaterial({
      map: this.map, blending: AdditiveBlending, transparent: true, depthWrite: false,
    }));
    sprite.center.set(0.5,1);
    sprite.visible = false;
    sprite.name = 'hover exhaust';
    const plume = new Mesh(this.geometry,new MeshBasicMaterial({
      map: this.map, blending: AdditiveBlending, transparent: true, depthWrite: false, side: DoubleSide,
    }));
    plume.material.forceSinglePass = true;
    plume.visible = false;
    return { sprite, plume, pulse: 0, lens: null as Object3D | null };
  });
  private taper = NaN;
  private softness = NaN;

  get drawCalls() {
    const {sprite,plume} = this.jets[0]!;
    return (Number(sprite.visible)+Number(plume.visible))*this.jets.length;
  }

  get triangles() {
    const {sprite,plume} = this.jets[0]!;
    return (2*Number(sprite.visible)+4*Number(plume.visible))*this.jets.length;
  }

  bind(rig: PoseRig) {
    this.map.magFilter = this.map.minFilter = LinearFilter;
    let i = 0;
    for (const limb of rig.limbs) {
      for (const node of [limb.wrist,limb.ankle]) {
        const jet = this.jets[i++]!;
        jet.lens = node.getObjectByName(node.name+' emitter')!;
        jet.plume.name = node.name+' plume';
      }
    }
  }

  correction(sign: number, pulse: number) {
    this.jets[sign < 0 ? 0 : 2]!.pulse = pulse;
  }

  private paint() {
    this.taper = settings.taper;
    this.softness = settings.softness;
    const pixels = this.map.image.data!;
    for (let y=0; y<resolution; y++) {
      const t = (y+0.5)/resolution;
      const width = Math.max(Number.EPSILON,1-(1-t)*this.taper);
      for (let x=0; x<resolution; x++) {
        const u = (2*(x+0.5)/resolution-1)/width;
        const intensity = t*Math.exp(-this.softness*u*u);
        const i = (y*resolution+x)*4;
        pixels[i] = pixels[i+1] = pixels[i+2] = 255;
        pixels[i+3] = 255*intensity;
      }
    }
    this.map.needsUpdate = true;
  }

  render(root: Object3D, weight: number, worldAligned: boolean, backward: MovingBackward,
         sideways: MovingSideways) {
    // Sideways is layered over backward, as it is in the pose.
    const across = sideways.weight, drive = 1-(1-backward.weight)*(1-across);
    const lateral = sideways.pose.jets;
    if ((weight || drive) && (settings.taper !== this.taper || settings.softness !== this.softness)) this.paint();
    for (const [i,jet] of this.jets.entries()) {
      const { sprite, plume, lens, pulse } = jet;
      sprite.visible = weight > 0 && !drive;
      plume.visible = drive > 0;
      if (!lens) continue;
      const palm = i%2 === 0;
      const sign = i < 2 ? -1 : 1;
      if (!palm) lens.quaternion.identity();
      if (!sprite.visible && !plume.visible) continue;
      if (!sprite.parent) root.add(sprite,plume);
      root.worldToLocal(lens.getWorldPosition(sprite.position));
      // Vector the nozzle inside the sole without forcing the ankle past its stop.
      if (!palm) {
        this.direction.copy(down);
        if (!worldAligned) this.direction.transformDirection(root.matrixWorld);
        this.direction.transformDirection(this.inverse.copy(lens.parent!.matrixWorld).invert());
        lens.quaternion.slerp(this.aim.setFromUnitVectors(down,this.direction),weight);
        if (backward.weight) {
          this.direction.copy(backward.exhaust).transformDirection(root.matrixWorld).transformDirection(this.inverse);
          lens.quaternion.slerp(this.aim.setFromUnitVectors(down,this.direction),backward.weight);
        }
        if (across) {
          sideways.exhaust(sign,root.quaternion,this.direction).transformDirection(root.matrixWorld)
            .transformDirection(this.inverse);
          lens.quaternion.slerp(this.aim.setFromUnitVectors(down,this.direction),across);
        }
      }
      const power = palm ? settings.palmPower : settings.bootPower;
      const length = palm ? settings.palmLength : settings.bootLength;
      const correction = 1 + pulse*settings.correctionPower;
      if (drive) {
        lens.updateWorldMatrix(false,false);
        this.direction.set(palm ? -1 : 0,palm ? 0 : -1,0).transformDirection(lens.matrixWorld)
          .transformDirection(this.inverse.copy(root.matrixWorld).invert());
        plume.position.copy(sprite.position);
        plume.quaternion.setFromUnitVectors(down,this.direction);
        // Carry the existing hover jet into the directional draw, so no
        // second, vertical flame is left behind when the limb swings up.
        const residual = weight*(1-drive)*correction;
        const back = backward.weight*(1-across);
        const work = back*(1+(palm ? backward.pulses[i/2]! : 0)*reverse.correctionPower);
        const role = sideways.role(sign);
        const push = Math.max(across,sideways.thrust-back)*(1+(palm ? sideways.pulses[i/2]! : 0)*lateral.correctionPower);
        const share = across/drive;
        const width = palm ? lerp(reverse.palmWidth,lateral.palmWidth,share) : lerp(reverse.bootWidth,lateral.bootWidth,share);
        plume.scale.set(width,length*residual+(palm ? reverse.palmLength : reverse.bootLength)*work+
          (palm ? role.palmLength : role.bootLength)*push,width);
        plume.material.color.set(reverse.colour).lerp(this.tint.set(lateral.colour),share)
          .multiplyScalar(power*residual+work*(palm ? reverse.palmPower : reverse.bootPower)+
            push*role.power*(palm ? lateral.palmPower : lateral.bootPower));
        continue;
      }
      sprite.material.color.set(settings.colour).multiplyScalar(power*weight*correction);
      sprite.scale.set(palm ? settings.palmWidth : settings.bootWidth,length*weight*correction,1);
    }
  }
}
