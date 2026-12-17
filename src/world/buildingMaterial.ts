import * as T from 'three/webgpu';
import {
  attribute, positionWorld, positionLocal, float, vec2, vec3, floor, fract, smoothstep, mix, clamp,
  fwidth, max, min, texture, uniform, hash, step, abs, select,
} from 'three/tsl';
import { facadeLook, tuning } from '../flight/tuning';

import { cellOf, EXTENT_SCALE, LOCAL_SCALE, MASK } from './packed';

const ROWS = 8, CLASSES = 16;

function palette() {
  const data = new Float32Array(CLASSES*ROWS*4);
  const color = new T.Color();
  const put = (cls: number,row: number,r: number,g: number,b: number,a: number) => data.set([r,g,b,a],(row*CLASSES+cls)*4);
  facadeLook.classes.forEach((c,i) => {
    color.setHex(c.wall[0]!); put(i,0,color.r,color.g,color.b,c.gloss);
    color.setHex(c.wall[1]!); put(i,1,color.r,color.g,color.b,c.cornice);
    color.setHex(c.trim); put(i,2,color.r,color.g,color.b,c.escapes);
    put(i,3,c.bay,c.win[0]!,c.win[1]!,c.floor);
  });
  facadeLook.roofs.forEach((hex,i) => { color.setHex(hex); put(i,4,color.r,color.g,color.b,1); });
  const map = new T.DataTexture(data,CLASSES,ROWS,T.RGBAFormat,T.FloatType);
  map.minFilter = map.magFilter = T.NearestFilter;
  map.needsUpdate = true;
  return map;
}

/** Uniforms shared by every building surface. Stage C drives night and haze. */
export const facadeUniforms = {
  enabled: uniform(1),
  fade: uniform(tuning.city.facades.detailFade),
  brightness: uniform(tuning.city.facades.brightness),
  night: uniform(0),
  lit: uniform(facadeLook.lit),
  storefront: uniform(facadeLook.storefront),
};

