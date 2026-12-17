import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, color, cos, float, mix, positionLocal, select, sin, vec3 } from 'three/tsl';
import { carLook, tuning } from '../flight/tuning';
import { facadeUniforms } from './buildingMaterial';
import { bucket, type Street } from './life';
import { createPool } from './pool';

// Car parts, carried in a vertex attribute so the shader can paint and light them.
const BODY = 0, GLASS = 1, WHEEL = 2, HEAD = 3, TAIL = 4;

function part(g: T.BufferGeometry,id: number) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  geo.setAttribute('part',new T.BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(id),1));
  return geo;
}

/** A car in metres, nose toward +x, standing on y = 0. */
function carShape() {
  const { length: L, width: W, height: H } = carLook;
  const pieces = [
    part(new T.BoxGeometry(L,H*0.45,W).translate(0,0.3+H*0.225,0),BODY),
    part(new T.BoxGeometry(L*0.52,H*0.4,W*0.9).translate(-L*0.06,0.3+H*0.45+H*0.2,0),GLASS),
    part(new T.BoxGeometry(L*0.5,0.05,W*0.86).translate(-L*0.06,0.3+H*0.85+0.025,0),BODY),
  ];
  for (const x of [-1,1]) for (const z of [-1,1])
    pieces.push(part(new T.BoxGeometry(0.66,0.66,0.24).translate(x*L*0.31,0.33,z*W*0.44),WHEEL));
  for (const z of [-1,1]) {
    pieces.push(part(new T.BoxGeometry(0.06,0.16,0.42).translate(L/2+0.02,0.3+H*0.3,z*W*0.33),HEAD));
    pieces.push(part(new T.BoxGeometry(0.06,0.14,0.36).translate(-L/2-0.02,0.3+H*0.32,z*W*0.36),TAIL));
  }
  return mergeGeometries(pieces)!;
}

/** p0 = (x, y, z, yaw), p1 = (r, g, b, unused) body colour. */
function carMaterial() {
  const m = new T.MeshStandardNodeMaterial({ flatShading: true });
  const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4'), id = attribute('part','float');
  const c = cos(p0.w), s = sin(p0.w), l = positionLocal;
  m.positionNode = vec3(l.x.mul(c).sub(l.z.mul(s)),l.y,l.x.mul(s).add(l.z.mul(c))).add(p0.xyz);
  const night = facadeUniforms.night;
  const isGlass = id.equal(float(GLASS)), isWheel = id.equal(float(WHEEL));
  const isHead = id.equal(float(HEAD)), isTail = id.equal(float(TAIL));
  m.colorNode = select(isGlass,color(0x1a2128),select(isWheel,color(0x141414),
    select(isHead,color(0xd8d8d0),select(isTail,color(0x6a1010),color(p1.xyz)))));
  m.roughnessNode = select(isGlass,float(0.15),select(isWheel,float(0.9),float(0.35)));
  m.metalnessNode = select(isGlass.or(isWheel),float(0),float(0.45));
  m.emissiveNode = select(isHead,color(0xfff1d0).mul(mix(0,5,night)),select(isTail,color(0xff1a10).mul(mix(0.1,3,night)),vec3(0)));
  return m;
}

const rand = (n: number) => { const x = Math.sin(n*12.9898)*43758.5453; return x-Math.floor(x); };

/** Graph of street ends, so cars turn onto the next block instead of vanishing. */
function streetGraph(streets: readonly Street[]) {
  const key = (x: number,z: number) => (Math.round(x)+40000)*80000+(Math.round(z)+40000);
  const lists = new Map<number,number[]>();
  streets.forEach((s,i) => {
    const p = s.points, n = p.length/2;
    for (const end of [0,1]) {
      const k = key(p[end ? (n-1)*2 : 0]!,p[end ? (n-1)*2+1 : 1]!);
      let list = lists.get(k);
      if (!list) { list = []; lists.set(k,list); }
      list.push(i*2+end);
    }
  });
  const nodes = new Map<number,Int32Array>();
  for (const [k,list] of lists) nodes.set(k,Int32Array.from(list));
  return { key, nodes };
}

