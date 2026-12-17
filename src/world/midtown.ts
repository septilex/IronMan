import * as T from 'three/webgpu';
import { midtownBake, surfaces as palette, tuning } from '../flight/tuning';
import { unpack, type Manifest, type Progress } from './solids';
import { createRandom } from '../core/random';
import type {Tile} from './packed';

const control=tuning.midtown;
const layers=['park','plaza','pond','road','curb','crossing','white','yellow','covers','walk','median'] as const;
type Layer=typeof layers[number];
type Range=[number,number];
interface Cell {i:number;j:number;ranges:Partial<Record<Layer,Range>>}
export interface GroundIndex {origin:number[];tileSize:number;archive:Manifest['archive'];index:Cell[]}

export function validateGround(info:GroundIndex,vertices:Uint16Array,manifest:Manifest) {
  if (info.tileSize!==manifest.tileSize || info.origin[0]!==manifest.origin[0] ||
      info.origin[1]!==manifest.origin[1]) throw Error('Midtown grid mismatch');
  const keys=new Set<string>();
  let cursor=0;
  for (const tile of info.index) {
    const key=tile.i+','+tile.j;
    if(keys.has(key)||!Number.isInteger(tile.i)||!Number.isInteger(tile.j)) throw Error('Bad ground cell');
    keys.add(key);
    for(const [layer,[offset,length]] of Object.entries(tile.ranges)) {
      if(!layers.includes(layer as Layer)||offset!==cursor||!Number.isInteger(length)||length<=0||length%6)
        throw Error('Bad surface range');
      cursor+=length;
    }
  }
  if(!cursor||cursor!==vertices.length||vertices.some(v=>v>info.tileSize*100)) throw Error('Invalid surface data');
}

// UVs follow the avenue grid and stay continuous across tile boundaries.
function surfaceMap(layer:Layer) {
  const n=palette.texels, pixels=new Uint8Array(n*n*4);
  const rng=createRandom(112+(layers.indexOf(layer)+1)*71);
  const pavement=layer==='walk'||layer==='median'||layer==='plaza';
  const div=palette.repeat/palette.joints*(layer==='plaza'?2:1);
  for(let y=0,i=0;y<n;y++) for(let x=0;x<n;x++) {
    const u=x/n,v=y/n;
    const patch=Math.sin(u*12.566+Math.sin(v*6.283))*Math.cos(v*18.85)+Math.sin(31.416*u+12.566*v);
    let shade=224+patch*6+(rng()-0.5)*32;
    if(pavement) {
      const a=u*div,b=v*div;
      const seam=Math.min(a%1,b%1);
      shade+=9*Math.sin(Math.floor(a)*42+Math.floor(b)*23);
      if(seam<0.014) shade*=0.68;
      else if(seam<0.026) shade+=16;
    } else if(layer==='road') {
      shade+=(rng()-0.5)*54-32*Math.pow(Math.sin(v*12.566),8);
      if(u>0.34&&u<0.57&&v>0.41&&v<0.64) shade-=38;
      if(v>0.08&&v<0.52&&Math.abs(u-0.72-Math.sin(v*23)*0.024-Math.sin(v*95)*0.006)<0.0025) shade*=0.45;
    } else if(layer==='park') shade+=patch*3+(rng()-0.5)*40;
    else if(layer==='covers') {
      const d=Math.hypot(u-0.5,v-0.5);
      shade=d>0.42?100:d>0.39||d>0.30&&d<0.325?250:((x+y)%38<9||(x-y+n*38)%38<9)?188:108;
    } else if(rng()<0.06) shade*=0.55;
    const value=T.MathUtils.clamp(shade,0,255);
    pixels[i++]=value;pixels[i++]=value;pixels[i++]=value;pixels[i++]=255;
  }
  const map=new T.DataTexture(pixels,n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;map.needsUpdate=true;
  return map;
}

const options={
  park:control.parks,pond:control.parks,plaza:control.plazas,road:control.roads,
  walk:control.sidewalks,curb:control.sidewalks,median:control.sidewalks,crossing:control.crosswalks,
  yellow:control.lanes,white:control.lanes,covers:control.covers
};
const angle=palette.gridAngle*Math.PI/180;
const c=Math.cos(angle),s=Math.sin(angle);

// ShapeGeometry emits (east, north) as its UVs. Align the base slabs with
// the survey paving and share the sidewalk texture and its quality setting.
export function concreteBase(shape:T.Shape) {
  const geometry=new T.ShapeGeometry(shape);
  const uv=geometry.getAttribute('uv');
  for(let i=0;i<uv.count;i++) {
    const x=uv.getX(i),z=-uv.getY(i);
    uv.setXY(i,(c*x+s*z)/palette.repeat,(c*z-s*x)/palette.repeat);
  }
  return new T.Mesh(geometry,new T.MeshStandardMaterial({color:palette.concrete,roughness:1}));
}

function geometry(layer:Layer,cells:Cell[],data:Uint16Array,size:number) {
  let length=0;
  for(const cell of cells) length+=cell.ranges[layer]?.[1]??0;
  if(!length) return;
  const positions=new Float32Array(length*1.5),uv=new Float32Array(length);
  const y=(layers.indexOf(layer)+1)*palette.heightStep;
  let p=0,j=0;
  for(const cell of cells) {
    const range=cell.ranges[layer];
    if(!range) continue;
    const [start,count]=range;
    let cx=0,cz=0;
    for(let k=start;k<start+count;k+=2) {
      const x=cell.i*size+data[k]!/100,z=cell.j*size+data[k+1]!/100;
      positions[p++]=x;positions[p++]=y;positions[p++]=z;
      if(layer==='covers') {
        // Twelve-sided plates are stored as ten triangles sharing their east rim.
        if((k-start)%6===0) {cx=x-midtownBake.coverRadius;cz=z;}
        uv[j++]=0.5+(x-cx)/(2*midtownBake.coverRadius);
        uv[j++]=0.5+(z-cz)/(2*midtownBake.coverRadius);
      } else {
        const repeat=layer==='park'?palette.grassRepeat:palette.repeat;
        uv[j++]=(c*x+s*z)/repeat;uv[j++]=(c*z-s*x)/repeat;
      }
    }
  }
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.BufferAttribute(positions,3));
  result.setAttribute('uv',new T.BufferAttribute(uv,2));
  result.computeBoundingSphere();
  return result;
}

