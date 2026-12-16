import { MathUtils } from 'three/webgpu';
import type { Sculpt, Surface } from './sculpt';
import { suitTuning } from './suitTuning';

const lights = suitTuning.lights;

// A hexagonal bezel follows the local curvature. Account for narrowing surfaces at the collar.
export function accentLight(mesh: Sculpt, at: Surface, angle: number, y: number, tilt: number, base: number) {
  const { slitWidth, slitLength, border, bezelHeight } = lights;
  const a = at(angle-0.5,y,0), b = at(angle+0.5,y,0);
  const mmPerDegree = Math.hypot(b[0]-a[0], b[2]-a[2]);
  const rad = MathUtils.degToRad(tilt);
  const c = Math.cos(rad), s = Math.sin(rad);
  const hex = [[1,-0.58],[1,0.58],[0,1],[-1,0.58],[-1,-0.58],[0,-1]] as const;
  const surface: Surface = (x,v,h) => at(angle+(c*x+s*v)/mmPerDegree,y+c*v-s*x,h);
  function ring(u: number, padding: number, height: number) {
    const [x,v] = hex[Math.round(u*6)]!;
    return surface(x*(slitWidth/2+padding),v*(slitLength/2+padding),height);
  }
  const top = base*suitTuning.armour.relief + bezelHeight;
  mesh.grid(6,2,(u,v)=>ring(u,border*(2-v),v ? top*v : 0),'gap',true);
  mesh.grid(6,1,(u,v)=>ring(u,border*(1-v),top+v*bezelHeight/2),'grey',true);
  mesh.grid(6,1,(u,v)=>v ? surface(0,0,top+bezelHeight) : ring(u,0,top+bezelHeight/2),
    'accent',true,false,true);
}

export function palmLight(mesh: Sculpt, glove: Surface) {
  const { palmRadius, border, bezelHeight } = lights;
  const disc = (u: number, r: number, lift: number) => {
    const a = u*2*Math.PI;
    return glove(-90+MathUtils.radToDeg(Math.asin(r*Math.cos(a)/54)), -60+r*Math.sin(a), lift);
  };
  mesh.grid(24,2,(u,v)=>disc(u,palmRadius+2*border*(1-v),bezelHeight*v),'grey',true);
  mesh.grid(24,1,(u,v)=>disc(u,palmRadius*(1-v),bezelHeight),'palm',true,false,true);
  mesh.markEmitter(disc(0,0,bezelHeight));
}

export function soleLight(mesh: Sculpt, sole: Surface) {
  const { soleRadius, border, bezelHeight } = lights;
  const disc: Surface = (u,r,h) => [r*Math.cos(u*2*Math.PI),h,34+r*Math.sin(u*2*Math.PI)];
  mesh.grid(32,1,(u,v)=>v ? disc(u,soleRadius+border,0) : sole(90-u*360,0,0),'gap',true);
  mesh.grid(32,1,(u,v)=>disc(u,soleRadius+border*(1-v),v*bezelHeight),'grey',true);
  mesh.grid(32,1,(u,v)=>disc(u,soleRadius*(1-v),bezelHeight),'sole',true,false,true);
  mesh.markEmitter(disc(0,0,bezelHeight));
}
