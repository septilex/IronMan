import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, attribute, color, cos, float, fract, mix, positionLocal, sin, smoothstep, time, uniform, vec3, vertexColor,
} from 'three/tsl';
import { tuning } from '../flight/tuning';
import { facadeUniforms } from './buildingMaterial';
import type { Street } from './life';
import { createPool, painted, placedPosition } from './pool';

const rand = (n: number) => { const x = Math.sin(n*12.9898)*43758.5453; return x-Math.floor(x); };
type Point = [number,number];

/** West and east shore x of the island outline along a line of constant z. */
function shoreAt(ring: readonly Point[],z: number) {
  let west = Infinity, east = -Infinity;
  for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [x0,z0] = ring[j]!, [x1,z1] = ring[i]!;
    if ((z0>z)===(z1>z)) continue;
    const x = x0+(z-z0)/(z1-z0)*(x1-x0);
    if (x<west) west = x;
    if (x>east) east = x;
  }
  return [west,east] as const;
}

/** Boat lanes in the Hudson (west) and East River (east), offset from the real shoreline. */
export function boatLanes(ring: readonly Point[]) {
  let zMin = Infinity, zMax = -Infinity;
  for (const [,z] of ring) { zMin = Math.min(zMin,z); zMax = Math.max(zMax,z); }
  const hudson: number[] = [], east: number[] = [];
  for (let z=zMin+150;z<zMax-150;z+=120) {
    const [w,e] = shoreAt(ring,z);
    if (!Number.isFinite(w)) continue;
    hudson.push(w-430,z);
    // The East River narrows into the Harlem River in the north; keep boats to its southern two thirds.
    if (z>zMin+(zMax-zMin)*0.38) east.push(e+150,z);
  }
  return [Float32Array.from(hudson),Float32Array.from(east)];
}

function laneLength(lane: Float32Array) {
  let l = 0;
  for (let k=2;k<lane.length;k+=2) l += Math.hypot(lane[k]!-lane[k-2]!,lane[k+1]!-lane[k-1]!);
  return l;
}