export async function loadSurfaces(group:T.Group,base:T.MeshStandardMaterial,manifest:Manifest,far:Map<Tile,{visible:boolean}>,progress:Progress) {
  const res=await fetch('/map/midtown.json');
  if(!res.ok) throw Error('Missing Midtown index');
  const info:GroundIndex=await res.json();
  const data=new Uint16Array(await unpack(info.archive));
  validateGround(info,data,manifest);
  const sectors:Cell[][]=[[],[],[],[]];
  for(const cell of info.index) sectors[(cell.i<0?1:0)+(cell.j<0?2:0)]!.push(cell);
  const states=[];
  const plates:{mesh:T.Mesh;fallback?:{visible:boolean}}[]=[];
  const lookup=new Map<string,{visible:boolean}>();
  for(const [tile,mesh] of far) lookup.set(tile.i+','+tile.j,mesh);
  for(const layer of layers) {
    const order=layers.indexOf(layer)+1;
    const map=surfaceMap(layer);
    // These coplanar surveys have an explicit order between the land base
    // and all buildings. Millimetre depth offsets alone fail at altitude.
    const material=new T.MeshStandardMaterial({color:palette[layer],map,flatShading:true,
      depthFunc:T.AlwaysDepth,roughness:1});
    const parent=new T.Group();
    parent.renderOrder=-80+order;
    parent.name='Midtown '+layer;
    group.add(parent);
    const batches=layer==='covers'?info.index.map(cell=>[cell]):sectors;
    for(const cells of batches) {
      const geo=geometry(layer,cells,data,info.tileSize);
      if(!geo) continue;
      const mesh=new T.Mesh(geo,material);
      mesh.matrixAutoUpdate=false;mesh.renderOrder=parent.renderOrder;mesh.receiveShadow=true;
      parent.add(mesh);
      if(layer==='covers') {
        const first=cells[0]!;
        plates.push({mesh,fallback:lookup.get(first.i+','+first.j)});
      }
    }
    states.push({parent,layer,options:options[layer],material,map,quality:-1});
    await progress('Paving Midtown',order,layers.length);
  }
  const loaded=states;
  return function updateGround(survey=false) {
    for(let i=0;i<loaded.length;i++) {
      const item=loaded[i]!;
      item.parent.visible=item.options.enabled;
      const q=item.options.quality;
      if(q!==item.quality) {
        item.quality=q;
        item.map.anisotropy=q>=3?4:1;
        item.map.needsUpdate=true;
        item.material.map=q>=2?item.map:null;
        item.material.needsUpdate=true;
        if(item.layer==='walk') {
          base.map=item.material.map;
          base.needsUpdate=true;
        }
      }
    }
    for(let i=0;i<plates.length;i++) {
      const plate=plates[i]!;
      plate.mesh.visible=survey||!plate.fallback?.visible;
    }
  };
}