export function createTraffic(parent: T.Group,streets: readonly Street[]) {
  const cfg = tuning.life.cars;
  const shape = carShape();
  const material = carMaterial();
  const MAX = 600;
  const moving = createPool(parent,shape,material,MAX);
  const parked = createPool(parent,shape,material,3200);
  moving.mesh.receiveShadow = parked.mesh.receiveShadow = true;
  moving.mesh.name = 'traffic'; parked.mesh.name = 'parked cars';
  const palette = carLook.colours.map(h => new T.Color(h));

  // Spawn seeds: every segment midpoint (x, z, street, segment).
  const seedList: number[] = [];
  streets.forEach((s,i) => {
    const p = s.points;
    if (s.width<5) return;
    for (let k=1;k<p.length/2;k++) seedList.push((p[k*2-2]!+p[k*2]!)/2,(p[k*2-1]!+p[k*2+1]!)/2,i,k-1);
  });
  const seeds = Float32Array.from(seedList);
  const seedIndex = bucket(seeds,4);
  const graph = streetGraph(streets);

  // Car state (structure of arrays, no allocation per frame).
  const street = new Int32Array(MAX), seg = new Int32Array(MAX), dir = new Int8Array(MAX);
  const along = new Float32Array(MAX), lateral = new Float32Array(MAX), speed = new Float32Array(MAX);
  const tint = new Uint8Array(MAX);
  const candidates = new Int32Array(40000);
  let candidateCount = 0, active = 0, spawnSalt = 1;
  const centre = new T.Vector3(Infinity,0,0);
  let cx = 0, cz = 0, inner = 0, outer = 0;
  const collect = (k: number) => {
    if (candidateCount>=candidates.length) return;
    const dx = seeds[k]!-cx, dz = seeds[k+1]!-cz, d = dx*dx+dz*dz;
    if (d<inner*inner || d>outer*outer) return;
    candidates[candidateCount++] = k;
  };
  function refreshCandidates(p: T.Vector3,ring: boolean) {
    const radius = cfg.radius*(0.5+cfg.quality/6);
    cx = p.x; cz = p.z; outer = radius; inner = ring ? radius*0.55 : 0;
    candidateCount = 0;
    seedIndex.near(p.x,p.z,radius,collect);
    centre.copy(p);
  }
  function laneFor(i: number,s: Street) {
    const r = rand(i*7.1+spawnSalt);
    if (s.twoWay) {
      const perSide = Math.max(1,Math.floor(s.lanes/2));
      const w = Math.min(3.4,s.width/2/perSide);
      return (Math.floor(r*perSide)+0.5)*w;
    }
    const usable = s.width>12 ? s.width-4.6 : s.width;
    const lanes = Math.max(1,s.lanes), w = usable/lanes;
    // One-way streets: lanes across the whole carriageway, measured to the right of travel.
    return -usable/2+(Math.floor(r*lanes)+0.5)*w;
  }
  function allowed(s: Street,d: number) { return s.twoWay || (s.against ? d<0 : d>0); }
  function spawn(i: number) {
    if (!candidateCount) return false;
    spawnSalt++;
    const k = candidates[Math.floor(rand(spawnSalt*3.7+i)*candidateCount)]!;
    const si = seeds[k+2]!, s = streets[si]!;
    let d = rand(spawnSalt*5.3+i)<0.5 ? 1 : -1;
    if (!allowed(s,d)) d = -d;
    street[i] = si; seg[i] = seeds[k+3]!; dir[i] = d;
    const p = s.points, q = seg[i]!*2;
    along[i] = rand(spawnSalt*9.1+i)*Math.hypot(p[q+2]!-p[q]!,p[q+3]!-p[q+1]!);
    lateral[i] = laneFor(i,s);
    speed[i] = cfg.speed*(s.highway ? 2.2 : 1)*(0.8+0.4*rand(si*1.3));
    const c = palette[tint[i] = Math.floor(rand(spawnSalt*2.9+i)*palette.length)]!;
    moving.B[i*4] = c.r; moving.B[i*4+1] = c.g; moving.B[i*4+2] = c.b;
    return true;
  }
  /** At a street end, continue onto a connected street that allows travel away from the node. */
  function turn(i: number) {
    const s = streets[street[i]!]!, p = s.points, n = p.length/2;
    const end = dir[i]!>0 ? n-1 : 0;
    const list = graph.nodes.get(graph.key(p[end*2]!,p[end*2+1]!));
    if (!list) return false;
    const start = Math.floor(rand(spawnSalt++ +i)*list.length);
    for (let t=0;t<list.length;t++) {
      const code = list[(start+t)%list.length]!, next = code>>1, atEnd = code&1;
      if (next===street[i] && list.length>1) continue;
      const ns = streets[next]!, d = atEnd ? -1 : 1;
      if (!allowed(ns,d) || ns.width<5) continue;
      street[i] = next; dir[i] = d;
      seg[i] = d>0 ? 0 : ns.points.length/2-2;
      along[i] = 0;
      lateral[i] = laneFor(i,ns);
      speed[i] = cfg.speed*(ns.highway ? 2.2 : 1)*(0.8+0.4*rand(next*1.3));
      return true;
    }
    return false;
  }
  function place(i: number) {
    const s = streets[street[i]!]!, p = s.points, q = seg[i]!*2;
    let x0 = p[q]!, z0 = p[q+1]!, x1 = p[q+2]!, z1 = p[q+3]!;
    if (dir[i]!<0) { const tx = x0, tz = z0; x0 = x1; z0 = z1; x1 = tx; z1 = tz; }
    const len = Math.max(0.01,Math.hypot(x1-x0,z1-z0)), ux = (x1-x0)/len, uz = (z1-z0)/len;
    const a = along[i]!, o = lateral[i]!;
    const i4 = i*4;
    moving.A[i4] = x0+ux*a-uz*o; moving.A[i4+1] = 0.02; moving.A[i4+2] = z0+uz*a+ux*o;
    moving.A[i4+3] = Math.atan2(uz,ux);
    moving.B[i4+3] = 0;
    return len;
  }
  function step(i: number,dt: number) {
    along[i] = along[i]!+speed[i]!*dt;
    for (let guard=0;guard<4;guard++) {
      const len = place(i);
      if (along[i]!<=len) return true;
      along[i] = along[i]!-len;
      const s = streets[street[i]!]!, last = s.points.length/2-2;
      const next = seg[i]!+dir[i]!;
      if (next>=0 && next<=last) { seg[i] = next; continue; }
      const over: number = along[i]!;
      if (!turn(i)) return false;
      along[i] = over;
    }
    return true;
  }

  // Parked cars along both kerbs, away from corners.
  const spotList: number[] = [];
  streets.forEach((s,si) => {
    if (s.highway || s.width<9) return;
    const p = s.points, side = s.width/2-1.25, gap = cfg.parkedSpacing;
    let run = 0;
    for (let k=1;k<p.length/2;k++) {
      const x0 = p[k*2-2]!, z0 = p[k*2-1]!, dx = p[k*2]!-x0, dz = p[k*2+1]!-z0;
      const len = Math.hypot(dx,dz);
      if (len<0.01) continue;
      const ux = dx/len, uz = dz/len;
      for (let d=gap;d<len-gap;d+=gap) {
        if (run+d<10 || s.length-run-d<10) continue;
        for (const sign of [-1,1]) {
          const h = rand(si*31.7+k*7.3+d*1.9+sign);
          if (h>cfg.parkedChance) continue;
          spotList.push(x0+ux*d-uz*side*sign,z0+uz*d+ux*side*sign,Math.atan2(uz,ux)+(h<cfg.parkedChance*0.5 ? 0 : Math.PI),h);
        }
      }
      run += len;
    }
  });
  const spots = Float32Array.from(spotList);
  const spotIndex = bucket(spots,4);
  const parkedAnchor = new T.Vector3(Infinity,0,0);
  let np = 0, pr = 0;
  const visitParked = (k: number) => {
    if (np>=parked.capacity) return;
    const x = spots[k]!, z = spots[k+1]!;
    if ((x-cx)*(x-cx)+(z-cz)*(z-cz)>pr*pr) return;
    const c = palette[Math.floor(spots[k+3]!/cfg.parkedChance*palette.length*0.999)]!;
    parked.set(np++,x,0.02,z,spots[k+2]!,c.r,c.g,c.b,0);
  };
  function rebuildParked(p: T.Vector3) {
    pr = cfg.radius*(0.4+cfg.quality/6);
    const ox = cx, oz = cz;
    cx = p.x; cz = p.z; np = 0;
    spotIndex.near(p.x,p.z,pr,visitParked);
    cx = ox; cz = oz;
    parked.commit(np);
    parkedAnchor.copy(p);
  }

  let last = -1;
  return {
    get cars() { return active; },
    get parked() { return parked.mesh.geometry.instanceCount; },
    update(p: T.Vector3) {
      const now = performance.now()/1000;
      const dt = last<0 ? 0 : Math.min(0.1,now-last);
      last = now;
      const on = cfg.enabled;
      moving.mesh.visible = parked.mesh.visible = on;
      if (!on) return;
      if (parkedAnchor.distanceToSquared(p)>60*60) rebuildParked(p);
      const want = Math.min(MAX,Math.round(cfg.count*(cfg.quality/3)));
      if (centre.distanceToSquared(p)>90*90) {
        // A big jump (first frame, teleport): fill the whole disc, not only the ring.
        refreshCandidates(p,centre.x!==Infinity && centre.distanceToSquared(p)<cfg.radius*cfg.radius);
      }
      const limit = cfg.radius*(0.5+cfg.quality/6)*1.15, l2 = limit*limit;
      while (active<want && spawn(active)) active++;
      if (active>want) active = want;
      for (let i=0;i<active;i++) {
        const ok = step(i,dt);
        const dx = moving.A[i*4]!-p.x, dz = moving.A[i*4+2]!-p.z;
        if (!ok || dx*dx+dz*dz>l2) { if (spawn(i)) place(i); }
      }
      moving.commit(active);
    },
  };
}
export type Traffic = ReturnType<typeof createTraffic>;
