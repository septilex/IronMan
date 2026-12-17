import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, positionLocal, vec3, vertexColor, sin, cos } from 'three/tsl';
import { propLook, tuning } from '../flight/tuning';
import { PROP_FLOATS, PROP_KINDS, type PropKind } from './facade';
import type { Tile } from './packed';

function painted(g: T.BufferGeometry,hex: number) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const c = new T.Color(hex), n = geo.getAttribute('position').count;
  const data = new Float32Array(n*3);
  for (let i=0;i<n;i++) data.set([c.r,c.g,c.b],i*3);
  geo.setAttribute('color',new T.BufferAttribute(data,3));
  return geo;
}

// Unit shapes standing on y = 0, scaled per instance (x, y, z).
function shapes(): Record<PropKind,T.BufferGeometry> {
  const legs = [-0.6,0.6].flatMap(a => [-0.6,0.6].map(b =>
    painted(new T.BoxGeometry(0.08,0.5,0.08).translate(a,0.25,b),0x2f2f30)));
  return {
    tank: mergeGeometries([...legs,
      painted(new T.CylinderGeometry(1,1,0.36,8,1,true).translate(0,0.68,0),0x6f523b),
      painted(new T.BoxGeometry(1.5,0.04,1.5).translate(0,0.5,0),0x3a3633),
      painted(new T.ConeGeometry(1.06,0.18,8).translate(0,0.95,0),0x46423f)])!,
    ac: mergeGeometries([painted(new T.BoxGeometry(1,0.82,1).translate(0,0.41,0),0xbebdb7),
      painted(new T.CylinderGeometry(0.32,0.32,0.06,8).translate(0,0.85,0),0x2b2c2e)])!,
    vent: mergeGeometries([painted(new T.CylinderGeometry(1,1,0.8,6).translate(0,0.4,0),0x8d9092),
      painted(new T.ConeGeometry(1.8,0.25,6).translate(0,0.92,0),0x6c6f72)])!,
    bulkhead: mergeGeometries([painted(new T.BoxGeometry(1,1,1).translate(0,0.5,0),0x8a7f72),
      painted(new T.BoxGeometry(1.04,0.08,1.04).translate(0,1,0),0x4f4a45),
      painted(new T.BoxGeometry(0.22,0.7,0.02).translate(0,0.35,0.51),0x2c2b2a)])!,
    antenna: mergeGeometries([painted(new T.CylinderGeometry(0.06,0.1,1,4).translate(0,0.5,0),0x9a9c9e),
      painted(new T.BoxGeometry(1.2,0.03,0.03).translate(0,0.7,0),0x9a9c9e),
      painted(new T.BoxGeometry(0.03,0.03,1.0).translate(0,0.85,0),0x9a9c9e)])!,
    garden: mergeGeometries([painted(new T.BoxGeometry(1,0.35,1).translate(0,0.17,0),0x5b6f3b),
      painted(new T.IcosahedronGeometry(0.16,0).scale(1,1.6,1).translate(-0.3,0.5,0.2),0x3f5a2b),
      painted(new T.IcosahedronGeometry(0.14,0).scale(1,1.8,1).translate(0.25,0.5,-0.25),0x46622f)])!,
  };
}

/** Pooled instanced clutter for the near tiles: one draw call per kind. */
export function createProps(parent: T.Group) {
  const geos = shapes();
  const kinds = PROP_KINDS.map(kind => {
    const capacity = propLook.capacity[kind];
    const geometry = new T.InstancedBufferGeometry().copy(geos[kind] as T.InstancedBufferGeometry);
    const a = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
    const b = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
    a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('p0',a); geometry.setAttribute('p1',b);
    geometry.instanceCount = 0;
    const material = new T.MeshStandardNodeMaterial({ flatShading: true, roughness: 0.85 });
    const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4');
    const local = positionLocal.mul(p1.xyz);
    const c = cos(p0.w), s = sin(p0.w);
    material.positionNode = vec3(local.x.mul(c).sub(local.z.mul(s)),local.y,local.x.mul(s).add(local.z.mul(c))).add(p0.xyz);
    material.colorNode = vertexColor().mul(float(0.82).add(p1.w.mul(0.36)));
    const mesh = new T.Mesh(geometry,material);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);
    return { kind, capacity, mesh, a, b };
  });
  const tiles = new Map<Tile,Float32Array[]>();
  const anchor = new T.Vector3(Infinity,0,0);
  let dirty = false, size = 256;
  function rebuild(p: T.Vector3) {
    const cfg = tuning.city.props;
    const radius = cfg.radius*(0.4+0.2*cfg.quality);
    for (let k=0;k<kinds.length;k++) {
      const item = kinds[k]!;
      // Lowest quality keeps only the big silhouettes: tanks, housings and antennas.
      const skip = cfg.quality<2 && (item.kind==='ac' || item.kind==='vent');
      const A = item.a.array as Float32Array, B = item.b.array as Float32Array;
      let n = 0;
      if (!skip) for (const [tile,lists] of tiles) {
        const dx = Math.max(0,Math.abs(p.x-(tile.i+0.5)*size)-size/2);
        const dz = Math.max(0,Math.abs(p.z-(tile.j+0.5)*size)-size/2);
        if (dx*dx+dz*dz>radius*radius) continue;
        const list = lists[k]!;
        for (let q=0;q<list.length && n<item.capacity;q+=PROP_FLOATS,n++) {
          A[n*4]=list[q]!; A[n*4+1]=list[q+1]!; A[n*4+2]=list[q+2]!; A[n*4+3]=list[q+3]!;
          B[n*4]=list[q+4]!; B[n*4+1]=list[q+5]!; B[n*4+2]=list[q+6]!; B[n*4+3]=list[q+7]!;
        }
      }
      item.mesh.geometry.instanceCount = n;
      item.a.clearUpdateRanges(); item.b.clearUpdateRanges();
      item.a.addUpdateRange(0,n*4); item.b.addUpdateRange(0,n*4);
      item.a.needsUpdate = item.b.needsUpdate = true;
    }
    anchor.copy(p);
    dirty = false;
  }
  return {
    add(tile: Tile,lists: Float32Array[] | undefined,tileSize: number) {
      if (!lists) return;
      size = tileSize;
      tiles.set(tile,lists); dirty = true;
    },
    remove(tile: Tile) { if (tiles.delete(tile)) dirty = true; },
    update(p: T.Vector3) {
      const on = tuning.city.props.enabled;
      for (let k=0;k<kinds.length;k++) kinds[k]!.mesh.visible = on;
      if (on && (dirty || anchor.distanceToSquared(p)>48*48)) rebuild(p);
    },
    get count() { return kinds.reduce((n,k) => n+k.mesh.geometry.instanceCount,0); },
  };
}
export type Props = ReturnType<typeof createProps>;
