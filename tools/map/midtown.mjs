import {ShapeUtils,Vector2} from 'three';

// Same east/south tangent plane as the footprint archive.
const rad=Math.PI/180;
function meridian(phi) {
  const n=6378137/Math.sqrt(1-0.00669437999014*Math.sin(phi)**2);
  return [n*Math.cos(phi),n*(1-0.00669437999014)*Math.sin(phi)];
}
export function projector([lon0,lat0]) {
  const phi=lat0*rad,[r0,h0]=meridian(phi);
  return ([lon,lat])=>{
    if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)
      throw Error('Invalid NYC coordinate');
    const d=(lon-lon0)*rad,[r,h]=meridian(lat*rad);
    return [r*Math.sin(d),(r*Math.cos(d)-r0)*Math.sin(phi)-(h-h0)*Math.cos(phi)];
  };
}

// The open-space survey includes malls, traffic islands and paved plazas.
// Only named, identified park boundaries can seed the grass layer.
export function isPark(row) {
  return row.feat_code==='4980' && Boolean(row.parknum?.trim() && row.park_name?.trim()) &&
    ['Flagship Park','Neighborhood Park','Community Park'].includes(row.landuse) &&
    !/playground/i.test(row.park_name);
}

export function parseStreet(row,project) {
  if(row.rw_type!=='1'||row.from_level_code!=='13'||row.to_level_code!=='13') return [];
  if(row.the_geom?.type!=='MultiLineString') throw Error('Bad centerline');
  const width=Number(row.streetwidth)*0.3048;
  const lanes=Number(row.number_travel_lanes);
  const parking=Number(row.number_park_lanes);
  return row.the_geom.coordinates.map(line=>{
    const path=line.map(project);
    if(path.length<2) throw Error('Incomplete centerline');
    return {path,width,lanes,parking,twoWay:row.trafdir==='TW',name:row.full_street_name};
  });
}

// Clip triangulated surfaces, including polygons with holes, into grid cells.
export function clip(poly,axis,bound,side) {
  const out=[];
  let a=poly.at(-1);
  for(const b of poly) {
    const inside=side*(b[axis]-bound)>=0;
    if(inside!==(side*(a[axis]-bound)>=0)) {
      const t=(bound-a[axis])/(b[axis]-a[axis]);
      const p=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
      p[axis]=bound;
      out.push(p);
    }
    if(inside) out.push(b);
    a=b;
  }
  return out;
}

// A centimetre grid can round boundary slivers out onto the pavement.
// Offset the joined edge normals inward before clipping and packing.
// Hole rings move the opposite way, regardless of the source winding.
function insetRing(points,metres) {
  const offset=ShapeUtils.isClockWise(points)?-metres:metres;
  const normals=points.map((a,i)=>{
    const b=points[(i+1)%points.length];
    return new Vector2(a.y-b.y,b.x-a.x).normalize();
  });
  return points.map((point,i)=>{
    const a=normals[(i+points.length-1)%points.length],b=normals[i];
    return point.clone().addScaledVector(a.clone().add(b),offset/Math.max(0.1,1+a.dot(b)));
  });
}

export function polygons(geometry,project,emit,inset=0) {
  if(geometry?.type!=='MultiPolygon') throw Error('Bad planimetric polygon');
  for(const polygon of geometry.coordinates) {
    const rings=polygon.map((raw,index)=>{
      const points=[];
      for(const coord of raw) {
        const [x,z]=project(coord);
        if(!points.length||points.at(-1).distanceToSquared({x,y:z})>0.0025) points.push(new Vector2(x,z));
      }
      if(points.length>1&&points[0].distanceToSquared(points.at(-1))<0.0025) points.pop();
      return inset&&points.length>=3?insetRing(points,index?-inset:inset):points;
    });
    if(!rings.length||rings[0].length<3) continue;
    const holes=rings.slice(1).filter(r=>r.length>=3);
    const triangles=ShapeUtils.triangulateShape(rings[0],holes);
    const points=[rings[0],...holes].flat().map(p=>[p.x,p.y]);
    for(const [a,b,c] of triangles) emit([points[a],points[b],points[c]]);
  }
}

