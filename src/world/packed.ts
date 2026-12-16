import type { Manifest } from './solids';

export type Tile = Manifest['tiles'][number];
export interface Packed {
  positions: Float32Array;
  indices: Uint16Array;
  greys?: Uint8Array;
}

// Eight shared corners per distant box. Near groups split the sides into
// two grey sections without moving their outer surfaces or their roof.
export function packTile(data: DataView,tile: Tile,size: number,near: boolean): Packed {
  const rings = near ? 3 : 2;
  const vertexCount = tile.count*rings*4;
  if (vertexCount > 65535) throw Error('Tile exceeds index limit');
  const positions = new Float32Array(vertexCount*3);
  const indices = new Uint16Array(tile.count*(24*(rings-1)+6));
  const greys = near ? new Uint8Array(vertexCount*4) : undefined;
  let at = 0;
  const quad = (a: number,b: number,c: number,d: number) => {
    indices[at++]=a; indices[at++]=b; indices[at++]=c;
    indices[at++]=a; indices[at++]=c; indices[at++]=d;
  };
  for (let n=0;n<tile.count;n++) {
    const p = tile.offset+n*24;
    const x = Math.fround(tile.i*size+data.getUint16(p+8,true)/100)-tile.i*size;
    const z = Math.fround(tile.j*size+data.getUint16(p+10,true)/100)-tile.j*size;
    const w = Math.fround(data.getUint16(p+12,true)/100)*0.5;
    const d = Math.fround(data.getUint16(p+14,true)/100)*0.5;
    const h = data.getFloat32(p+20,true);
    const a = data.getInt16(p+16,true), b = data.getInt16(p+18,true);
    const length = Math.hypot(a,b), c = a/length, s = b/length;
    const start = n*rings*4;
    for (let r=0;r<rings;r++) {
      const base = start+r*4;
      for (let k=0;k<4;k++) {
        const u = k===1 || k===2 ? w : -w, v = k<2 ? -d : d;
        const i = base+k;
        positions[i*3] = x+c*u-s*v;
        positions[i*3+1] = r===0 ? 0 : r===rings-1 ? h : h*0.82;
        positions[i*3+2] = z+s*u+c*v;
        if (greys) {
          const tone = r===2 ? 255 : 218+data.getUint32(p,true)%24;
          greys.fill(tone,i*4,i*4+3);
          greys[i*4+3] = 255;
        }
        const j = base+(k+1)%4;
        if (r>0) quad(i-4,i,j,j-4);
      }
    }
    const top = start+(rings-1)*4;
    quad(top,top+3,top+2,top+1);
  }
  return { positions, indices, greys };
}

export function buffers(packed: Packed): ArrayBuffer[] {
  const list = [packed.positions.buffer,packed.indices.buffer];
  if (packed.greys) list.push(packed.greys.buffer);
  return list as ArrayBuffer[];
}
