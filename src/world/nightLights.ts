import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  attribute, cameraPosition, color, float, fract, max, mix, positionLocal, step, time, vec3, vertexColor,
} from 'three/tsl';
import { tuning } from '../flight/tuning';
import { facadeUniforms } from './buildingMaterial';
import { bucket, type Street } from './life';
import { createPool, painted, placedPosition } from './pool';

const night = facadeUniforms.night;

/** Lamp spots on both kerbs of every street: x, z, yaw (toward the road centre). */
export function lampSpots(streets: readonly Street[],spacing: number) {
  const out: number[] = [];
  for (const s of streets) {
    if (s.highway) continue;
    const pts = s.points, side = s.width/2+0.8;
    let carry = spacing*0.5;
    for (let k=1;k<pts.length/2;k++) {
      const x0 = pts[k*2-2]!, z0 = pts[k*2-1]!, dx = pts[k*2]!-x0, dz = pts[k*2+1]!-z0;
      const len = Math.hypot(dx,dz);
      if (len<0.01) continue;
      const ux = dx/len, uz = dz/len;
      for (let d=carry;d<len;d+=spacing) {
        const x = x0+ux*d, z = z0+uz*d;
        // Alternate kerbs so each side gets a lamp every two spacings.
        const sign = Math.round(d/spacing)%2===0 ? 1 : -1;
        out.push(x-uz*side*sign,z+ux*side*sign,Math.atan2(-uz*sign,-ux*sign));
      }
      carry = spacing-((len-carry)%spacing);
    }
  }
  return Float32Array.from(out);
}

/** Aviation blinkers on tall roofs and instanced street lights near the player. */
export function createNightLights(parent: T.Group,roofs: Float32Array,streets: readonly Street[]) {
  const cfg = tuning.sky;
  const group = new T.Group();
  group.name = 'night lights';
  parent.add(group);

  // Red aviation blinkers: about 30 flashes a minute, each roof on its own phase.
  const count = roofs.length/3;
  const beacon = createPool(group,new T.OctahedronGeometry(1,0),new T.MeshBasicNodeMaterial(),Math.max(1,count));
  const bMat = beacon.mesh.material as T.MeshBasicNodeMaterial;
  const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4');
  // Grow with distance so a blinker stays a few pixels wide across the island.
  const grow = max(float(1.1),cameraPosition.distance(p0.xyz).mul(0.0035));
  bMat.positionNode = positionLocal.mul(grow).add(p0.xyz);
  const blink = step(0.72,fract(time.mul(0.5).add(p1.w)));
  bMat.colorNode = color(0xff2a1a).mul(blink.mul(5).add(0.25));
  bMat.opacityNode = night;
  bMat.transparent = true; bMat.depthWrite = false;
  for (let n=0;n<count;n++) beacon.set(n,roofs[n*3]!,roofs[n*3+1]!+2.5,roofs[n*3+2]!,0,1,1,1,(n*0.618)%1);
  beacon.commit(count);
  beacon.mesh.renderOrder = 5;

  // Street lights: pole and arm in one draw, the lamp head in another so it can glow.
  const spots = lampSpots(streets,cfg.streetLights.spacing);
  const index = bucket(spots,3);
  const pole = mergeGeometries([
    painted(new T.CylinderGeometry(0.09,0.13,8,5).translate(0,4,0),0x303437),
    painted(new T.BoxGeometry(0.08,0.08,2.2).translate(0,7.9,1.05),0x303437),
  ])!;
  const poleMat = new T.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.4 });
  poleMat.positionNode = placedPosition();
  poleMat.colorNode = vertexColor();
  const capacity = 4500;
  const poles = createPool(group,pole,poleMat,capacity);
  const headMat = new T.MeshStandardNodeMaterial({ roughness: 0.4 });
  headMat.positionNode = placedPosition();
  headMat.colorNode = color(0x55585a);
  headMat.emissiveNode = mix(vec3(0),color(0xffc27a).mul(6),night);
  const heads = createPool(group,painted(new T.BoxGeometry(0.5,0.18,0.9).translate(0,7.78,2.05),0xffffff),headMat,capacity);
  poles.mesh.castShadow = true;

  const anchor = new T.Vector3(Infinity,0,0);
  let n = 0, radius = 0, rx = 0, rz = 0;
  const visit = (k: number) => {
    if (n>=capacity) return;
    const x = spots[k]!, z = spots[k+1]!;
    if ((x-rx)*(x-rx)+(z-rz)*(z-rz)>radius*radius) return;
    poles.set(n,x,0,z,spots[k+2]!,1,1,1,0);
    heads.set(n,x,0,z,spots[k+2]!,1,1,1,0);
    n++;
  };
  function rebuild(p: T.Vector3) {
    const s = cfg.streetLights;
    radius = s.radius*(0.5+s.quality/6);
    rx = p.x; rz = p.z; n = 0;
    index.near(p.x,p.z,radius,visit);
    poles.commit(n); heads.commit(n);
    anchor.copy(p);
  }
  return {
    get lamps() { return poles.mesh.geometry.instanceCount; },
    update(p: T.Vector3) {
      beacon.mesh.visible = cfg.aviation.enabled && night.value>0.3;
      const on = cfg.streetLights.enabled;
      poles.mesh.visible = heads.mesh.visible = on;
      if (on && anchor.distanceToSquared(p)>80*80) rebuild(p);
    },
    force(p: T.Vector3) { rebuild(p); },
  };
}
export type NightLights = ReturnType<typeof createNightLights>;
