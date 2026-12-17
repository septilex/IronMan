import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  attribute, float, mix, mx_fractal_noise_float, positionLocal, positionWorld, sin, smoothstep, step, time,
  uniform, vec3, vertexColor,
} from 'three/tsl';
import { seasonLook, tuning, type Season } from '../flight/tuning';
import { bucket, type Life } from './life';
import { createPool, painted } from './pool';

const SLICE = 1024; // the detailed Midtown slice covers |x|, |z| < 1024 with its own streets and parks

/** Shared season colours, updated when the panel setting changes. */
const season = {
  leafA: uniform(new T.Color()), leafB: uniform(new T.Color()), ground: uniform(new T.Color()), full: uniform(1),
};
let seasonName = '';
const uniformSway = uniform(0.35);
function applySeason() {
  const name = tuning.life.season as Season;
  if (name===seasonName) return;
  const s = seasonLook[name] ?? seasonLook.summer;
  season.leafA.value.setHex(s.leaf[0]); season.leafB.value.setHex(s.leaf[1]);
  season.ground.value.setHex(s.ground); season.full.value = s.full;
  seasonName = name;
}

function groundMaterial(order: number) {
  // Same ordering trick as the Midtown survey layers: drawn after the land base, before buildings.
  const m = new T.MeshStandardNodeMaterial({ depthFunc: T.AlwaysDepth, roughness: 1 });
  return { material: m, order };
}

/** Island-wide park ground (with a canopy pattern for the far view) and road ribbons. */
function makeGround(parent: T.Group,life: Life) {
  const tris = life.parkTris;
  const parkPos = new Float32Array(tris.length/2*3);
  for (let k=0,v=0;k<tris.length;k+=2,v+=3) { parkPos[v]=tris[k]!; parkPos[v+1]=0.05; parkPos[v+2]=tris[k+1]!; }
  const parkGeo = new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(parkPos,3));
  // The bake winds triangles either way; make every one face up.
  for (let v=0;v<parkPos.length;v+=9) {
    const ax = parkPos[v+3]!-parkPos[v]!, az = parkPos[v+5]!-parkPos[v+2]!;
    const bx = parkPos[v+6]!-parkPos[v]!, bz = parkPos[v+8]!-parkPos[v+2]!;
    if (az*bx-ax*bz<0) for (let c=0;c<3;c++) {
      const t = parkPos[v+3+c]!; parkPos[v+3+c] = parkPos[v+6+c]!; parkPos[v+6+c] = t;
    }
  }
  parkGeo.computeVertexNormals();
  parkGeo.computeBoundingSphere();
  const park = groundMaterial(-96);
  const canopy = smoothstep(0.08,0.42,mx_fractal_noise_float(vec3(positionWorld.xz.div(26),1.7),3,2,0.5,1));
  park.material.colorNode = mix(season.ground,mix(season.leafA,season.leafB,0.3).mul(0.78),canopy.mul(season.full));
  const parks = new T.Mesh(parkGeo,park.material);
  parks.renderOrder = park.order; parks.receiveShadow = true; parks.matrixAutoUpdate = false;
  parks.name = 'island parks';

  // Road ribbons: one quad per centreline segment, outside the Midtown slice.
  const quads: number[] = [];
  for (const s of life.streets) {
    const w = Math.min(34,Math.max(6,s.width))/2, p = s.points;
    for (let k=1;k<p.length/2;k++) {
      const x0 = p[k*2-2]!, z0 = p[k*2-1]!, x1 = p[k*2]!, z1 = p[k*2+1]!;
      if (Math.abs((x0+x1)/2)<SLICE && Math.abs((z0+z1)/2)<SLICE) continue;
      const len = Math.hypot(x1-x0,z1-z0);
      if (len<0.01) continue;
      // Extend half a width at both ends so corners close.
      const ux = (x1-x0)/len, uz = (z1-z0)/len, nx = -uz*w, nz = ux*w;
      const ax = x0-ux*w*0.5, az = z0-uz*w*0.5, bx = x1+ux*w*0.5, bz = z1+uz*w*0.5;
      quads.push(ax+nx,0.1,az+nz, bx+nx,0.1,bz+nz, bx-nx,0.1,bz-nz, ax+nx,0.1,az+nz, bx-nx,0.1,bz-nz, ax-nx,0.1,az-nz);
    }
  }
  const roadGeo = new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(quads,3));
  const up = new Float32Array(quads.length);
  for (let i=1;i<up.length;i+=3) up[i] = 1;
  roadGeo.setAttribute('normal',new T.BufferAttribute(up,3));
  roadGeo.computeBoundingSphere();
  const road = groundMaterial(-95);
  road.material.side = T.DoubleSide;
  // Faint lane paint every few metres keeps the far grid readable.
  road.material.colorNode = vec3(0.105,0.108,0.115).mul(float(0.92).add(mx_fractal_noise_float(positionWorld.xz.div(3),2,2,0.5,1).mul(0.08)));
  const roads = new T.Mesh(roadGeo,road.material);
  roads.renderOrder = road.order; roads.receiveShadow = true; roads.matrixAutoUpdate = false;
  roads.name = 'island roads';
  parent.add(roads,parks);
  return { parks, roads };
}

