import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surfaces as p, tuning } from '../flight/tuning';
import { createRandom } from '../core/random';
import { spawnTower } from './testWorld';

const up=new T.Vector3(0,1,0);

function painted(n:number,paint:(ctx:CanvasRenderingContext2D)=>void) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d')!;
  paint(ctx);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  // Paint is seen at grazing angles from the pad. Three clamps to the GPU limit.
  map.anisotropy=16;
  return map;
}

function glass() {
  return painted(p.glassSize,ctx=>{
    const n=ctx.canvas.width;
    const sky=ctx.createLinearGradient(0,0,n*0.27,n);
    sky.addColorStop(0,'#b7d6e4');sky.addColorStop(0.23,'#63859a');sky.addColorStop(0.54,'#2a4858');
    sky.addColorStop(0.8,'#456675');sky.addColorStop(1,'#122738');
    ctx.fillStyle=sky;ctx.fillRect(0,0,n,n);
    const random=createRandom(1701);
    for(let x=0;x<n;x+=32) {
      ctx.fillStyle='rgba(7,25,38,'+(0.05+random()*0.25)+')';
      ctx.fillRect(x,0,32,n);
      for(let y=0;y<n;y+=n/p.floors) {
        const h=n/p.floors;
        ctx.fillStyle=random()<0.05?'rgba(255,223,155,0.35)':'rgba(197,225,249,'+random()*0.16+')';
        ctx.fillRect(x+1,y+2,30,h-4);
        ctx.fillStyle='#132738';ctx.fillRect(x,y,32,2.2);
        ctx.fillStyle='#9db9c3';ctx.fillRect(x,y+2,32,0.7);
      }
      ctx.fillStyle='#121f2b';ctx.fillRect(x,0,2,n);
      ctx.fillStyle='#b4d0d5';ctx.fillRect(x+2,0,1,n);
    }
  });
}

