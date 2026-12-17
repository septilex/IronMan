import type { Manifest } from './solids';
import { HIDDEN, PROP_FLOATS, PROP_KINDS, STYLE_BYTES, placeProps, type PropKind } from './facade';

export type Tile = Manifest['tiles'][number];
export interface Packed {
  positions: Float32Array;
  /** Per vertex: position in the box frame (along width, along depth), /512, signed. */
  local: Int16Array;
  /** Per vertex: half width, half depth, wall top (/1024) and the far mask cell. */
  extent: Uint16Array;
  /** Per vertex: facade class, unused, floor height ×20, seed. */
  style: Uint8Array;
  indices: Uint16Array;
  /** Near tiles only: placed roof clutter per kind, PROP_FLOATS each. */
  props?: Float32Array[];
}
export const LOCAL_SCALE = 512, EXTENT_SCALE = 1024;
/** Far mask cell of a tile, stored in the fourth extent channel. */
export const MASK = { width: 64, height: 128, di: 32, dj: 64 } as const;
export const cellOf = (i: number,j: number) => (j+MASK.dj)*MASK.width+i+MASK.di;
const DEFAULT_STYLE = new Uint8Array(STYLE_BYTES);
const INSET = 0.35;

// Eight shared corners per box: the facade shader finds the wall and the position
// along it from the box-frame coordinates, so far and near tiles share every vertex.
// Near tiles add parapets on single-box buildings and place clutter on the largest
// box of each building.
export function packTile(data: DataView,tile: Tile,size: number,near: boolean,
  styles: Uint8Array = DEFAULT_STYLE,parapet = 0): Packed {
  const read = (n: number) => {
    const p = tile.offset+n*24;
    const a = data.getInt16(p+16,true), b = data.getInt16(p+18,true), len = Math.hypot(a,b);
    return {
      id: data.getUint32(p,true),
      x: Math.fround(tile.i*size+data.getUint16(p+8,true)/100)-tile.i*size,
      z: Math.fround(tile.j*size+data.getUint16(p+10,true)/100)-tile.j*size,
      w: Math.fround(data.getUint16(p+12,true)/100)*0.5,
      d: Math.fround(data.getUint16(p+14,true)/100)*0.5,
      h: data.getFloat32(p+20,true), c: a/len, s: b/len,
    };
  };
  const style = (n: number) => styles.length>STYLE_BYTES ? n*STYLE_BYTES : 0;
  // Count pieces per building so parapets never wall off strips of one roof.
  const pieces = new Map<number,number>();
  const largest = new Map<number,number>();
  for (let n=0;n<tile.count;n++) {
    if (styles[style(n)]===HIDDEN) continue;
    const box = read(n);
    pieces.set(box.id,(pieces.get(box.id)??0)+1);
    const best = largest.get(box.id);
    if (best===undefined) largest.set(box.id,n);
    else { const o = read(best); if (box.w*box.d>o.w*o.d) largest.set(box.id,n); }
  }
  const rim = (box: ReturnType<typeof read>) => near && parapet>0 && pieces.get(box.id)===1 &&
    box.w>3 && box.d>3 && box.h<250;
  let vertices = 0, triangles = 0;
  for (let n=0;n<tile.count;n++) {
    if (styles[style(n)]===HIDDEN) continue;
    const walls = rim(read(n));
    vertices += walls ? 20 : 8;
    triangles += walls ? 26 : 10;
  }
  if (vertices>65535) throw Error('Tile exceeds index limit');
  const positions = new Float32Array(vertices*3);
  const local = new Int16Array(vertices*2);
  const extent = new Uint16Array(vertices*4);
  const styleOut = new Uint8Array(vertices*4);
  const indices = new Uint16Array(triangles*3);
  const cell = cellOf(tile.i,tile.j);
  let v = 0, at = 0;
  const quad = (a: number,b: number,c: number,d: number) => {
    indices[at++]=a; indices[at++]=b; indices[at++]=c;
    indices[at++]=a; indices[at++]=c; indices[at++]=d;
  };
  for (let n=0;n<tile.count;n++) {
    const s = style(n);
    if (styles[s]===HIDDEN) continue;
    const box = read(n);
    const { x,z,w,d,h,c,s:sn } = box;
    const walls = rim(box);
    const top = walls ? h+parapet : h;
    const first = v;
    const ring = (y: number,inset: number) => {
      for (let k=0;k<4;k++) {
        const u = (k===1 || k===2 ? 1 : -1)*(w-inset), vv = (k<2 ? -1 : 1)*(d-inset);
        positions[v*3] = x+c*u-sn*vv; positions[v*3+1] = y; positions[v*3+2] = z+sn*u+c*vv;
        local[v*2] = Math.round(u/LOCAL_SCALE*32767); local[v*2+1] = Math.round(vv/LOCAL_SCALE*32767);
        extent[v*4] = Math.min(65535,Math.round(w/EXTENT_SCALE*65535));
        extent[v*4+1] = Math.min(65535,Math.round(d/EXTENT_SCALE*65535));
        extent[v*4+2] = Math.min(65535,Math.round(top/EXTENT_SCALE*65535));
        extent[v*4+3] = cell;
        for (let q=0;q<4;q++) styleOut[v*4+q] = styles[s+q] ?? 0;
        v++;
      }
    };
    ring(0,0); ring(top,0);
    for (let k=0;k<4;k++) quad(first+k,first+4+k,first+4+(k+1)%4,first+(k+1)%4);
    if (!walls) { quad(first+4,first+7,first+6,first+5); continue; }
    // Roof at the collider height, then the parapet's inner face and cap.
    ring(h,0); ring(h,INSET); ring(top,INSET);
    quad(first+8,first+11,first+10,first+9);
    for (let k=0;k<4;k++) {
      const j = (k+1)%4;
      quad(first+12+k,first+12+j,first+16+j,first+16+k);
      quad(first+4+k,first+16+k,first+16+j,first+4+j);
    }
  }
  const packed: Packed = { positions, local, extent, style: styleOut, indices };
  if (near) packed.props = placeTile(read,largest,styles,style,tile,size);
  return packed;
}

