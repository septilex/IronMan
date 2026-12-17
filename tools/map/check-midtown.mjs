// Run from the project root with the pinned, local NYC snapshots.
import {readFileSync as read} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {manifest,bytes} from './fixture.mjs';
import {isPark,parseStreet,projector} from './midtown.mjs';
import {tuning} from '../../src/flight/tuning.ts';
const {x,z}=tuning.tower;
const project=projector(manifest.origin);
const rows=key=>JSON.parse(read('data/raw/midtown/'+key+'.json'));
const index=JSON.parse(read('public/map/midtown.json'));
const data=new Uint16Array(new Uint8Array(gunzipSync(read('public/map/'+index.archive.file))).buffer);
const half=manifest.tileSize*Math.sqrt(index.index.length)/2;
function segments(ring,fn) {
  for(let i=1;i<ring.length;i++) fn(ring[i-1],ring[i]);
}
function distance(x,z,[u,v],[a,b]) {
  const dx=a-u,dz=b-v;
  const t=Math.min(1,Math.max(0,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)||0));
  return Math.hypot(x-u-dx*t,z-v-dz*t);
}
const round=n=>Math.round(n*100)/100;

// Use measured centreline directions, folded to 180 degrees, with each
// segment weighted by length so densely sampled bends don't dominate.
const streets=rows('streets').flatMap(row=>parseStreet(row,project));
const avenues=[],crossStreets=[],parkDrives=new Set(),nearest=new Map();
for(const {name,path} of streets) segments(path,([a,b],[c,d])=>{
  if(Math.max(Math.abs(a+c),Math.abs(b+d))>half*2) return;
  const m=distance(x,z,[a,b],[c,d]);
  nearest.set(name,Math.min(m,nearest.get(name)??Infinity));
  const line={metres:Math.hypot(c-a,d-b),bearing:(Math.atan2(c-a,b-d)*180/Math.PI+180)%180};
  if(/^(PARK|MADISON|LEXINGTON|\d+) AVE$/.test(name)||name==='AVE OF THE AMERICAS') avenues.push(line);
  if(/^[EW]\s+\d+ ST$/.test(name)) crossStreets.push(line);
  if(/^(EAST|WEST|CENTER|TERRACE) DR$/.test(name)) parkDrives.add(name);
});
function bearing(lines) {
  const length=lines.reduce((a,b)=>a+b.metres,0);
  let left=length/2;
  for(const line of lines.sort((a,b)=>a.bearing-b.bearing)) {
    left-=line.metres;
    if(left<=0) return {segments:lines.length,metres:round(length),medianDegrees:round(line.bearing)};
  }
}

const parks=rows('park').filter(isPark).flatMap(row=>row.the_geom.coordinates.map(poly=>({
  name:row.park_name,rings:poly.map(r=>r.map(project))
})));
function boundaryDistance(x,z,park) {
  let m=Infinity;
  for(const ring of park.rings) segments(ring,(a,b)=>{m=Math.min(m,distance(x,z,a,b));});
  return m;
}
function contains(x,z,park) {
  let inside=false;
  for(const ring of park.rings) segments(ring,([a,b],[c,d])=>{
    if((b>z)!==(d>z)&&x<a+(c-a)*(z-b)/(d-b)) inside=!inside;
  });
  return inside;
}
function crosses(a,b,park) {
  const side=([x,z],[u,v],[r,s])=>(u-x)*(s-z)-(v-z)*(r-x);
  for(const ring of park.rings) for(let i=1;i<ring.length;i++) {
    const c=ring[i-1],d=ring[i];
    if(side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0) return true;
  }
  return false;
}
let outside=0,verticesOutside=0,crossings=0,grass=0,area=0;
const owners=new Set();
for(const {i,j,ranges} of index.index) {
  if(!ranges.park) continue;
  const [start,n]=ranges.park;
  for(let p=start;p<start+n;p+=6) {
    const [a,b,c,d,e,f]=data.subarray(p,p+6);
    const u=i*index.tileSize+(a+c+e)/300,v=j*index.tileSize+(b+d+f)/300;
    const park=parks.find(poly=>contains(u,v,poly));
    if(park) {
      owners.add(park.name);
      const triangle=[[a,b],[c,d],[e,f]].map(([x,z])=>[i*index.tileSize+x/100,j*index.tileSize+z/100]);
      for(const [k,point] of triangle.entries()) {
        if(!contains(...point,park)) verticesOutside++;
        if(crosses(point,triangle[(k+1)%3],park)) crossings++;
      }
    } else outside++;
    grass++;
    area+=Math.abs((c-a)*(f-b)-(e-a)*(d-b))/20000;
  }
}
const ids=new Set(),around=new Set();
const boxes=new DataView(bytes.buffer);
for(const tile of manifest.tiles) for(let i=0;i<tile.count;i++) {
  const p=tile.offset+i*manifest.stride,id=boxes.getUint32(p,true);
  ids.add(id);
  const u=tile.i*manifest.tileSize+boxes.getUint16(p+8,true)/100;
  const v=tile.j*manifest.tileSize+boxes.getUint16(p+10,true)/100;
  if(Math.hypot(u-x,v-z)<=120) around.add(id);
}
const prior=gunzipSync(read('public/map/tiles-dd05671a0ba3.bin'));
const old=new Set();
for(let i=0;i<prior.length;i+=manifest.stride) old.add(prior.readUInt32LE(i));
const central=parks.filter(p=>p.name==='Central Park');
console.log(JSON.stringify({
  sideMetres:half*2,avenues:bearing(avenues),crossStreets:bearing(crossStreets),parkDrives:[...parkDrives],
  oldCentreToCentralParkMetres:round(Math.min(...central.map(p=>boundaryDistance(0,0,p)))),
  grass:{triangles:grass,centroidsOutsidePark:outside,verticesOutside,crossings,parks:[...owners],underlyingSquareMetres:round(area)},
  tower:{x,z,nearestCentreLinesMetres:[...nearest].sort((a,b)=>a[1]-b[1]).slice(0,3).map(([s,m])=>[s,round(m)]),
    neighbouringIdsWithin120m:around.size,restored:[...ids].filter(id=>!old.has(id)),removed:[...old].filter(id=>!ids.has(id))}
},null,2));
