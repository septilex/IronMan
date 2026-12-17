import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {manifest} from '../tools/map/fixture.mjs';
import {isPark,parseStreet,projector,tiles,polygons,markings} from '../tools/map/midtown.mjs';
import {validateGround} from '../src/world/midtown';
import {midtownBake,tuning}  from '../src/flight/tuning';
import {roadMask} from '../tools/map/road-mask.mjs';

it('clips stripe ends to the roadbed boundary across spatial index cells',()=>{
  const mask=roadMask(256,4);
  mask.add([[-50,-50],[50,-50],[-50,50]]);
  const out=[];
  mask.paint([[-1,-40],[1,-40],[1,40],[-1,40]],p=>out.push(p));
  expect(out).toHaveLength(1);
  expect(out[0].every(([x,z])=>x+z<=0.00001)).toBe(true);
  expect(out[0]).toContainEqual([-1,1]);
});

const index=JSON.parse(readFileSync('public/map/midtown.json'));
const bytes=readFileSync('public/map/'+index.archive.file);
const data=Uint16Array.from(new Uint16Array(new Uint8Array(gunzipSync(bytes)).buffer));
const project=projector(manifest.origin);
const row={the_geom:{type:'MultiLineString',coordinates:[[manifest.origin,[-73.97347,40.76448]]]},
  rw_type:'1',from_level_code:'13',to_level_code:'13',full_street_name:'Example',
  streetwidth:'50',number_travel_lanes:'3',number_park_lanes:'2',trafdir:'TW'};

it('projects Centerline in the building frame and converts street width from feet',()=>{
  const [s]=parseStreet(row,project);
  expect(s.path[0][0]).toBeCloseTo(0,6);
  expect(s.path[0][1]).toBeCloseTo(0,6);
  expect(s.path[1][0]).toBeCloseTo(84.43,0);
  expect(s.width).toBeCloseTo(15.24);
  expect(s.lanes).toBe(3);
  expect(s.twoWay).toBe(true);
});
it('rejects malformed positions and skips ramps, tunnels and unmeasured widths',()=>{
  expect(()=>project([NaN,0])).toThrow();
  expect(()=>parseStreet({...row,the_geom:null},project)).toThrow();
  expect(parseStreet({...row,from_level_code:'9'},project)).toEqual([]);
  expect(parseStreet({...row,rw_type:'3'},project)).toEqual([]);
  expect(markings(parseStreet({...row,streetwidth:''},project),()=>{throw Error('invented width');},midtownBake)).toBe(0);
});
it('preserves a courtyard and surface area when triangulating across four cells',()=>{
  const square=r=>[[-r,-r],[r,-r],[r,r],[-r,r],[-r,-r]];
  const {cells,add}=tiles(256,1);
  polygons({type:'MultiPolygon',coordinates:[[square(10),square(4)]]},p=>p,tri=>add('walk',tri));
  for(const cell of cells.values()) {
    const coords=cell.layers.walk;
    let area=0;
    for(let i=0;i<coords.length;i+=6) {
      const [a,b,c,d,e,f]=coords.slice(i,i+6);
      area+=((d-b)*(e-a)-(c-a)*(f-b))/20000;
      expect(Math.max(Math.abs((a+c+e)/300+256*cell.i),Math.abs((b+d+f)/300+256*cell.j))).toBeGreaterThanOrEqual(4);
    }
    expect(area).toBeCloseTo(84);
  }
});
it('adds zebra stripes only at junctions and splits lane paint at the tile edge',()=>{
  const {add,cells}=tiles(256,1);
  const main={...parseStreet(row,project)[0],path:[[-50,12],[60,12]]};
  markings([main],add,midtownBake);
  for(const id of ['-1,0','0,0']) {
    const {layers}=cells.get(id);
    expect(layers.crossing).toBeUndefined();
    expect(layers.yellow.length).toBeGreaterThan(0);
    expect(layers.white.length).toBeGreaterThan(0);
  }
  markings([main,{...main,name:'Avenue',path:[[-50,12],[-50,105]]}],add,midtownBake);
  expect(cells.get('-1,0').layers.crossing.length).toBeGreaterThan(0);
});
it('checks the production archive, the complete 8×8 grid and every material range',()=>{
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(index.archive.sha256);
  validateGround(index,data,manifest);
  expect(index.index).toHaveLength(64);
  const totals={};
  for(const cell of index.index) {
    expect(cell.i).toBeGreaterThanOrEqual(-4);expect(cell.i).toBeLessThan(4);
    expect(cell.j).toBeGreaterThanOrEqual(-4);expect(cell.j).toBeLessThan(4);
    for(const [key,[,length]] of Object.entries(cell.ranges)) totals[key]=(totals[key]??0)+length/6;
  }
  expect(totals).toEqual(index.counts);
  for(const key of ['road','park','walk','plaza','yellow','white','crossing','covers','median','pond'])
    expect(totals[key]).toBeGreaterThan(0);
  expect(index.sources.every(s=>new URL(s.url).hostname==='data.cityofnewyork.us')).toBe(true);
});
it('blocks incomplete, misaligned, overlapping and corrupt ground records',()=>{
  expect(()=>validateGround(index,data.subarray(6),manifest)).toThrow();
  expect(()=>validateGround({...index,origin:[0,0]},data,manifest)).toThrow();
  expect(()=>validateGround({...index,index:[...index.index,index.index[0]]},data,manifest)).toThrow();
  const bad=data.slice();bad[0]=65535;
  expect(()=>validateGround(index,bad,manifest)).toThrow();
});