export function createAmbient(parent: T.Group,rings: readonly Point[][],streets: readonly Street[],roofs: Float32Array) {
  const cfg = tuning.life;
  const night = facadeUniforms.night;
  const group = new T.Group();
  group.name = 'ambient life';
  parent.add(group);

  // ---- Birds: flocks circling above the roofs, animated entirely on the GPU.
  const wing = new T.BufferGeometry();
  wing.setAttribute('position',new T.Float32BufferAttribute([0,0,0.18, -0.5,0,-0.1, 0,0,-0.18, 0,0,0.18, 0,0,-0.18, 0.5,0,-0.1],3));
  wing.setAttribute('normal',new T.Float32BufferAttribute(new Array(18).fill(0).map((_,i) => i%3===1 ? 1 : 0),3));
  const birdMat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
  {
    const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4'); // centre + radius; phase, speed, height, size
    const a = time.mul(p1.y).div(p0.w).add(p1.x);
    const flap = sin(time.mul(9).add(p1.x.mul(17))).mul(0.35).mul(abs(positionLocal.x));
    const l = vec3(positionLocal.z,positionLocal.y.add(flap),positionLocal.x).mul(p1.w);
    // Fly along the circle tangent: local +x (the body axis) turns with the angle.
    const c = cos(a), s = sin(a);
    const rotated = vec3(l.x.mul(s.negate()).sub(l.z.mul(c)),l.y,l.x.mul(c).sub(l.z.mul(s)));
    const bob = sin(a.mul(3)).mul(4);
    birdMat.positionNode = rotated.add(p0.xyz).add(vec3(c.mul(p0.w),p1.z.add(bob),s.mul(p0.w)));
    birdMat.colorNode = color(0x2a2a2c);
  }
  const birdMax = 12*24;
  const birds = createPool(group,wing,birdMat,birdMax);
  const birdAnchor = new T.Vector3(Infinity,0,0);
  function placeBirds(p: T.Vector3) {
    const b = cfg.birds, flocks = Math.round(b.flocks*b.quality/3);
    let n = 0;
    for (let f=0;f<flocks;f++) {
      const r = rand(f*3.1+Math.floor(p.x/300)*7+Math.floor(p.z/300)*13);
      const cx = p.x+(rand(f*5.7+r)-0.5)*700, cz = p.z+(rand(f*9.3+r)-0.5)*700;
      const radius = 25+rand(f*2.3+r)*50, height = 70+rand(f*4.1+r)*90;
      for (let i=0;i<b.perFlock && n<birdMax;i++,n++) {
        const j = rand(f*100+i);
        birds.set(n,cx+(j-0.5)*18,0,cz+(rand(j*7)-0.5)*18,radius+(rand(j*3)-0.5)*10,
          f*1.7+i*0.09,9+rand(j*11)*2,height+(rand(j*13)-0.5)*8,1+rand(j*17)*0.4);
      }
    }
    birds.commit(n);
    birdAnchor.copy(p);
  }

  // ---- Boats and ferries on lanes in the rivers, with a pale wake behind each.
  const ring = (rings[0] ?? []) as Point[];
  const lanes = ring.length ? boatLanes(ring) : [];
  const lengths = lanes.map(laneLength);
  const hull = mergeGeometries([
    painted(new T.BoxGeometry(1,0.3,0.36).translate(0,0.15,0),0xe8e6df),
    painted(new T.ConeGeometry(0.18,0.3,4).rotateZ(-Math.PI/2).rotateX(Math.PI/4).scale(1,1,1).translate(0.64,0.15,0),0xe8e6df),
    painted(new T.BoxGeometry(0.4,0.2,0.28).translate(-0.08,0.4,0),0x3b4a55),
    painted(new T.BoxGeometry(0.42,0.04,0.3).translate(-0.08,0.52,0),0xd04a2a),
  ])!;
  const boatMat = new T.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.6 });
  boatMat.positionNode = placedPosition();
  boatMat.colorNode = vertexColor();
  boatMat.emissiveNode = vertexColor().mul(night.mul(0.25));
  const boatMax = 40;
  const boats = createPool(group,hull,boatMat,boatMax);
  const wakeGeo = new T.BufferGeometry();
  // A V of two quads behind the stern; uv.x runs from the stern (0) to the tail (1).
  wakeGeo.setAttribute('position',new T.Float32BufferAttribute([0,0,0, -1,0,0.35, -1,0,-0.35],3));
  wakeGeo.setAttribute('normal',new T.Float32BufferAttribute([0,1,0,0,1,0,0,1,0],3));
  wakeGeo.setAttribute('uv',new T.Float32BufferAttribute([0,0.5,1,0,1,1],2));
  const wakeMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  wakeMat.positionNode = placedPosition();
  {
    const uv = attribute('uv','vec2');
    const foam = float(1).sub(smoothstep(0,1,uv.x));
    wakeMat.colorNode = mix(color(0xf4f6f6),color(0x5a6c78),night.mul(0.7));
    wakeMat.opacityNode = foam.mul(0.55);
  }
  const wakes = createPool(group,wakeGeo,wakeMat,boatMax);
  boats.mesh.renderOrder = wakes.mesh.renderOrder = 2;
  const boatLane = new Int8Array(boatMax), boatAt = new Float32Array(boatMax), boatDir = new Int8Array(boatMax);
  const boatSpeed = new Float32Array(boatMax), boatSize = new Float32Array(boatMax);
  for (let i=0;i<boatMax;i++) {
    boatLane[i] = lanes.length>1 && rand(i*1.9)<0.4 ? 1 : 0;
    boatAt[i] = rand(i*3.3)*(lengths[boatLane[i]!] ?? 1);
    boatDir[i] = rand(i*5.1)<0.5 ? 1 : -1;
    const ferry = rand(i*7.7)<0.25;
    boatSize[i] = ferry ? 46+rand(i)*20 : 9+rand(i*2.2)*14;
    boatSpeed[i] = cfg.boats.speed*(ferry ? 1.1 : 0.7+rand(i*4.4)*0.9);
  }
  function placeBoats(dt: number) {
    const count = Math.min(boatMax,Math.round(cfg.boats.count*cfg.boats.quality/3));
    let n = 0;
    for (let i=0;i<count;i++) {
      const lane = lanes[boatLane[i]!];
      if (!lane || lane.length<4) continue;
      const total = lengths[boatLane[i]!]!;
      let s = boatAt[i]!+boatSpeed[i]!*dt*boatDir[i]!;
      if (s<0) s += total; else if (s>total) s -= total;
      boatAt[i] = s;
      // Walk the lane to the distance s (lanes have about a hundred points).
      let k = 2, run = 0;
      for (;k<lane.length;k+=2) {
        const seg = Math.hypot(lane[k]!-lane[k-2]!,lane[k+1]!-lane[k-1]!);
        if (run+seg>=s) break;
        run += seg;
      }
      if (k>=lane.length) k = lane.length-2;
      const x0 = lane[k-2]!, z0 = lane[k-1]!, x1 = lane[k]!, z1 = lane[k+1]!;
      const seg = Math.max(0.01,Math.hypot(x1-x0,z1-z0)), t = Math.min(1,(s-run)/seg);
      // Keep to the right of the lane centre, by direction.
      const ux = (x1-x0)/seg*boatDir[i]!, uz = (z1-z0)/seg*boatDir[i]!, side = 90*(rand(i*6.6)-0.2);
      const x = x0+(x1-x0)*t-uz*side, z = z0+(z1-z0)*t+ux*side, yaw = Math.atan2(uz,ux), L = boatSize[i]!;
      boats.set(n,x,-2.6,z,yaw,L,L*0.55,L,0);
      wakes.set(n,x-ux*L*0.45,-2.75,z-uz*L*0.45,yaw,L*(3+boatSpeed[i]!*0.4),1,L*0.9,0);
      n++;
    }
    boats.commit(n); wakes.commit(n);
  }

  // ---- Steam vents: rising puffs from a few street centrelines near the player.
  const ventList: number[] = [];
  streets.forEach((s,si) => {
    if (s.highway) return;
    const p = s.points, n = p.length/2;
    if (rand(si*2.71)>cfg.steam.chance) return;
    const k = Math.floor(rand(si*1.37)*(n-1));
    const t = 0.3+rand(si*4.1)*0.4;
    ventList.push(p[k*2]!+(p[k*2+2]!-p[k*2]!)*t,p[k*2+1]!+(p[k*2+3]!-p[k*2+1]!)*t);
  });
  const vents = Float32Array.from(ventList);
  const PUFFS = 5;
  const steamMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  {
    const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4');
    const life = fract(time.mul(0.22).add(p1.w));
    const drift = vec3(sin(p1.w.mul(40)).mul(life).mul(3),life.mul(14),cos(p1.w.mul(40)).mul(life).mul(3));
    steamMat.positionNode = positionLocal.mul(life.mul(3.2).add(0.8)).add(p0.xyz).add(drift);
    steamMat.colorNode = mix(color(0xe9e9e6),color(0x8890a0),night);
    steamMat.opacityNode = smoothstep(0,0.15,life).mul(float(1).sub(life)).mul(0.33);
  }
  const steamMax = 120*PUFFS;
  const steam = createPool(group,new T.IcosahedronGeometry(1,1),steamMat,steamMax);
  steam.mesh.renderOrder = 3;
  const steamAnchor = new T.Vector3(Infinity,0,0);
  function placeSteam(p: T.Vector3) {
    const radius = 260+60*cfg.steam.quality;
    let n = 0;
    for (let k=0;k<vents.length && n+PUFFS<=steamMax;k+=2) {
      const dx = vents[k]!-p.x, dz = vents[k+1]!-p.z;
      if (dx*dx+dz*dz>radius*radius) continue;
      for (let q=0;q<PUFFS;q++) steam.set(n++,vents[k]!,0.3,vents[k+1]!,0,0,0,0,q/PUFFS+rand(k)*0.2);
    }
    steam.commit(n);
    steamAnchor.copy(p);
  }

  // ---- Roof flags: a pole and a cloth that ripples in the cloud wind.
  const flagList: number[] = [];
  for (let k=0;k<roofs.length;k+=3) if (rand(roofs[k]!*0.31+roofs[k+2]!*0.17)<cfg.flags.chance) flagList.push(roofs[k]!,roofs[k+1]!,roofs[k+2]!,rand(k));
  const flagCount = flagList.length/4;
  const wind = uniform(0);
  const poleMat = new T.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.6 });
  poleMat.positionNode = placedPosition();
  poleMat.colorNode = color(0xb8bcc0);
  const poles = createPool(group,new T.CylinderGeometry(0.05,0.07,7,5).translate(0,3.5,0),poleMat,Math.max(1,flagCount));
  const clothGeo = new T.PlaneGeometry(2.6,1.6,8,1).translate(1.3,6.1,0);
  const clothMat = new T.MeshStandardNodeMaterial({ side: T.DoubleSide, roughness: 0.8 });
  {
    const p1 = attribute('p1','vec4');
    const along = positionLocal.x.div(2.6);
    const wave = sin(positionLocal.x.mul(2.4).sub(time.mul(wind.mul(0.6).add(3))).add(p1.w.mul(30))).mul(along).mul(0.32);
    clothMat.positionNode = placedPosition(vec3(positionLocal.x,positionLocal.y,positionLocal.z.add(wave)));
    const pick = fract(p1.w.mul(7));
    clothMat.colorNode = mix(mix(color(0xb22234),color(0x1f3d7a),smoothstep(0.3,0.31,pick)),color(0x2e7d4f),smoothstep(0.7,0.71,pick));
  }
  const cloths = createPool(group,clothGeo,clothMat,Math.max(1,flagCount));
  const windYaw = Math.atan2(0.6,0.8);
  for (let n=0;n<flagCount;n++) {
    const x = flagList[n*4]!, y = flagList[n*4+1]!, z = flagList[n*4+2]!, v = flagList[n*4+3]!;
    poles.set(n,x,y,z,0,1,1,1,v);
    cloths.set(n,x,y,z,windYaw,1,1,1,v);
  }
  poles.commit(flagCount); cloths.commit(flagCount);

  let last = -1;
  return {
    get boats() { return boats.mesh.geometry.instanceCount; },
    get flags() { return flagCount; },
    update(p: T.Vector3) {
      const now = performance.now()/1000;
      const dt = last<0 ? 0 : Math.min(0.1,now-last);
      last = now;
      birds.mesh.visible = cfg.birds.enabled;
      if (cfg.birds.enabled && birdAnchor.distanceToSquared(p)>250*250) placeBirds(p);
      boats.mesh.visible = wakes.mesh.visible = cfg.boats.enabled;
      if (cfg.boats.enabled) placeBoats(dt);
      steam.mesh.visible = cfg.steam.enabled;
      if (cfg.steam.enabled && steamAnchor.distanceToSquared(p)>60*60) placeSteam(p);
      poles.mesh.visible = cloths.mesh.visible = cfg.flags.enabled && cfg.flags.quality>=2;
      wind.value = tuning.sky.clouds.wind;
    },
  };
}
export type Ambient = ReturnType<typeof createAmbient>;
