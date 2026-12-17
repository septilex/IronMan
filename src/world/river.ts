import * as T from 'three/webgpu';
import {cameraPosition, color, dot, mix, normalize, positionWorld, reflect, smoothstep, texture,
  sin, time, uniform, uv, vec2, vec3} from 'three/tsl';
import {surfaces as p,tuning} from '../flight/tuning';
import {createRandom} from '../core/random';
import {skyTint} from './sky';

// Tileable slope field. At grazing angles the reflected ray samples the
// pale horizon. A steeper downward view picks up more of the deep river.
function slopes() {
  const n=p.waveTexels,noise=new Float32Array(n*n),rng=createRandom(9147);
  for(let i=0;i<noise.length;i++) noise[i]=rng()-0.5;
  const pixels=new Uint8Array(n*n*4);
  for(let y=0,i=0;y<n;y++) for(let x=0;x<n;x++) {
    let dx=0,dz=0;
    for(let k=1;k<=16;k*=2) {
      dx+=noise[y*n+(x+k)%n]!-noise[y*n+(x+n-k)%n]!;
      dz+=noise[(y+k)%n*n+x]!-noise[(y+n-k)%n*n+x]!;
    }
    pixels[i++]=T.MathUtils.clamp(128+dx*53,0,255);
    pixels[i++]=T.MathUtils.clamp(128+dz*53,0,255);
    pixels[i++]=128+noise[y*n+x]!*240;pixels[i++]=255;
  }
  const tex=new T.DataTexture(pixels,n,n);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

export function makeRiver(group:T.Group,sea:T.Mesh,rings:[number,number][][]) {
  const cfg=tuning.midtown;
  const speed=uniform(cfg.water.speed),ripple=uniform(cfg.water.ripple);
  const shine=uniform(1),detail=uniform(1),edge=uniform(1),breadth=uniform(1);
  const noise=slopes(),phase=time.mul(speed);
  const a=texture(noise,positionWorld.xz.div(vec2(p.waveSmall[0]!,p.waveSmall[1]!)).add(vec2(phase.mul(p.pitch),phase.mul(p.pitch*2))));
  const b=texture(noise,positionWorld.zx.div(vec2(p.waveLarge[0]!,p.waveLarge[1]!)).add(vec2(phase.mul(-p.pitch/2),phase.mul(p.pitch*0.375))));
  const slopesXY=a.rg.sub(0.5).add(b.gr.sub(0.5).mul(detail)).mul(ripple);
  const shape=texture(noise,positionWorld.xz.div(580).add(phase.mul(0.002)));
  const swell=sin(positionWorld.x.mul(p.swell[0]!).add(positionWorld.z.mul(p.swell[1]!)).add(phase).add(shape.r.mul(8)))
    .add(sin(positionWorld.z.mul(p.swell[2]!).sub(phase.mul(1.5)).add(b.r.mul(9))));
  const attenuation=smoothstep(0,p.swellFade,positionWorld.sub(cameraPosition).length()).oneMinus();
  const n=normalize(vec3(slopesXY.x,1,slopesXY.y.add(swell.mul(ripple).mul(0.12).mul(attenuation))));
  const v=normalize(positionWorld.sub(cameraPosition));
  const r=reflect(v,n);
  const fresnel=dot(v.negate(),n).clamp(0,1).oneMinus().pow(3);
  const sky=mix(mix(skyTint.horizon,skyTint.zenith,0.55),skyTint.zenith,smoothstep(0.1,0.7,r.y)).mul(0.72);
  const deep=mix(color(p.river),color(p.waterTint),b.r.mul(0.66)).mul(skyTint.night.mul(-0.7).add(1));
  const specular=skyTint.sun.mul(dot(r,skyTint.sunDir).clamp(0,1).pow(p.glint).mul(shine));
  const water=new T.MeshBasicNodeMaterial();
  water.colorNode=mix(deep,sky,fresnel.mul(p.skyPower).add(0.07).mul(shine))
    .add(specular.mul(1.7)).mul(a.g.sub(0.5).mul(0.46).add(1));
  const flat=sea.material;
  sea.renderOrder=-120;
  water.depthWrite=false;
  sea.position.y=p.waterLevel;
  const verts:number[]=[],coords:number[]=[],indices:number[]=[];
  for(const ring of rings) {
    let last=-1;
    for(let i=0;i<ring.length;i++) {
      const [x,z]=ring[i]!;
      const prev=ring[(i+ring.length-1)%ring.length]!,next=ring[(i+1)%ring.length]!;
      const dx=next[0]-prev[0],dz=next[1]-prev[1];
      const k=cfg.foam.width/Math.max(0.001,Math.hypot(dx,dz));
      const base=verts.length/3;
      for(const dir of [-1,1]) {
        verts.push(x+dir*k*dz,p.waterLevel+p.foamLift,z-dir*k*dx);
        coords.push(0,dir);
      }
      if(last>=0) indices.push(last,last+1,base,base,last+1,base+1);
      last=base;
    }
  }
  const band=new T.BufferGeometry();
  band.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  band.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  band.setIndex(indices);
  const foam=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:T.DoubleSide});
  foam.colorNode=color(p.foamTint);
  foam.opacityNode=smoothstep(0.23,0.79,a.b.mul(edge).add(b.r.mul(0.45)))
    .mul(uv().y.abs().mul(breadth).clamp(0,1).oneMinus().pow(2));
  const line=new T.Mesh(band,foam);
  group.add(line);
  const initialWidth=cfg.foam.width;
  return function updateRiver() {
    sea.material=cfg.water.enabled?water:flat;
    speed.value=cfg.water.speed;
    ripple.value=cfg.water.ripple;
    detail.value=cfg.water.quality/3;
    shine.value=cfg.reflection.enabled?cfg.reflection.quality/3:0;
    edge.value=cfg.foam.quality/3;
    breadth.value=initialWidth/Math.max(0.05,cfg.foam.width);
    line.visible=cfg.water.enabled&&cfg.foam.enabled;
  };
}
