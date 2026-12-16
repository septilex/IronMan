import { MathUtils } from 'three/webgpu';
import { Sculpt, strip, type Surface } from './sculpt';
import { suitTuning } from './suitTuning';
import { along, aside, type Curve } from './torsoShape';

const { smoothstep, lerp, clamp } = MathUtils;
/** A straight 0..1 slope between two points, for creased rather than flowing edges. */
const ramp = (x: number, from: number, to: number) => clamp((x-from)/(to-from),0,1);

export function helmet(mesh: Sculpt) {
  const { brow, eyeHeight, eyeWidth } = suitTuning.armour;
  const shell = Sculpt.through([
    [1640,42,40,52],
    [1660,42,40,52],[1664,54,60,35],[1678,64,79,15],[1697,71,89,6],
    [1725,77,95,1],[1751,81,101],[1770,81,102],[1787,82,102],
    [1810,82,101],[1835,80,97],[1853,76,90],[1868,68,80],
    [1880,57,66],[1890,42,48],[1897,24,27],[1900,0,0],
  ],0.77);
  // The lower edge rises behind the jaw to an arch cut out over the back of the neck.
  const rim: Curve = [[0,1660],[70,1662],[90,1684],[104,1700],[118,1721],[140,1731],[155,1741],[166,1757],[180,1762]];
  mesh.skin(shell,60,28,a=>along(rim,aside(a)),()=>1900,'shell',5);
  mesh.grid(48,1,(u,v)=>{
    const a = u*360, [x,y,z] = shell(a,along(rim,aside(a)),-5);
    return v ? [0,1790,0,a] : [x,y,z,a];
  },'joint',true,true,true);

  // The faceplate dips in a deep V with a flat bottom, its straight sides rising to the temples.
  const forehead = (t: number) => 1833 + 39*ramp(Math.abs(t),0.13,0.66) - 7*smoothstep(Math.abs(t),0.78,1);
  const browLine = (t: number) => 1787 + 10*t*t + 5*smoothstep(Math.abs(t),0.78,1);
  const visor = (u: number, v: number, lip: number) => {
    const t = u*2-1;
    const strength = Math.min(smoothstep(v,0,0.1),smoothstep(1-v,0,0.12),smoothstep(1-Math.abs(t),0,0.08));
    return shell(t*(61+9*v),lerp(browLine(t),forehead(t),v),
      lip + strength * (7 - 4*v) * brow);
  };
  mesh.grid(72,12,(u,v)=>visor(u,v,0.6),'gold');
  mesh.grid(72,2,(u,v)=>{
    const t = 2*u-1;
    return shell(t*70,forehead(t)+v*2,0.8);
  },'joint');
  mesh.grid(56,4,(u,v)=>{
    const t = 2*u-1;
    return shell(t*54,browLine(t)-14*(1-v),1.5+2*v*brow);
  },'recess');

  // The faceplate runs unbroken up the nose and round the temples. Only the eyes are cut out.
  const mouth = (t: number) => 1710 - 8*ramp(Math.abs(t),0.66,0.82) + 5*ramp(Math.abs(t),0.84,1);
  mesh.grid(72,14,(u,v)=>{
    const t = u*2-1, x = Math.abs(t);
    const angle = t*(38+18*smoothstep(v,0,1)+6*v**5);
    const socket = smoothstep(x,0.13,0.19)*(1-smoothstep(x,0.8,0.88));
    const top = lerp(browLine(t)-0.5,1776+3*x,socket);
    const edge = Math.min(smoothstep(1-x,0,0.16),lerp(1,smoothstep(1-v,0,0.14),socket));
    return shell(angle,lerp(mouth(t),top,v),1+edge*(6+1.5*v-4*t*t));
  },'gold');
  // Lip plate with wings down to the jaw, then a separate faceted chin.
  const lip = (t: number) => 1694 - 17*ramp(Math.abs(t),0.4,0.76) + 10*ramp(Math.abs(t),0.8,1);
  mesh.grid(48,2,(u,v)=>{
    const t = u*2-1;
    return shell(t*40,mouth(t)-2.6*v,1+smoothstep(1-Math.abs(t),0,0.16)*(5.2-4*t*t));
  },'recess',false,true);
  mesh.grid(48,6,(u,v)=>{
    const t = 2*u-1;
    return shell(t*(52-13*v),lerp(lip(t),mouth(t)-2.6,v),
      1+smoothstep(1-Math.abs(t),0,0.16)*(6.5-4*t*t));
  },'gold');
  mesh.grid(48,2,(u,v)=>{
    const t = 2*u-1;
    return shell(t*52,lip(t)-2.4*(1-v),1+smoothstep(1-Math.abs(t),0,0.2)*(4.8-4*t*t));
  },'recess');
  mesh.grid(48,8,(u,v)=>{
    const t = 2*u-1, x = Math.abs(t);
    return shell(t*(40+12*v),lerp(1660+4*t*t,lip(t)-2.4,v),
      1+(smoothstep(v,0,0.3)*6+2.5*ramp(v,0.25,0.6))*(1-ramp(x,0.46,0.74)));
  },'red');

  for (const s of [-1,1]) {
    const eye: Surface = (x,y,h) => shell(s*29+(x-s*29)*eyeWidth,1782+(y-1782)*eyeHeight,h+3);
    function inset(at: Surface, points: [number,number][], h: number,
                   tone: 'recess'|'eye'|'edge'|'plate'|'shell', base: number) {
      mesh.plate(at,points.map(([x,y])=>[s*x,y]),h,tone,base,0.18,0);
    }
    inset(eye,[[14,1784.5],[42,1791],[45,1787],[38,1779],[18,1777],[13,1780]],0.9,'eye',1.4);
    inset(shell,[[41,1867],[60,1864.5],[57,1859],[46,1861.5]],1.1,'recess',3.8);
    // Long slot in the jaw, and a thin crescent where the faceplate meets the back of the head.
    inset(shell,[[45,1698],[52,1734],[66,1750],[65,1708],[55,1690]],3.5,'plate',0);
    inset(shell,[[48.5,1700],[54,1731],[62.5,1743],[61.5,1709],[54,1695]],0.8,'recess',4);
    strip(mesh,shell,s,[[68,71,1744],[75,81,1758],[82,89,1780],[87,94,1804],[93,98,1826],[100,102,1840]],1.5,'recess');
    strip(mesh,shell,s,[[71,78,1743],[81,90,1757],[89,99,1780],[94,104,1804],[98,107,1826],[102,108,1840]],4,'shell');
    inset(shell,[[62,1689],[71,1737],[84,1750],[104,1770],[128,1764],[130,1730],[99,1692]],4.5,'shell',0);
  }
}
