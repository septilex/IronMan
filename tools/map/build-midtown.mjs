import { credits } from './credits.mjs';
import { roadMask } from './road-mask.mjs';
import { createHash } from 'node:crypto';
import { readFileSync,writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { midtownBake } from '../../src/flight/tuning.ts';
import { isPark,projector,parseStreet,polygons,tiles,markings } from './midtown.mjs';

const path='data/raw/midtown/',out='public/map/';
const sources=JSON.parse(readFileSync(path+'sources.json'));
const manifest=JSON.parse(readFileSync(out+'manifest.json'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const project=projector(manifest.origin);
const {cells,add}=tiles(manifest.tileSize,midtownBake.halfTiles);
const mask=roadMask(manifest.tileSize,midtownBake.halfTiles);
let streets=[];
for(const s of sources) {
  const raw=readFileSync(path+s.key+'.json'),rows=JSON.parse(raw);
  if(hash(raw)!==s.sha256||rows.length!==s.rows) throw Error('Changed '+s.key);
  if(s.key==='streets') {
    streets=rows.flatMap(r=>parseStreet(r,project));
  } else for(const r of rows) {
    // Other open spaces retain the concrete base or their dedicated pavement layer.
    if(s.key==='park'&&!isPark(r)) continue;
    polygons(r.the_geom,project,poly=>{
      add(s.key,poly);
      if(s.key==='road') mask.add(poly);
    },s.key==='park'?midtownBake.parkInset:0);
    if(s.key==='walk') for(const polygon of r.the_geom.coordinates) for(const ring of polygon) {
      let [x,z]=project(ring[0]);
      for(let i=1;i<ring.length;i++) {
        const [u,v]=project(ring[i]),d=Math.hypot(u-x,v-z);
        if(d<0.6&&i<ring.length-1) continue;
        if(d<0.001) continue;
        const a=(v-z)*midtownBake.curbWidth/d,b=(x-u)*midtownBake.curbWidth/d;
        add('curb',[[x-a,z-b],[x+a,z+b],[u+a,v+b],[u-a,v-b]]);
        x=u;z=v;
      }
    }
  }
}
const used=markings(streets,(layer,poly)=>{
  if(layer==='covers') {
    const [x,z]=poly[0];
    // Only add a complete plate when its centre falls on the pavement.
    let found=false;
    mask.paint(Array(3).fill([x-midtownBake.coverRadius,z]),()=>{found=true;});
    if(found) add(layer,poly);
  } else mask.paint(poly,part=>add(layer,part));
},midtownBake);
const parts=[],counts={};
const index=[];
let offset=0;
for(const {i,j,layers} of cells.values()) {
  const ranges={};
  for(const [name,data] of Object.entries(layers)) {
    ranges[name]=[offset,data.length];
    counts[name]=(counts[name]??0)+data.length/6;
    parts.push(Buffer.from(new Uint16Array(data).buffer));
    offset+=data.length;
  }
  index.push({i,j,ranges});
}
const data=gzipSync(Buffer.concat(parts),{level:9});
const archive={file:'midtown.bin',sha256:hash(data),bytes:data.length};
writeFileSync(out+archive.file,data);
writeFileSync(out+'midtown.json',JSON.stringify({origin:manifest.origin,tileSize:manifest.tileSize,archive,index,counts,used,sources}));
const attr=out+'ATTRIBUTION.md';
writeFileSync(attr,readFileSync(attr,'utf8').split('## Midtown surface data')[0].trimEnd()+credits(sources));
console.log({cells:cells.size,used,counts,archive});