export function tiles(size,extent) {
  const cells=new Map();
  for(let i=-extent;i<extent;i++) for(let j=-extent;j<extent;j++)
    cells.set(i+','+j,{i,j,layers:{}});
  function add(kind,poly) {
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(const [x,z] of poly) {x0=Math.min(x,x0);x1=Math.max(x,x1);z0=Math.min(z,z0);z1=Math.max(z,z1);}
    for(let i=Math.max(-extent,Math.floor(x0/size));i<=Math.min(extent-1,Math.floor(x1/size));i++)
      for(let j=Math.max(-extent,Math.floor(z0/size));j<=Math.min(extent-1,Math.floor(z1/size));j++) {
        const tile=cells.get(i+','+j);
        let points=poly;
        for(const [axis,b] of [[0,i],[1,j]]) {
          points=clip(points,axis,b*size,1);
          points=clip(points,axis,(b+1)*size,-1);
        }
        if(points.length<3) continue;
        const verts=points.map(([x,z])=>[Math.round((x-i*size)*100),Math.round((z-j*size)*100)]);
        for(let k=2;k<verts.length;k++) {
          const a=verts[0],b=verts[k-1],c=verts[k];
          const cross=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
          if(!cross) continue;
          const data=tile.layers[kind]??=[];
          if(cross<0) data.push(...a,...b,...c);
          else data.push(...a,...c,...b);
        }
      }
  }
  return {cells,add};
}

// Compute intersection setbacks from the widths of connecting streets.
// Paint and ironwork are representative, not surveyed asset locations.
export function markings(streets,add,params) {
  const junctions=new Map();
  const key=p=>p.map(x=>Math.round(x*10)).join(',');
  const valid=streets.filter(s=>s.width>0&&s.width<params.maxWidth);
  for(const s of valid) for(const p of [s.path[0],s.path.at(-1)]) {
    const k=key(p),list=junctions.get(k)??[];
    list.push(s);junctions.set(k,list);
  }
  for(const s of valid) {
    const {path,width,lanes,twoWay}=s;
    function pad(p) {
      const hits=junctions.get(key(p)).filter(other=>other!==s&&other.name!==s.name);
      return hits.length ? Math.max(...hits.map(o=>o.width))/2+params.setback : 0;
    }
    const segments=[];
    let total=0;
    for(let n=1;n<path.length;n++) {
      const [x,z]=path[n-1],dx=path[n][0]-x,dz=path[n][1]-z,d=Math.hypot(dx,dz);
      if(d>0.01) segments.push({x,z,a:dx/d,b:dz/d,base:total,end:total+d});
      total+=d;
    }
    if(!segments.length) continue;
    const point=(along,offset)=>{
      const seg=segments.find(seg=>seg.end>=along)??segments.at(-1);
      return [seg.x+(along-seg.base)*seg.a-offset*seg.b,seg.z+(along-seg.base)*seg.b+offset*seg.a];
    };
    function stripe(type,u0,u1,v0,v1) {
      add(type,[point(u0,v0),point(u1,v0),point(u1,v1),point(u0,v1)]);
    }
    const start=pad(path[0]),end=pad(path.at(-1));
    const {zebra,gap,bar,paint,dash,period,coverPitch}=params;
    if(total-start-end<2*zebra+2) continue;
    if(width>params.minCrossing) {
      const half=width/2-params.curbClearance;
      for(const back of [false,true]) {
        if(!(back?end:start)) continue;
        const a=back?total-end-zebra:start;
        for(let v=-half;v+bar<=half;v+=bar+gap) stripe('crossing',a,a+zebra,v,v+bar);
        const stop=a+(back?-gap:zebra+gap);
        stripe('crossing',stop,stop+paint*2,-half,half);
      }
    }
    const u=start?start+zebra+1:0,limit=end?total-end-zebra-1:total;
    if(Number.isInteger(lanes)&&lanes>0&&lanes<=8) {
      const travel=Math.min(width,Math.max(width-(s.parking||0)*params.parking,lanes*params.minLane));
      for(let lane=1;lane<lanes;lane++) {
        const v=travel*(lane/lanes-0.5);
        if(twoWay&&lane===Math.ceil(lanes/2)) {
          for(const off of [-paint,paint]) for(let a=u;a<limit;a+=dash)
            stripe('yellow',a,Math.min(limit,a+dash),v+off,v+off+paint);
        } else for(let a=u;a+dash<limit;a+=period) stripe('white',a,a+dash,v,v+paint);
      }
      if(width>travel+1) for(const v of [-travel/2,travel/2])
        for(let a=u;a<limit;a+=dash) stripe('white',a,Math.min(limit,a+dash),v,v+paint);
    }
    for(let a=u+coverPitch*0.45;a<limit-1;a+=coverPitch) {
      const centre=point(a,width*0.16);
      const ring=[];
      for(let k=0;k<12;k++) ring.push([centre[0]+params.coverRadius*Math.cos(k*Math.PI/6),centre[1]+params.coverRadius*Math.sin(k*Math.PI/6)]);
      add('covers',ring);
    }
  }
  return valid.length;
}