export function createBuildingMaterials() {
  const pal = palette();
  const U = facadeUniforms;
  const st = attribute('style','vec4');
  const loc = attribute('local','vec2').mul(LOCAL_SCALE);
  const ext = attribute('extent','vec4');
  const cls = floor(st.x.mul(255).add(0.5));
  const seed = st.w;
  const row = (k: number) => texture(pal,vec2(cls.add(0.5).div(CLASSES),(k+0.5)/ROWS));
  const wallA = row(0), wallB = row(1), trim = row(2), params = row(3);
  const fh = max(st.z.mul(255/20),2.5);
  // The wall and the position along it, from box-frame coordinates. On a wall one
  // coordinate sits exactly on the box extent; roofs and parapet insides do not.
  const hw = ext.x.mul(EXTENT_SCALE), hd = ext.y.mul(EXTENT_SCALE), top = ext.z.mul(EXTENT_SCALE);
  const dw = hw.sub(abs(loc.x)), dd = hd.sub(abs(loc.y));
  const sideU = step(dw,dd);
  const u = mix(loc.x.add(hw),loc.y.add(hd),sideU), width = mix(hw.mul(2),hd.mul(2),sideU);
  const flag = step(0.03,min(dw,dd));
  const y = positionWorld.y;

  const look = () => {
    const bays = max(floor(width.div(params.x).add(0.5)),1);
    const cu = u.div(width.div(bays));
    const fu = fract(cu), col = floor(cu);
    const fy = y.div(fh), fv = fract(fy), level = floor(fy);
    const pw = fwidth(fy);
    // Windows blend to their average share as floors shrink below a few pixels.
    const detail = float(1).sub(smoothstep(U.fade.mul(0.5),U.fade,pw)).mul(U.enabled);
    const ex = max(fwidth(cu),0.001), ey = max(pw,0.001);
    const hx = params.y.mul(0.5), sill = float(1).sub(params.z).mul(0.42);
    const wx = smoothstep(float(0.5).sub(hx).sub(ex),float(0.5).sub(hx).add(ex),fu)
      .mul(float(1).sub(smoothstep(float(0.5).add(hx).sub(ex),float(0.5).add(hx).add(ex),fu)));
    const wy = smoothstep(sill.sub(ey),sill.add(ey),fv)
      .mul(float(1).sub(smoothstep(sill.add(params.z).sub(ey),sill.add(params.z).add(ey),fv)));
    const cornice = step(top.sub(wallB.w),y);
    const pier = step(min(u,width.sub(u)),0.55);
    const shop = step(y,U.storefront);
    const open = float(1).sub(cornice).mul(float(1).sub(pier));
    const coverage = params.y.mul(params.z);
    const shopWin = smoothstep(0.08,0.12,fu).mul(float(1).sub(smoothstep(0.88,0.92,fu))).mul(step(y,U.storefront.mul(0.8)));
    const windowMask = mix(mix(coverage,wx.mul(wy),detail),mix(0.62,shopWin,detail),shop).mul(open).mul(U.enabled);

    const tone = float(0.82).add(fract(seed.mul(7.13)).mul(0.36)).mul(U.brightness);
    let wall = mix(wallA.xyz,wallB.xyz,hash(seed.mul(977))).mul(tone);
    // Masonry courses and brick grain close up, fading with distance.
    const course = step(fv,0.05).mul(detail).mul(step(cls,3.5).add(step(8.5,cls)));
    wall = mix(wall,trim.xyz,course.mul(0.55));
    const brick = hash(floor(u.div(0.23).add(floor(y.div(0.075)).mul(0.5))).add(floor(y.div(0.075)).mul(57)).add(seed.mul(311)));
    const grain = float(1).sub(smoothstep(0.3,1,fwidth(y.div(0.075))));
    wall = wall.mul(float(1).add(brick.sub(0.5).mul(0.12).mul(grain).mul(U.enabled)));
    wall = mix(wall,trim.xyz,cornice.mul(0.85));
    wall = mix(wall,wall.mul(0.78),shop);
    // Fire escapes on every third bay of walk-ups and lofts.
    const escapeBay = step(0.5,trim.w).mul(step(abs(fract(col.div(3)).sub(0.34)),0.1)).mul(step(1,level)).mul(float(1).sub(cornice));
    const rails = step(fv,0.07).add(step(abs(fract(fu.mul(1.6).add(fv)).sub(0.5)),0.05).mul(step(0.12,fu)).mul(step(fu,0.88)));
    const escape = clamp(rails,0,1).mul(escapeBay).mul(detail);

    const pane = hash(col.mul(13.1).add(level.mul(71.7)).add(seed.mul(1931)));
    const glassTint = mix(vec3(0.018,0.03,0.04),wallA.xyz.mul(0.35),wallA.w);
    const glass = glassTint.mul(float(0.7).add(pane.mul(0.6))).add(step(0.9,pane).mul(0.06));
    // Stone sills under punched windows, close up only.
    const sillBand = step(sill.sub(0.07),fv).mul(step(fv,sill)).mul(step(abs(fu.sub(0.5)),hx.add(0.06)))
      .mul(detail).mul(open).mul(float(1).sub(shop)).mul(step(params.y,0.9));
    wall = mix(wall,trim.xyz,sillBand.mul(0.8));
    let color = mix(wall,glass,windowMask);
    color = mix(color,vec3(0.02,0.02,0.022),escape);

    const roofPick = floor(fract(seed.mul(3.7)).mul(4));
    const roof = texture(pal,vec2(roofPick.add(0.5).div(CLASSES),4.5/ROWS)).xyz
      .mul(float(0.9).add(hash(floor(positionWorld.xz.div(3)).dot(vec2(1,157))).mul(0.2)));
    const isRoof = flag, isInner = float(0);
    color = mix(mix(color,trim.xyz.mul(0.7),isInner),roof,isRoof);

    // Lit windows: each pane decides once; distant floors use the average share.
    const on = step(float(1).sub(U.lit),hash(col.mul(3.3).add(level.mul(17.9)).add(seed.mul(733)).add(0.5)));
    const warm = mix(vec3(1,0.68,0.36),vec3(0.72,0.84,1),step(0.78,pane));
    const glow = mix(U.lit.mul(windowMask),on.mul(windowMask),detail).add(shop.mul(windowMask).mul(0.6));
    const emissive = warm.mul(glow).mul(U.night).mul(float(1).sub(isRoof)).mul(float(1).sub(isInner));
    const rough = mix(0.92,mix(0.35,0.06,wallA.w),windowMask.mul(float(1).sub(isRoof)));
    const metal = windowMask.mul(wallA.w).mul(0.45).mul(float(1).sub(isRoof));
    return { color, emissive, rough, metal };
  };
  const result = look();
  const make = () => {
    const m = new T.MeshStandardNodeMaterial({ flatShading: true });
    m.colorNode = result.color;
    m.emissiveNode = result.emissive;
    m.roughnessNode = result.rough;
    m.metalnessNode = result.metal;
    return m;
  };
  const near = make();
  const far = make();
  // Far chunks hide a tile's boxes once its near mesh is resident, in the vertex stage.
  const maskData = new Uint8Array(MASK.width*MASK.height);
  const mask = new T.DataTexture(maskData,MASK.width,MASK.height,T.RedFormat,T.UnsignedByteType);
  mask.minFilter = mask.magFilter = T.NearestFilter;
  mask.needsUpdate = true;
  const id = floor(ext.w.mul(65535).add(0.5));
  const cell = vec2(id.mod(MASK.width),floor(id.div(MASK.width))).add(0.5).div(vec2(MASK.width,MASK.height));
  const hidden = texture(mask,cell).level(float(0)).r;
  far.positionNode = select(hidden.greaterThan(0.5),vec3(0,-1e4,0),positionLocal);
  return {
    near, far, palette: pal, mask,
    /** A Handoff-compatible switch for one far tile. */
    tileSwitch(i: number,j: number) {
      const at = cellOf(i,j);
      return {
        get visible() { return maskData[at]===0; },
        set visible(on: boolean) {
          const next = on ? 0 : 255;
          if (maskData[at]!==next) { maskData[at]=next; mask.needsUpdate = true; }
        },
      };
    },
    dispose() { near.dispose(); far.dispose(); pal.dispose(); mask.dispose(); },
  };
}
export type BuildingMaterials = ReturnType<typeof createBuildingMaterials>;
