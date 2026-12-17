import { unpack } from './solids';

interface LifeIndex {
  archive: { file: string; sha256: string; bytes: number };
  sections: Record<'streets'|'trees'|'parkTris'|'parkTrees',[number,number]>;
  counts: Record<string,number>;
}
export interface Street { points: Float32Array; width: number; lanes: number; twoWay: boolean; highway: boolean; against: boolean; length: number }

/** Island-wide streets, trees and parks baked by tools/map/build-life.mjs. */
export async function loadLife() {
  const response = await fetch('/map/life.json',{ cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Missing life data');
  const index: LifeIndex = await response.json();
  const all = new Float32Array(await unpack(index.archive));
  const section = (k: keyof LifeIndex['sections']) => all.subarray(index.sections[k][0],index.sections[k][0]+index.sections[k][1]);
  const raw = section('streets');
  const streets: Street[] = [];
  for (let at=0;at<raw.length;) {
    const n = raw[at]!, flags = raw[at+3]!;
    const points = raw.subarray(at+4,at+4+n*2);
    let length = 0;
    for (let k=1;k<n;k++) length += Math.hypot(points[k*2]!-points[k*2-2]!,points[k*2+1]!-points[k*2-1]!);
    streets.push({ points, width: raw[at+1]!, lanes: raw[at+2]!, twoWay: (flags & 1)===1, highway: (flags & 2)===2, against: (flags & 4)===4, length });
    at += 4+n*2;
  }
  return { streets, trees: section('trees'), parkTris: section('parkTris'), parkTrees: section('parkTrees'), counts: index.counts };
}
export type Life = Awaited<ReturnType<typeof loadLife>>;

/** Fixed-size buckets of world points by 256 m tile, for radius queries without allocation. */
export function bucket(points: Float32Array,stride: number,size = 256) {
  const cells = new Map<number,number[]>();
  const key = (i: number,j: number) => (i+512)*1024+(j+512);
  for (let k=0;k<points.length;k+=stride) {
    const id = key(Math.floor(points[k]!/size),Math.floor(points[k+1]!/size));
    let list = cells.get(id);
    if (!list) { list = []; cells.set(id,list); }
    list.push(k);
  }
  const packed = new Map<number,Int32Array>();
  for (const [id,list] of cells) packed.set(id,Int32Array.from(list));
  return {
    size,
    /** Calls visit(offset) for every point in tiles touching the radius. */
    near(x: number,z: number,radius: number,visit: (offset: number) => void) {
      const i0 = Math.floor((x-radius)/size), i1 = Math.floor((x+radius)/size);
      const j0 = Math.floor((z-radius)/size), j1 = Math.floor((z+radius)/size);
      for (let i=i0;i<=i1;i++) for (let j=j0;j<=j1;j++) {
        const list = packed.get(key(i,j));
        if (list) for (let q=0;q<list.length;q++) visit(list[q]!);
      }
    },
  };
}
