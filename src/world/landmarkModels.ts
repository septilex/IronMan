import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, float, fract, positionWorld, step, uniform } from 'three/tsl';
import { tuning } from '../flight/tuning';
import { FACADE, hash01 } from './facade';
import { EXTENT_SCALE, LOCAL_SCALE } from './packed';
import { facadeUniforms } from './buildingMaterial';
import type { LandmarkSite } from './landmarks';

type Tier = { w: number; d: number; y0: number; y1: number; cls: number; floor: number };

// Stepped masonry tiers that use the city facade shader, so windows and night
// lights match their neighbours. Local frame: X along the footprint width.
function tiers(list: Tier[],seed: number) {
  const parts: T.BufferGeometry[] = [];
  for (const t of list) {
    const g = new T.BoxGeometry(t.w,t.y1-t.y0,t.d).toNonIndexed();
    g.translate(0,(t.y0+t.y1)/2,0);
    const pos = g.getAttribute('position');
    const local = new Int16Array(pos.count*2), extent = new Uint16Array(pos.count*4), style = new Uint8Array(pos.count*4);
    for (let i=0;i<pos.count;i++) {
      local.set([Math.round(pos.getX(i)/LOCAL_SCALE*32767),Math.round(pos.getZ(i)/LOCAL_SCALE*32767)],i*2);
      extent.set([Math.round(t.w/2/EXTENT_SCALE*65535),Math.round(t.d/2/EXTENT_SCALE*65535),Math.round(t.y1/EXTENT_SCALE*65535),0],i*4);
      style.set([t.cls,0,Math.round(t.floor*20),seed],i*4);
    }
    g.deleteAttribute('uv');
    g.setAttribute('local',new T.BufferAttribute(local,2,true));
    g.setAttribute('extent',new T.BufferAttribute(extent,4,true));
    g.setAttribute('style',new T.BufferAttribute(style,4,true));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

// Prism from a square base to a square top turned 45 degrees: eight tall triangles.
function antiprism(half: number,y0: number,y1: number) {
  const a: [number,number][] = [[-half,-half],[half,-half],[half,half],[-half,half]];
  const b: [number,number][] = [[0,-half],[half,0],[0,half],[-half,0]];
  const v: number[] = [];
  for (let k=0;k<4;k++) {
    const [ax,az] = a[k]!, [cx,cz] = a[(k+1)%4]!, [bx,bz] = b[k]!, [nx,nz] = b[(k+1)%4]!;
    v.push(ax,y0,az, bx,y1,bz, cx,y0,cz);
    v.push(cx,y0,cz, bx,y1,bz, nx,y1,nz);
  }
  v.push(0,y1,-half, half,y1,0, 0,y1,half, 0,y1,-half, 0,y1,half, -half,y1,0);
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));
  g.computeVertexNormals();
  return g;
}

function spire(r0: number,r1: number,y0: number,y1: number,sides = 8) {
  return new T.CylinderGeometry(r1,r0,y1-y0,sides,1).translate(0,(y0+y1)/2,0);
}