// World-space placements, one array per prop kind.
function placeTile(read: (n:number)=>{id:number;x:number;z:number;w:number;d:number;h:number;c:number;s:number},
  largest: Map<number,number>,styles: Uint8Array,style: (n:number)=>number,tile: Tile,size: number) {
  const lists = new Map<PropKind,number[]>(PROP_KINDS.map(k => [k,[]]));
  for (const n of largest.values()) {
    const b = read(n);
    placeProps({ id:b.id, x:b.x+tile.i*size, z:b.z+tile.j*size, w:2*b.w, d:2*b.d, c:b.c, s:b.s, h:b.h,
      cls: styles[style(n)] ?? 0 }, (kind,p) => { lists.get(kind)!.push(...p); });
  }
  return PROP_KINDS.map(k => new Float32Array(lists.get(k)!));
}

export function buffers(packed: Packed): ArrayBuffer[] {
  const list = [packed.positions.buffer,packed.local.buffer,packed.extent.buffer,packed.style.buffer,packed.indices.buffer];
  if (packed.props) for (const p of packed.props) list.push(p.buffer);
  return list as ArrayBuffer[];
}
export { PROP_FLOATS };

/** Roof tops (x, y, z per building) at or above minHeight, tallest box per building id. */
export function tallRoofs(data: DataView,tiles: readonly Tile[],size: number,minHeight: number) {
  const best = new Map<number,[number,number,number]>();
  for (const tile of tiles) for (let n=0;n<tile.count;n++) {
    const p = tile.offset+n*24, h = data.getFloat32(p+20,true);
    if (h<minHeight) continue;
    const id = data.getUint32(p,true), old = best.get(id);
    if (old && old[1]>=h) continue;
    best.set(id,[tile.i*size+data.getUint16(p+8,true)/100,h,tile.j*size+data.getUint16(p+10,true)/100]);
  }
  return Float32Array.from([...best.values()].flat());
}
