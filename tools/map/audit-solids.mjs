import { manifest, bytes } from './fixture.mjs';
const v = new DataView(bytes.buffer);
const groups = new Map();
const bases = new Map();
let contained = 0, mergeable = 0, pairs = 0, largest = 0;
for (const t of manifest.tiles) {
  largest = Math.max(largest,t.count);
  for (let n=0;n<t.count;n++) {
    const p=t.offset+n*24, id=v.getUint32(p,true);
    const x=t.i*25600+v.getUint16(p+8,true), z=t.j*25600+v.getUint16(p+10,true);
    const w=v.getUint16(p+12,true), d=v.getUint16(p+14,true);
    const c=v.getInt16(p+16,true), s=v.getInt16(p+18,true);
    const basis=[c,s,v.getFloat32(p+20,true)].join(',');
    if (bases.has(id) && bases.get(id)!==basis) throw Error('Mixed orientations or heights for '+id);
    bases.set(id,basis);
    const g=groups.get(id) ?? [];
    for (const [a,b,l,k] of g) {
      pairs++;
      // All strips of the same building share the same basis and roof height.
      const dx=x-a, dz=z-b, u=dx*c+dz*s, y=dz*c-dx*s, r=c*c+s*s;
      if ((w===l && u===0 && 4*y*y <= (d+k)**2*r) ||
          (d===k && y===0 && 4*u*u <= (w+l)**2*r)) mergeable++;
      if (4*u*u <= (w-l)**2*r && 4*y*y <= (d-k)**2*r && (w-l)*(d-k)>=0) contained++;
    }
    g.push([x,z,w,d]);
    groups.set(id,g);
  }
}
console.log({ buildings:groups.size, pairs, contained, mergeable, largest });