export function makeLandmarks(parent: T.Group,sites: LandmarkSite[],facadeMaterial: T.Material) {
  const night = facadeUniforms.night;
  const glow = uniform(1);
  const stone = facadeMaterial;
  const steel = new T.MeshStandardNodeMaterial({ color: 0xc9ced2, metalness: 0.92, roughness: 0.24, flatShading: true });
  // Crown arches light up at night like the stainless crown.
  steel.emissiveNode = color(0xf3f0e6).mul(night).mul(glow).mul(0.9);
  const mast = new T.MeshStandardNodeMaterial({ color: 0xd8d2c4, metalness: 0.3, roughness: 0.5, flatShading: true });
  mast.emissiveNode = color(0xfff2d6).mul(night).mul(glow).mul(0.6);
  const glass = new T.MeshStandardNodeMaterial({ color: 0x8aa7b6, metalness: 0.75, roughness: 0.07, flatShading: true });
  // Faint floor lines on the glass prism; lit floors at night.
  const floors = step(0.93,fract(positionWorld.y.div(4.1)));
  glass.colorNode = color(0x8aa7b6).mul(float(1).sub(floors.mul(0.35)));
  glass.emissiveNode = color(0xdce8ff).mul(night).mul(float(0.25).add(floors.mul(0.4)));
  const antenna = new T.MeshStandardNodeMaterial({ color: 0xbfc3c6, metalness: 0.8, roughness: 0.35, flatShading: true });
  const root = new T.Group();
  const fallback = new T.Group();
  parent.add(root,fallback);
  const plain = new T.MeshStandardMaterial({ color: 0xb6b6b6, roughness: 1, flatShading: true });
  for (const site of sites) {
    const holder = new T.Group();
    holder.position.set(site.x,0,site.z);
    holder.rotation.y = Math.atan2(-site.s,site.c);
    const W = Math.max(site.width,site.depth), D = Math.min(site.width,site.depth);
    if (site.depth>site.width) holder.rotation.y += Math.PI/2;
    const seed = Math.floor(hash01(site.id)*256);
    const roof = Math.max(site.roof,site.height);
    const add = (g: T.BufferGeometry,m: T.Material) => {
      const mesh = new T.Mesh(g,m);
      mesh.castShadow = mesh.receiveShadow = true;
      holder.add(mesh);
    };
    if (site.key==='esb') {
      // Limestone setbacks, the 86th-floor deck, the mooring mast and the antenna.
      add(tiers([
        { w:W, d:D, y0:0, y1:25, cls:FACADE.stone, floor:4.2 },
        { w:W*0.66, d:D*0.88, y0:25, y1:88, cls:FACADE.stone, floor:3.8 },
        { w:W*0.5, d:D*0.74, y0:88, y1:272, cls:FACADE.stone, floor:3.8 },
        { w:W*0.42, d:D*0.62, y0:272, y1:318, cls:FACADE.stone, floor:3.8 },
        { w:W*0.3, d:D*0.46, y0:318, y1:335, cls:FACADE.stone, floor:3.8 },
        { w:W*0.2, d:D*0.32, y0:335, y1:346, cls:FACADE.stone, floor:3.8 },
      ],seed),stone);
      add(mergeGeometries([spire(W*0.075,W*0.06,346,373,8),spire(W*0.045,W*0.02,373,roof,8)])!,mast);
      add(mergeGeometries([spire(0.9,0.5,roof,roof+30,6),spire(0.5,0.18,roof+30,site.tip,6),
        spire(1.6,1.6,roof+12,roof+13.5,8),spire(1.1,1.1,roof+34,roof+35,8)])!,antenna);
    } else if (site.key==='chrysler') {
      const s = Math.min(W,D);
      add(tiers([
        { w:W, d:D, y0:0, y1:31, cls:FACADE.stone, floor:4 },
        { w:W*0.8, d:D*0.8, y0:31, y1:72, cls:FACADE.postwar, floor:3.6 },
        { w:s*0.58, d:s*0.58, y0:72, y1:236, cls:FACADE.postwar, floor:3.6 },
      ],seed),stone);
      // Seven terraced crown tiers of sunburst arches, then the needle.
      const crown: T.BufferGeometry[] = [];
      for (let k=0;k<7;k++) {
        const size = s*(0.56-k*0.06), y = 236+k*(roof-236)/7, h = (roof-236)/7+0.5;
        crown.push(new T.BoxGeometry(size,h,size).translate(0,y+h/2,0));
        for (let f=0;f<4;f++) {
          const arch = new T.RingGeometry(size*0.3,size*0.5,12,1,0,Math.PI)
            .rotateY(f*Math.PI/2).translate(0,y+h*0.25,0);
          const dir = new T.Vector3(0,0,size/2+0.05).applyAxisAngle(new T.Vector3(0,1,0),f*Math.PI/2);
          crown.push(arch.translate(dir.x,0,dir.z));
        }
      }
      crown.push(spire(s*0.06,0.05,roof,site.tip,8));
      add(mergeGeometries(crown.map(g => g.index ? g.toNonIndexed() : g))!,steel);
    } else {
      // Cube base, eight-triangle glass prism, parapet, then the spire.
      const half = Math.min(W,D)/2;
      add(new T.BoxGeometry(half*2,57,half*2).translate(0,28.5,0),glass);
      add(antiprism(half,57,roof),glass);
      add(mergeGeometries([spire(1.6,1.2,roof,roof+20,8),spire(1.2,0.5,roof+20,site.tip,8),
        spire(4,4,roof+18,roof+20,12)])!,antenna);
    }
    holder.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; });
    holder.updateMatrix();
    root.add(holder);
    const box = new T.Mesh(new T.BoxGeometry(site.width,site.height,site.depth),plain);
    box.position.set(site.x,site.height/2,site.z);
    box.rotation.y = Math.atan2(-site.s,site.c);
    fallback.add(box);
  }
  return {
    update() {
      const on = tuning.city.landmarks.enabled;
      root.visible = on;
      fallback.visible = !on;
      glow.value = tuning.city.landmarks.quality>=2 ? 1 : 0;
    },
  };
}
