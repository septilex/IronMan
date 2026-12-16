import {
  Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshPhysicalMaterial,
  SRGBColorSpace, type Texture,
} from 'three/webgpu';
import type { SuitState } from '../flight/state';
import { suitTuning } from './suitTuning';
import { paintPanels } from './panels';
import { density, metals, project, size, swatches, tiles, type Metal, type Pair, type Tile } from './atlas';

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
  return [(metals.indexOf(metal)+0.5)/metals.length,(swatches+size)/2/size];
}

function texture(data: Uint8Array, srgb = false) {
  const map = new DataTexture(data,size,size);
  if (srgb) map.colorSpace = SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

/** Average height within `reach` mm of every pixel in a tile: two box blurs, along then up. */
function smooth(height: Float32Array, tile: Tile, reach: number) {
  const [x0,y0,w,h] = tiles[tile], [px,py] = density(tile);
  let from = new Float32Array(w*h), to = new Float32Array(w*h);
  for (let y=0;y<h;y++) from.set(height.subarray((y+y0)*size+x0,(y+y0)*size+x0+w),y*w);
  const clamp = (k: number, n: number) => k < 0 ? 0 : k < n ? k : n-1;
  const across = Math.max(1,Math.round(reach*px/2)), up = Math.max(1,Math.round(reach*py/2));
  for (let pass=0;pass<2;pass++) {
    for (let y=0;y<h;y++) {
      const row = y*w;
      let sum = 0;
      for (let k=-across;k<=across;k++) sum += from[row+clamp(k,w)]!;
      for (let x=0;x<w;x++) {
        to[row+x] = sum/(2*across+1);
        sum += from[row+clamp(x+across+1,w)]!-from[row+clamp(x-across,w)]!;
      }
    }
    [from,to] = [to,from];
    // Whole rows at a time, so memory is read in order.
    const sums = new Float32Array(w);
    for (let k=-up;k<=up;k++) for (let x=0,row=clamp(k,h)*w;x<w;x++) sums[x]! += from[row+x]!;
    for (let y=0;y<h;y++) {
      const row = y*w, add = clamp(y+up+1,h)*w, drop = clamp(y-up,h)*w;
      for (let x=0;x<w;x++) {
        to[row+x] = sums[x]!/(2*up+1);
        sums[x]! += from[add+x]!-from[drop+x]!;
      }
    }
    [from,to] = [to,from];
  }
  return from;
}

export function buildTexturePixels() {
  const count = size*size, stride = size;
  const paint = new Uint8Array(count);
  const height = new Float32Array(count), trim = new Float32Array(count), groove = new Float32Array(count);
  const shade = new Uint8Array(count);
  paintPanels({ size, paint, height, trim, groove, shade });
  const colour = new Uint8Array(count*4), finish = new Uint8Array(count*4), normal = new Uint8Array(count*4);
  // Most of the suit is plain metal, so lay that down whole and then touch only what differs.
  const colours = new Uint32Array(colour.buffer), finishes = new Uint32Array(finish.buffer);
  const pack = (r: number, g: number, b: number) => new Uint32Array(new Uint8Array([r,g,b,255]).buffer)[0]!;
  const palette = metals.map(name => {
    const m = suitTuning.metals[name], c = new Color(m.colour).getHex();
    const tint = [c>>16,(c>>8)&255,c&255] as const;
    const metal = [255*m.clearcoat,255*m.roughness,255*m.metalness] as const;
    return { tint, metal, tint32: pack(...tint), metal32: pack(...metal) };
  });
  const lip = palette[metals.indexOf('grey')]!, gap = palette[metals.indexOf('gap')]!;
  colours.fill(palette[0]!.tint32);
  finishes.fill(palette[0]!.metal32);
  new Uint32Array(normal.buffer).fill(pack(128,128,255));
  const flat = swatches*size;
  for (let i=flat; i<count; i++) paint[i] = Math.floor(i%size*metals.length/size);
  for (let i=0; i<count; i++) {
    const index = paint[i]!;
    const silver = trim[i]!, dark = groove[i]!;
    if (!index && !silver && !dark) continue;
    const p = palette[index]!, j = i*4;
    if (!silver && !dark) { colours[i] = p.tint32; finishes[i] = p.metal32; continue; }
    for (let k=0;k<3;k++) {
      colour[j+k] = (p.tint[k]!+(lip.tint[k]!-p.tint[k]!)*silver)*(1-dark)+gap.tint[k]!*dark;
      finish[j+k] = (p.metal[k]!+(lip.metal[k]!-p.metal[k]!)*silver)*(1-dark)+gap.metal[k]!*dark;
    }
  }
  // Dirt and shadow gather in the valleys between plates, and their edges catch the light.
  const { shadow, shadowFine, wear } = suitTuning.finish;
  const worked = Object.keys(tiles) as Tile[];
  for (const tile of worked) {
    const [x0,y0,w,h] = tiles[tile];
    const fine = smooth(height,tile,5), broad = smooth(height,tile,20);
    for (let y=0,n=0,row=y0*stride+x0;y<h;y++,row+=stride) for (let x=0;x<w;x++,n++) {
      const z = height[row+x]!, near = fine[n]!-z, far = broad[n]!-z;
      if (Math.abs(near)+Math.abs(far) < 0.02) continue;
      const j = (row+x)*4;
      const dark = 1-Math.exp(-Math.max(0,near)*shadowFine-Math.max(0,far)*shadow);
      const bright = Math.min(1,Math.max(0,-near)*wear);
      for (let k=0;k<3;k++) colour[j+k] = (colour[j+k]!+(lip.tint[k]!-colour[j+k]!)*bright)*(1-dark);
      finish[j]! *= 1-dark;
      finish[j+1] = finish[j+1]!+(gap.metal[1]-finish[j+1]!)*dark*0.6;
    }
  }
  for (let i=0; i<count; i++) {
    const s = shade[i]!/255, j = i*4;
    if (!s) continue;
    for (let k=0;k<3;k++) colour[j+k]! *= 1-s;
    finish[j]! *= 1-s;
    finish[j+1]! += (gap.metal[1]-finish[j+1]!)*s;
  }
  // Slope of the metal in mm per mm, so a step looks equally deep on every part.
  for (const tile of worked) {
    const [x0,y0,w,h] = tiles[tile], [px,py] = density(tile);
    for (let y=y0+1; y<y0+h-1; y++) for (let x=x0+1; x<x0+w-1; x++) {
      const i = y*stride+x;
      const dx = (height[i-1]!-height[i+1]!)*px/2, dy = (height[i-stride]!-height[i+stride]!)*py/2;
      if (!dx && !dy) continue;
      const k = 127/Math.sqrt(1+dx*dx+dy*dy), j = i*4;
      normal[j]=Math.round(128+k*dx); normal[j+1]=Math.round(128+k*dy); normal[j+2]=Math.round(128+k);
    }
  }
  return { colour, finish, normal };
}

// One-shot startup input. Live tuning rebuilds still compute the same maps locally.
let prepared: ReturnType<typeof buildTexturePixels> | undefined;
export function stageTexturePixels(pixels: ReturnType<typeof buildTexturePixels>) {
  prepared = pixels;
}

/** A second UV channel selects a texel per emitter type, independent of armour seams. */
export function createFinish(environment?: Texture) {
  const initial = prepared ?? buildTexturePixels();
  prepared = undefined;
  const buffers = { colour: texture(initial.colour,true), finish: texture(initial.finish), normal: texture(initial.normal) };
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
