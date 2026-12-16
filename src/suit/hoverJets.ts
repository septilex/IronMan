import {
  AdditiveBlending, BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, LinearFilter,
  MathUtils, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Sprite, SpriteMaterial, Vector3, type Object3D,
} from 'three/webgpu';
import type { PoseRig } from './poses';
import type { MovingBackward } from './movingBackward';
import type { MovingSideways } from './movingSideways';
import { suitTuning } from './suitTuning';

const settings = suitTuning.poses.staticHover.jets;
const upright = suitTuning.poses.staticHover.tall.jets;
const glide = suitTuning.poses.staticHover.poised.jets;
const resolution = 64;
const { lerp, smoothstep } = MathUtils;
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
  private readonly hue = new Color();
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
    return { sprite, plume, pulse: 0, open: 1, lens: null as Object3D | null };
  });
  /** 0..1 on the way down to a landing, when the jets burn hard against the fall. */
  approach = 0;
  /** 0..1 while standing tall, which rests the palms and stretches the boot jets. */
  tall = 0;
  /** 0..1 in the poised rest: short palm flares, and boot jets that trail behind him. */
  poised = 0;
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

  /** `open` is 0 for a fist, whose palm stays dark in the poised rest. */
  hand(sign: number, pulse: number, open: number) {
    Object.assign(this.jets[sign < 0 ? 0 : 2]!,{pulse,open});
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
        // White-hot down the middle, cooling to the flame's own colour at the edges and tip.
        const heat = smoothstep(intensity,0.15,0.75);
        pixels[i] = 255;
        pixels[i+1] = 255*lerp(settings.edgeGreen,1,heat);
        pixels[i+2] = 255*lerp(settings.edgeBlue,1,heat);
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
    const tall = this.tall*(1-this.approach), poised = this.poised*(1-this.approach);
    for (const [i,jet] of this.jets.entries()) {
      const { sprite, plume, lens, pulse, open } = jet;
      plume.visible = drive > 0 || (weight > 0 && poised > 0);
      sprite.visible = weight > 0 && !plume.visible;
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
        lens.quaternion.slerp(this.aim.setFromUnitVectors(down,this.direction),weight*(1-poised*glide.alongSole));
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
      const mix = (thrust: number, stand: number, rare: number) => thrust*(1-tall-poised)+stand*tall+rare*poised;
      const power = palm ? mix(settings.palmPower,0,glide.palmPower*open) : mix(settings.bootPower,upright.bootPower,glide.bootPower);
      const length = palm ? mix(settings.palmLength,0,glide.palmLength*open) : mix(settings.bootLength,upright.bootLength,glide.bootLength);
      const correction = (1 + pulse*settings.correctionPower)*lerp(1,suitTuning.animation.landingFlare,this.approach);
      this.hue.set(settings.colour).lerp(this.tint.set(upright.colour),tall).lerp(this.tint.set(glide.colour),poised);
      if (plume.visible) {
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
        const share = drive && across/drive;
        const still = palm ? settings.palmWidth : settings.bootWidth;
        const moving = palm ? lerp(reverse.palmWidth,lateral.palmWidth,share) : lerp(reverse.bootWidth,lateral.bootWidth,share);
        const width = poised ? lerp(still,moving,drive) : moving;
        plume.scale.set(width,length*residual+(palm ? reverse.palmLength : reverse.bootLength)*work+
          (palm ? role.palmLength : role.bootLength)*push,width);
        plume.material.color.set(reverse.colour).lerp(this.tint.set(lateral.colour),share)
          .lerp(this.hue,poised*(1-drive)).multiplyScalar(power*residual+work*(palm ? reverse.palmPower : reverse.bootPower)+
            push*role.power*(palm ? lateral.palmPower : lateral.bootPower));
        continue;
      }
      sprite.material.color.copy(this.hue).multiplyScalar(power*weight*correction);
      sprite.scale.set(palm ? settings.palmWidth : lerp(settings.bootWidth,upright.bootWidth,tall),length*weight*correction,1);
    }
  }
}
