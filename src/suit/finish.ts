import {
  Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshPhysicalMaterial,
  SRGBColorSpace, type Texture,
} from 'three/webgpu';
import type { SuitState } from '../flight/state';
import { suitTuning } from './suitTuning';
import { paintPanels } from './panels';
import { metals, project, size, tiles, type Metal, type Pair, type Tile } from './atlas';

export const lightSlots = ['off','eye','core','rim','accent','palm','sole'] as const;
export type Light = typeof lightSlots[number];
export type Tone = Metal | Light | 'shell' | 'plate' | 'joint' | 'edge' | 'recess';

export function finishUV(part: string, tone: Tone, angle: number | undefined, y: number): Pair {
  if (tone === 'shell' || tone === 'plate') {
    if (angle !== undefined && Object.hasOwn(tiles,part)) {
      const [x,v] = project(part as Tile,angle,y);
      return [x/size,v/size];
    }
    tone = 'red';
  }
  const metal = tone === 'edge' ? 'grey' : Object.hasOwn(suitTuning.metals,tone) ? tone as Metal : 'gap';
  return [(metals.indexOf(metal)+0.5)/metals.length,1984/size];
}

function texture(data: Uint8Array, srgb = false) {
  const map = new DataTexture(data,size,size);
  if (srgb) map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

function maps() {
  const count = size*size;
  const paint = new Uint8Array(count);
  const depth = new Float32Array(count);
  paintPanels(paint,depth,size);
  const colour = new Uint8Array(count*4);
  const finish = new Uint8Array(count*4);
  const normal = new Uint8Array(count*4);
  const palette = metals.map(name => {
    const m = suitTuning.metals[name];
    const c = new Color(m.colour).getHex();
    return [c>>16,(c>>8)&255,c&255,255,255*m.clearcoat,255*m.roughness,255*m.metalness];
  });
  for (let i=0; i<count; i++) {
    const index = i >= 1920*size ? Math.floor(i%size*metals.length/size) : paint[i]!;
    const p = palette[index]!;
    const j = i*4;
    colour[j]=p[0]!; colour[j+1]=p[1]!; colour[j+2]=p[2]!; colour[j+3]=255;
    finish[j]=p[4]!; finish[j+1]=p[5]!; finish[j+2]=p[6]!; finish[j+3]=255;
    // Central differences of the recessed seam profile in tangent space.
    const dx = (depth[i+1] ?? 0)-(depth[i-1] ?? 0);
    const dy = (depth[i+size] ?? 0)-(depth[i-size] ?? 0);
    const k = 127/Math.sqrt(1+dx*dx+dy*dy);
    normal[j]=Math.round(128+k*dx); normal[j+1]=Math.round(128+k*dy);
    normal[j+2]=Math.round(128+k); normal[j+3]=255;
  }
  return { colour: texture(colour,true), finish: texture(finish), normal: texture(normal) };
}

/** A second UV channel selects a texel per emitter type, independent of armour seams. */
export function createFinish(environment?: Texture) {
  const buffers = maps();
  const pixels = new Uint8Array(lightSlots.length*4);
  const emission = new DataTexture(pixels,lightSlots.length,1);
  emission.channel = 1;
  const { finish, lights } = suitTuning;
  const material = new MeshPhysicalMaterial({
    map: buffers.colour, metalness: 1, roughness: 1, clearcoat: 1,
    metalnessMap: buffers.finish, roughnessMap: buffers.finish, clearcoatMap: buffers.finish,
    clearcoatRoughness: finish.coatRoughness, normalMap: buffers.normal,
    clearcoatNormalMap: buffers.normal, envMap: environment ?? null, envMapIntensity: finish.environment,
    emissive: 0xffffff, emissiveMap: emission,
  });
  material.normalScale.setScalar(finish.seamDepth);
  material.clearcoatNormalScale.copy(material.normalScale);
  material.emissiveIntensity = Math.max(1,...lightSlots.map(slot=>slot==='off'?0:lights[`${slot}Power`]));
  let previous = -1;
  function illuminate(state?: Pick<SuitState,'mode'|'brakeTime'|'manoeuvre'>) {
    const palms = state?.mode === 'Hover' || state?.manoeuvre?.kind === 'stop' ||
      (state?.mode === 'Flight' && state.brakeTime > 0);
    const boots = state?.mode === 'Takeoff' || state?.mode === 'Hover' || state?.mode === 'Flight';
    const mask = Number(palms) + 2*Number(boots);
    if (previous === mask) return;
    previous = mask;
    lightSlots.forEach((slot,i)=>{
      if (slot === 'off') return;
      const on = slot === 'palm' ? palms : slot === 'sole' ? boots : true;
      const power = on ? lights[`${slot}Power`] : 0;
      const c = new Color(lights[slot]).multiplyScalar(255*power/material.emissiveIntensity);
      pixels.set([c.r,c.g,c.b,255],i*4);
    });
    emission.needsUpdate = true;
  }
  illuminate();
  function dispose() {
    for (const map of Object.values(buffers)) map.dispose();
    emission.dispose();
    material.dispose();
  }
  return { material, illuminate, dispose };
}
