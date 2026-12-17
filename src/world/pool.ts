import * as T from 'three/webgpu';
import { attribute, cos, positionLocal, sin, vec3 } from 'three/tsl';

/** Paints one flat colour into a geometry (non-indexed, no uv) so shapes can be merged. */
export function painted(g: T.BufferGeometry,hex: number) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const c = new T.Color(hex), n = geo.getAttribute('position').count;
  const data = new Float32Array(n*3);
  for (let i=0;i<n;i++) { data[i*3]=c.r; data[i*3+1]=c.g; data[i*3+2]=c.b; }
  geo.setAttribute('color',new T.BufferAttribute(data,3));
  return geo;
}

/** Instance placement: p0 = (x, y, z, yaw), p1 = (sx, sy, sz, free). */
export function placedPosition(local: T.Node<'vec3'> = positionLocal) {
  const p0 = attribute('p0','vec4'), p1 = attribute('p1','vec4');
  const scaled = local.mul(p1.xyz);
  const c = cos(p0.w), s = sin(p0.w);
  return vec3(scaled.x.mul(c).sub(scaled.z.mul(s)),scaled.y,scaled.x.mul(s).add(scaled.z.mul(c))).add(p0.xyz);
}

/** A fixed-capacity instanced draw: fill A and B, then commit(n). No allocation after creation. */
export function createPool(parent: T.Object3D,shape: T.BufferGeometry,material: T.Material,capacity: number) {
  const geometry = new T.InstancedBufferGeometry().copy(shape as T.InstancedBufferGeometry);
  const a = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
  const b = new T.InstancedBufferAttribute(new Float32Array(capacity*4),4);
  a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('p0',a); geometry.setAttribute('p1',b);
  geometry.instanceCount = 0;
  const mesh = new T.Mesh(geometry,material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  parent.add(mesh);
  const A = a.array as Float32Array, B = b.array as Float32Array;
  return {
    mesh, capacity, A, B,
    set(n: number,x: number,y: number,z: number,yaw: number,sx: number,sy: number,sz: number,w: number) {
      const i = n*4;
      A[i]=x; A[i+1]=y; A[i+2]=z; A[i+3]=yaw; B[i]=sx; B[i+1]=sy; B[i+2]=sz; B[i+3]=w;
    },
    commit(n: number) {
      geometry.instanceCount = n;
      a.clearUpdateRanges(); b.clearUpdateRanges();
      a.addUpdateRange(0,Math.max(1,n)*4); b.addUpdateRange(0,Math.max(1,n)*4);
      a.needsUpdate = b.needsUpdate = true;
    },
  };
}
export type Pool = ReturnType<typeof createPool>;