it('only classifies identified park boundaries as grass, never generic open space',()=>{
  const park={feat_code:'4980',park_name:'Central Park',parknum:'M010',landuse:'Flagship Park'};
  expect(isPark(park)).toBe(true);
  expect(isPark({...park,landuse:'Community Park'})).toBe(true);
  for(const change of [
    {parknum:''},{park_name:''},{park_name:'Example Playground'},{landuse:undefined},
    {landuse:'Mall'},{landuse:'Triangle/Plaza'},{landuse:'Buildings/Institutions'},
    {feat_code:'4910'},{feat_code:'4985'}
  ]) expect(isPark({...park,...change})).toBe(false);
});

it('keeps grass inside the boundary and outside a paved courtyard with either winding',()=>{
  const ring=r=>[[-r,-r],[r,-r],[r,r],[-r,r],[-r,-r]];
  for(const reverse of [false,true]) {
    const outer=ring(10),hole=ring(4);
    if(reverse) outer.reverse(); else hole.reverse();
    const {cells,add}=tiles(256,1);
    polygons({type:'MultiPolygon',coordinates:[[outer,hole]]},p=>p,
      tri=>add('park',tri),midtownBake.parkInset);
    for(const cell of cells.values()) {
      const points=cell.layers.park;
      expect(points.length).toBeGreaterThan(0);
      for(let i=0;i<points.length;i+=2) {
        const r=Math.max(Math.abs(cell.i*256+points[i]/100),Math.abs(cell.j*256+points[i+1]/100));
        expect(r).toBeGreaterThan(4);
        expect(r).toBeLessThan(10);
      }
    }
  }
});

it('bakes grass in Central Park and keeps the plazas, Park Avenue malls and both tower sites clear',()=>{
  function hasGrass(x,z) {
    const size=index.tileSize;
    const cell=index.index.find(c=>c.i===Math.floor(x/size)&&c.j===Math.floor(z/size));
    if(!cell.ranges.park) return false;
    const [start,length]=cell.ranges.park;
    const u=(x-cell.i*size)*100,v=(z-cell.j*size)*100;
    const side=(a,b,c,d)=>(c-a)*(v-b)-(d-b)*(u-a);
    for(let i=start;i<start+length;i+=6) {
      const [a,b,c,d,e,f]=data.subarray(i,i+6);
      if(side(a,b,c,d)<=0&&side(c,d,e,f)<=0&&side(e,f,a,b)<=0) return true;
    }
    return false;
  }
  expect(hasGrass(-200,-250)).toBe(true);
  for(const [x,z] of [[77,41],[168,582],[216,496],[0,0],[tuning.tower.x,tuning.tower.z]])
    expect(hasGrass(x,z)).toBe(false);
});
