import { MathUtils } from 'three/webgpu';
import { Sculpt, type Surface } from './sculpt';
import { suitTuning } from './suitTuning';

const { smoothstep, lerp } = MathUtils;

export function helmet(mesh: Sculpt) {
  const { brow, eyeHeight, eyeWidth } = suitTuning.armour;
  const shell = mesh.loft([
    [1660,25,30,54],[1664,40,55,32],[1678,54,79,15],[1697,61,89,6],
    [1725,69,94,1],[1751,77,101],[1770,81,102],[1787,82,102],
    [1810,82,101],[1835,80,97],[1853,76,90],[1868,68,80],
    [1880,57,66],[1890,42,48],[1897,24,27],[1900,0,0],
  ], 64, 'shell', 0.77);

  // A shallow brow with a flattened V at the crown and a turned-up temple at each end.
  const forehead = (t: number) => 1839 + 33*smoothstep(Math.abs(t),0.08,0.74) - 9*smoothstep(Math.abs(t),0.8,1);
  const browLine = (t: number) => 1786 + 11*t*t + 5*smoothstep(Math.abs(t),0.78,1);
  const visor = (u: number, v: number, lip: number) => {
    const t = u*2-1;
    const strength = Math.min(smoothstep(v,0,0.1),smoothstep(1-v,0,0.12),smoothstep(1-Math.abs(t),0,0.08));
    return shell(t*(60+9*v),lerp(browLine(t),forehead(t),v),
      lip + strength * (7 - 4*v) * brow);
  };
  mesh.grid(56,12,(u,v)=>visor(u,v,0.6),'gold');
  mesh.grid(56,2,(u,v)=>{
    const t = 2*u-1;
    return shell(t*69,forehead(t)+v*1.3,0.8);
  },'joint');
  mesh.grid(56,4,(u,v)=>{
    const t = 2*u-1;
    return shell(t*64,browLine(t)-12*(1-v),1.5+2*v*brow);
  },'recess');

  // Cheeks narrow into a flat upper lip. Pull their outer corners back towards the ears.
  const mouth = (t: number) => 1709 - 7*smoothstep(Math.abs(t),0.66,0.91);
  mesh.grid(56,14,(u,v)=>{
    const t = u*2-1;
    const angle = t*(32+23*smoothstep(v,0,1)+11*v**5);
    const top = 1781 + 11*t*t - 4*smoothstep(Math.abs(t),0.17,0.29) + 6*smoothstep(Math.abs(t),0.7,1);
    const edge = Math.min(smoothstep(1-Math.abs(t),0,0.22),smoothstep(1-v,0,0.14));
    return shell(angle,lerp(mouth(t),top,v),1+edge*(6+1.5*v-4*t*t));
  },'gold');
  mesh.grid(40,2,(u,v)=>{
    const t = u*2-1;
    return shell(t*32,mouth(t)-2.4*v,1+smoothstep(1-Math.abs(t),0,0.22)*(6-4*t*t));
  },'recess',false,true);
  mesh.grid(40,6,(u,v)=>{
    const t = 2*u-1;
    return shell(t*(48-16*v),lerp(1694-15*smoothstep(Math.abs(t),0.34,0.92),mouth(t)-2,v),
      1+smoothstep(1-Math.abs(t),0,0.22)*(6-4*t*t));
  },'gold');
  mesh.grid(40,8,(u,v)=>{
    const t = 2*u-1;
    return shell(t*(34+14*v),lerp(1660+6*t*t,1694-15*smoothstep(Math.abs(t),0.34,0.92),v),
      1+(7+3*Math.sin(v*Math.PI))*smoothstep(1-Math.abs(t),0,0.6));
  },'red');

  for (const s of [-1,1]) {
    const eye: Surface = (x,y,h) => shell(s*29+(x-s*29)*eyeWidth,1782+(y-1782)*eyeHeight,h+3);
    const side = shell;
    function inset(at: Surface, points: [number,number][], h: number,
                   tone: 'recess'|'eye'|'edge'|'plate'|'shell', base: number) {
      mesh.plate(at,points.map(([x,y])=>[s*x,y]),h,tone,base,0.18,0);
    }
    inset(eye,[[12,1784],[45,1791],[47,1783],[37,1778],[15,1777],[11,1780]],2,'recess',0);
    inset(eye,[[15,1783],[43,1789],[44,1784],[36,1780],[17,1779],[14,1781]],0.9,'eye',2);
    inset(side,[[39,1866],[58,1864],[55,1860],[40,1862]],1.1,'recess',3.8);
    inset(side,[[37,1700],[45,1734],[62,1747],[57,1706],[46,1693]],4,'edge',0);
    inset(side,[[40,1701],[47,1731],[58,1742],[54,1708],[46,1697]],1,'recess',4.2);
    inset(side,[[63,1758],[69,1805],[88,1821],[98,1801],[91,1765],[76,1746]],5,'edge',0);
    inset(side,[[68,1758],[73,1802],[84,1812],[91,1798],[85,1769],[77,1754]],1,'recess',5);
    inset(side,[[55,1691],[67,1741],[96,1764],[102,1809],[124,1812],[128,1742],[99,1694]],5,'shell',0);
  }
  mesh.band(shell,180,78,t=>[1737-21*t*t,1818-11*t*t],6,'shell',36);
  mesh.band(shell,180,84,t=>[1815-10*t*t,1836-12*t*t],4,'plate',36);
}