/** One low tree, unit height: trunk plus two crown blobs. Crown vertices are painted white. */
function treeShape() {
  return mergeGeometries([
    painted(new T.CylinderGeometry(0.035,0.05,0.5,5).translate(0,0.25,0),0x4a3a2c),
    painted(new T.IcosahedronGeometry(0.3,0).scale(1,0.85,1).translate(0,0.66,0),0xffffff),
    painted(new T.IcosahedronGeometry(0.21,0).translate(0.12,0.86,-0.06),0xffffff),
  ])!;
}

export function createGreenery(parent: T.Group,life: Life) {
  const cfg = tuning.life;
  applySeason();
  const ground = makeGround(parent,life);

  // Street trees and park trees share one pool (one draw call).
  const all = new Float32Array(life.trees.length+life.parkTrees.length);
  all.set(life.trees); all.set(life.parkTrees,life.trees.length);
  const index = bucket(all,3);
  const material = new T.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.9 });
  const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4');
  const leaf = step(0.9,vertexColor().g);
  const centre = vec3(0,0.72,0);
  const crown = mix(positionLocal,centre.add(positionLocal.sub(centre).mul(season.full)),leaf);
  const height = p1.y;
  const sway = sin(time.mul(1.3).add(p1.w.mul(6.28))).mul(uniformSway).mul(crown.y.mul(crown.y));
  const local = crown.mul(vec3(p1.x,height,p1.x));
  material.positionNode = vec3(local.x.add(sway),local.y,local.z.add(sway.mul(0.6))).add(p0.xyz);
  material.colorNode = mix(vertexColor(),mix(season.leafA,season.leafB,p1.w),leaf);
  const pool = createPool(parent,treeShape(),material,cfg.trees.capacity);
  pool.mesh.receiveShadow = true;
  pool.mesh.name = 'trees';

  const anchor = new T.Vector3(Infinity,0,0);
  let n = 0, rx = 0, rz = 0, r2 = 0;
  const visit = (k: number) => {
    if (n>=pool.capacity) return;
    const x = all[k]!, z = all[k+1]!, dx = x-rx, dz = z-rz;
    if (dx*dx+dz*dz>r2) return;
    const h = all[k+2]!;
    // Deterministic per tree, from its position.
    const v = Math.abs(Math.sin(x*12.9898+z*78.233)*43758.5453)%1;
    pool.set(n++,x,0,z,v*6.28,h*(0.75+0.2*v),h,h,v);
  };
  function rebuild(p: T.Vector3) {
    const radius = cfg.trees.radius*(0.5+cfg.trees.quality/6);
    rx = p.x; rz = p.z; r2 = radius*radius; n = 0;
    index.near(p.x,p.z,radius,visit);
    pool.commit(n);
    anchor.copy(p);
  }
  return {
    get trees() { return pool.mesh.geometry.instanceCount; },
    update(p: T.Vector3) {
      applySeason();
      uniformSway.value = cfg.trees.sway;
      ground.parks.visible = cfg.parks.enabled;
      ground.roads.visible = cfg.roads.enabled;
      pool.mesh.visible = cfg.trees.enabled;
      pool.mesh.castShadow = cfg.trees.quality>=3;
      if (cfg.trees.enabled && anchor.distanceToSquared(p)>60*60) rebuild(p);
    },
  };
}
export type Greenery = ReturnType<typeof createGreenery>;