function deck() {
  return painted(p.deckSize,ctx=>{
    const n=ctx.canvas.width;
    ctx.translate(n/2,n/2);ctx.scale(n/1000,n/1000);
    const rand=createRandom(12);
    for(let x=-500;x<500;x+=50) for(let y=-500;y<500;y+=50) {
      const a=Math.floor(rand()*13);
      ctx.fillStyle='rgb('+(44+a)+','+(57+a)+','+(65+a)+')';
      ctx.fillRect(x+0.6,y+0.6,49,49);
    }
    function ring(r:number,width:number,color:string) {
      ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    const line='#dce8dd',warm='#f6b65d',dark='#14232d';
    ring(380,54,dark);ring(396,2,line);ring(364,5,warm);ring(314,2,'#9faeae');
    ring(240,9,line);ring(227,2,line);ring(84,3,line);
    for(let i=0;i<120;i++) {
      ctx.save();ctx.rotate(i*Math.PI/60);
      ctx.fillStyle=i%5===0?line:'#7b929b';
      ctx.fillRect(-1.5,368,3,i%5===0?19:9);
      ctx.restore();
    }
    for(let i=0;i<4;i++) {
      ctx.save();ctx.rotate(i*Math.PI/2);
      ctx.fillStyle=warm;
      for(let j=0;j<3;j++) {
        ctx.beginPath();
        const y=260+j*18;
        ctx.moveTo(-32,y+17);ctx.lineTo(0,y);ctx.lineTo(32,y+17);ctx.lineTo(32,y+25);
        ctx.lineTo(0,y+8);ctx.lineTo(-32,y+25);ctx.fill();
      }
      ctx.fillStyle=line;ctx.fillRect(-2,85,4,152);
      // Edge plates read upright from the pad, tops toward the parapet,
      // and the text is fitted inside its plate so it never spills.
      ctx.fillStyle=dark;ctx.fillRect(-110,416,220,50);
      ctx.save();ctx.translate(0,441);ctx.rotate(Math.PI);
      const label=i%2===0?'LANDING 01':'MIDTOWN';
      ctx.font='bold 30px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=line;
      ctx.fillText(label,0,1,196);
      ctx.restore();
      ctx.rotate(Math.PI/4);ctx.fillStyle=dark;ctx.fillRect(-94,457,188,38);
      ctx.fillStyle=warm;
      for(let j=-85;j<85;j+=16) {
        ctx.beginPath();ctx.moveTo(j,461);ctx.lineTo(j+8,461);ctx.lineTo(j,490);ctx.lineTo(j-8,490);ctx.fill();
      }
      ctx.restore();
    }
    ctx.font='bold 92px sans-serif';ctx.textAlign='center';ctx.fillStyle=line;ctx.fillText('01',0,32);
    for(let i=0;i<45000;i++) {
      ctx.fillStyle=i%2?'#ffffff0c':'#00000015';
      ctx.fillRect(rand()*1000-500,rand()*1000-500,rand()*2,1);
    }
  });
}

// Recessed glass tiers inside the original square collision envelope.
// The flared transfer structure supports a full-width landing deck.
export function makeTower(parent:T.Group,plain:T.Mesh) {
  const {width:w,height:h,depth:d,x,z}=spawnTower;
  const cfg=tuning.midtown;
  const root=new T.Group();
  root.position.set(x,0,z);parent.add(root);
  const low=new T.Group(),medium=new T.Group(),fine=new T.Group();
  root.add(low,medium,fine);
  const metal=(color:number)=>new T.MeshStandardMaterial({color,metalness:0.32,roughness:0.4});
  const dark=metal(p.trim),edge=metal(p.silver),copper=metal(p.bronze);
  // One glass texture covers glassHeight metres and repeats up taller towers.
  const curtain=glass();
  curtain.wrapT=T.RepeatWrapping;
  const repeat=h/p.glassHeight;
  const facade=new T.MeshStandardMaterial({map:curtain,roughness:0.23,metalness:0.24});
  const cyan=new T.MeshStandardMaterial({color:p.teal,emissive:p.teal});
  const gold=new T.MeshStandardMaterial({color:p.amber,emissive:p.amber});
  const batches=new Map<T.Group,Map<T.Material,T.BufferGeometry[]>>();
  function add(group:T.Group,mat:T.Material,geo:T.BufferGeometry) {
    let batch=batches.get(group);
    if(!batch){batch=new Map();batches.set(group,batch);}
    const list=batch.get(mat)??[];
    list.push(geo);batch.set(mat,list);
  }
  const accents=[new T.Group(),new T.Group(),new T.Group()];
  const beacons=[new T.Group(),new T.Group(),new T.Group()];
  const pad=[new T.Group(),new T.Group(),new T.Group()];
  root.add(...accents,...beacons,...pad);
  const box=(width:number,height:number,depth:number)=>new T.BoxGeometry(width,height,depth);
  const tierHeight=(h-p.deckThickness)/p.setbacks.length;
  for(const [index,inset] of p.setbacks.entries()) {
    const span=w-2*inset, bottom=index*tierHeight;
    const shaft=box(span,tierHeight,d-2*inset);
    // Each tier samples its own portion of the same continuous curtain wall.
    const uv=shaft.getAttribute('uv');
    for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*span/w,repeat*(index+uv.getY(i))/p.setbacks.length);
    add(low,facade,shaft.translate(0,bottom+tierHeight/2,0));
    add(low,dark,box(span+1.7,2.4,span+1.7).translate(0,bottom+tierHeight-1.2,0));
  }
  // Flare out from the narrowest tier to the pad. Recess the metal
  // between vertical ribs so the top reads distinctly from below.
  const cap=box(w-1,p.flare,d-1);
  const corners=cap.getAttribute('position');
  const ratio=(w-p.setbacks.at(-1)!*2)/(w-1);
  for(let i=0;i<corners.count;i++) if(corners.getY(i)<0)
    corners.setXYZ(i,corners.getX(i)*ratio,corners.getY(i),corners.getZ(i)*ratio);
  cap.computeVertexNormals();
  add(low,dark,cap.translate(0,h-p.deckThickness-p.flare/2,0));
  add(low,dark,box(w,p.deckThickness,d).translate(0,h-p.deckThickness/2,0));
  const lobbyGlass=new T.MeshStandardMaterial({color:p.glass,roughness:0.15,metalness:0.35});
  add(low,lobbyGlass,box(w-0.8,p.lobby,d-0.8).translate(0,p.lobby/2,0));
  for(let face=0;face<4;face++) {
    const q=new T.Quaternion().setFromAxisAngle(up,face*Math.PI/2);
    function beam(group:T.Group,mat:T.Material,u:number,y:number,v:number,span:number,height:number,depth:number) {
      add(group,mat,box(span,height,depth).translate(u,y,v).applyQuaternion(q));
    }
    // Recessed bronze-framed entry bays below the continuous canopy.
    beam(low,dark,0,p.lobby,19.5,w,0.42,1);
    beam(medium,copper,0,0.24,19.7,w,0.48,0.34);
    beam(accents[1]!,gold,0,p.lobby-0.25,19.87,w,0.08,0.12);
    for(let i=-9;i<=9;i++) {
      beam(medium,edge,i*2,p.lobby/2,19.65,0.1,p.lobby,0.22);
      if(i%3===0) beam(low,copper,i*2,p.lobby/2,19.71,0.35,p.lobby,0.54);
    }
    beam(medium,edge,0,p.lobby*0.68,19.73,36,0.1,0.1);
    // Four folded corner blades finish at different heights. The clear
    // central circle stays inside their bases. Everything above it is trim.
    const bladeHeight=p.crown[face]!;
    function blade(width:number,depth:number,offset:number,tip:number,material:T.Material,batch:T.Group) {
      const drop=tierHeight;
      const fin=box(width,drop+tip,depth);
      const pos=fin.getAttribute('position');
      for(let n=0;n<pos.count;n++) {
        const top=pos.getY(n)>0;
        const slice=(pos.getZ(n)/depth+0.5)*tip*0.38;
        pos.setXYZ(n,pos.getX(n)+p.bladeOffset+offset-(top?0:6),top?h+tip-slice:h-drop,
          pos.getZ(n)+p.bladeOffset-(top?0:6));
      }
      fin.computeVertexNormals();
      add(batch,material,fin.applyQuaternion(q));
    }
    // Dark metal with the same cyan inlay as the shaft spines. No bronze or
    // silver side plates: they read as brown and grey slabs from below.
    blade(2.5,2.9,0,bladeHeight,dark,low);
    blade(0.32,3.12,0.35,bladeHeight,cyan,accents[1]!);
    for(const [index,inset] of p.setbacks.entries()) {
      const r=w/2-inset;
      const y=index*tierHeight,mid=y+tierHeight/2;
      for(const sign of [-1,1]) {
        // Silver perimeter columns and stepped reveals frame the glass.
        beam(low,edge,sign*(r-0.7),mid,r,1.35,tierHeight,1.3);
        beam(medium,copper,sign*(r-1.6),mid,r,0.38,tierHeight,0.72);
        const spine=sign*r*0.55;
        beam(low,dark,spine,mid,r,1.5,tierHeight,1.3);
        beam(accents[0]!,cyan,spine,mid,r+0.69,0.27,tierHeight-1,0.12);
        beam(fine,copper,spine+sign*0.65,mid,r+0.69,0.12,tierHeight,0.12);
      }
      beam(medium,copper,0,y+tierHeight-0.36,r+0.87,2*r+1.7,0.42,0.12);
      beam(accents[1]!,cyan,0,y+tierHeight-2,r+0.87,2*r+1.7,0.2,0.12);
      for(let i=-5;i<=5;i++) beam(fine,edge,i*r/6,mid,r,0.076,tierHeight-1,0.16);
    }
    for(let i=0;i<10;i++) {
      const radius=(w-1)/2-(1-ratio)*(w-1)/2*(i+1)/11;
      beam(medium,i%3===0?copper:edge,0,h-p.deckThickness-p.flare*(i+1)/11,radius,
        2*radius,0.25,0.4);
    }
    beam(low,copper,0,h-1.6,19.4,39.9,0.42,1);
    beam(accents[2]!,cyan,0,h-0.64,19.98,39.9,0.18,0.04);
    beam(pad[1]!,edge,0,h+0.025,19.65,39.4,0.05,0.42);
    for(let i=-4;i<=4;i++) beam(beacons[2]!,gold,i*p.lampPitch,h+0.06,19.65,1.3,0.06,0.19);
  }
  const roof=new T.MeshStandardMaterial({map:deck(),roughness:0.86});
  const roofGeo=new T.PlaneGeometry(w,d);
  roofGeo.applyQuaternion(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2));
  add(pad[0]!,roof,roofGeo.translate(0,h+0.012,0));
  for(let i=0;i<p.beaconCount;i++) {
    const a=i*2*Math.PI/p.beaconCount;
    const pos=new T.Vector3(Math.sin(a)*p.padRadius,h+0.054,Math.cos(a)*p.padRadius);
    const rot=new T.Quaternion().setFromAxisAngle(up,a);
    add(pad[2]!,dark,box(1.38,0.075,0.49).applyQuaternion(rot).translate(pos.x,h+0.042,pos.z));
    add(beacons[i%4?1:0]!,gold,box(1.12,0.092,0.22).applyQuaternion(rot).translate(pos.x,pos.y,pos.z));
  }
  for(const [group,batch] of batches) for(const [mat,parts] of batch) {
    const geometry=mergeGeometries(parts);
    group.add(new T.Mesh(geometry,mat));
    for(const part of parts) part.dispose();
  }
  root.traverse(o=>{o.updateMatrix();o.matrixAutoUpdate=false;});
  return function updateTower() {
    root.visible=cfg.tower.enabled;
    plain.visible=!root.visible;
    medium.visible=cfg.tower.quality>=2;
    fine.visible=cfg.tower.quality>=3;
    cyan.emissiveIntensity=cfg.accents.power;
    gold.emissiveIntensity=cfg.lights.power;
    for(let i=0;i<3;i++) {
      accents[i]!.visible=cfg.accents.enabled&&cfg.accents.quality>=i+1;
      pad[i]!.visible=cfg.pad.enabled&&cfg.pad.quality>=i+1;
      beacons[i]!.visible=cfg.pad.enabled&&cfg.lights.enabled&&cfg.lights.quality>=i+1;
    }
  };
}
