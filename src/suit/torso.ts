import { MathUtils } from 'three/webgpu';
import { Sculpt, strip, type Surface } from './sculpt';
import { suitTuning as settings } from './suitTuning';
import { accentLight } from './lights';
import {
  along, aside, beltEdge, bellyFolds, breastEdge, foldRelief, hipEdge, lumbarFolds, ribEdge, seatAt, torsoAt,
} from './torsoShape';

const shape = settings.armour;
const { smoothstep } = MathUtils;
const bump = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
  Math.exp(-(((x-cx)/rx)**2)-(((y-cy)/ry)**2));

/** Each part runs on up inside the one above, further at the back, so a deep bend opens no gap.
 * The hidden part is drawn in to stay clear of the plate that covers it. */
const overlap = (angle: number) => MathUtils.lerp(38,80,smoothstep(aside(angle),60,125));
const tuckedIn = (y: number, edge: number) => -13*smoothstep(y-edge,4,24);

export function pelvis(mesh: Sculpt) {
  const at: Surface = (a,y,lift) => {
    // The seat rolls under only between the legs. Beside that it runs on into the thighs.
    const curl = 1-smoothstep(y-along(hipEdge,aside(a)),0,38);
    return seatAt(a,y,lift+tuckedIn(y,along(beltEdge,aside(a)))-shape.tuck*curl*curl*(1-smoothstep(180-aside(a),12,30)));
  };
  mesh.skin(at,120,30,a=>along(hipEdge,aside(a)),a=>along(beltEdge,aside(a))+overlap(a),'shell',5);
  mesh.grid(40,1,(u,v)=>{
    const a = u*360, p = at(a,along(hipEdge,aside(a)),-5);
    return v ? [0,900,10,a] : p;
  },'joint',true,true,true);
  for (const s of [-1,1]) accentLight(mesh,at,180+s*64,1118,-s*38,1,22);
}

export function abdomen(mesh: Sculpt) {
  const at: Surface = (a,y,lift) => {
    const x = aside(a);
    return torsoAt(a,y,lift+tuckedIn(y,along(ribEdge,x))+foldRelief(bellyFolds,x,y)+foldRelief(lumbarFolds,180-x,y));
  };
  mesh.skin(at,112,48,a=>along(beltEdge,aside(a)),a=>along(ribEdge,aside(a))+overlap(a),'shell',7,2.5);
  for (const s of [-1,1]) accentLight(mesh,at,s*45,1096,s*8,2,24);
}

function reactor(mesh: Sculpt, at: Surface) {
  const { reactorCentre, reactorHeight, reactorWidth, reactorRim } = shape;
  // Surface parameter is an angle. Convert the frontal outline from fractions of the width.
  const face: Surface = (x, y, lift) => {
    const h = reactorCentre + y * reactorHeight;
    const radius = at(90, h, 0)[0];
    const angle = MathUtils.radToDeg(Math.asin(MathUtils.clamp(x * reactorWidth / radius, -1, 1)));
    const [px, py, z] = at(angle, h, 0);
    return [px, py, z + lift];
  };
  const edge: [number,number][] = [[-0.51,0.2],[-0.31,0.5],[-0.17,0.4],
    [0.17,0.4],[0.31,0.5],[0.51,0.2],[0.19,-0.48],[-0.19,-0.48]];
  mesh.plate(face, edge, reactorRim, 'edge', 0, 0.12, 0);
  mesh.plate(face, edge.map(([x,y])=>[x*0.9,y*0.9]), reactorRim*0.5, 'rim', reactorRim*0.87, 0.12, 0);
  mesh.plate(face, edge.map(([x,y])=>[x*0.78,y*0.78]), reactorRim*0.3, 'core', reactorRim*1.33, 0.12, 0);
}

export function chest(mesh: Sculpt) {
  const at: Surface = (a,y,lift) => {
    const x = aside(a), back = 180-x;
    // One smooth breastplate, standing proud of the ribs and the light sockets below it.
    const low = along(breastEdge,x);
    const plate = shape.breast*smoothstep(y,low-2,low+9)*(1-smoothstep(x,64,80));
    // The front falls away above the breastplate, leaving the throat open.
    const throat = -46*(1-smoothstep(x,18,33))*smoothstep(y,1570,1596);
    const blades = shape.blade*bump(back,y,40,1462,19,72) - 7*bump(back,y,34,1330,13,42);
    const spine = -shape.spine*Math.exp(-((back/7)**2))*smoothstep(y,1270,1340)*(1-smoothstep(y,1545,1600));
    return torsoAt(a,y,lift+plate+throat+blades+spine);
  };
  mesh.skin(at,112,40,a=>along(ribEdge,aside(a)),()=>1656,'shell',9,5);
  reactor(mesh,at);
  for (const s of [-1,1]) {
    accentLight(mesh,at,s*31,1341,s*34,1,26);
    accentLight(mesh,at,s*52,1589,-s*32,4);
    accentLight(mesh,at,180+s*32,1589,-s*28,3);
    accentLight(mesh,at,180+s*58,1356,0,1,16);
  }
  // Lapels rise from either side of the throat to a standing collar at the nape.
  mesh.band(at,180,104,t => {
    const y = 1618 - 14*smoothstep(Math.abs(t),0.45,1);
    return [y-18,y+14];
  },3,'plate',64);
}

/** A dark neck wrapped in long plates that run from the jaw and ears down to the throat. */
export function collar(mesh: Sculpt) {
  const skin = mesh.loft([[1545,84,78],[1580,74,74,2],[1615,67,69,5],
    [1645,63,65,9],[1675,61,67,9],[1705,58,66,6],[1746,55,62,4]],40,'joint');
  mesh.plate(skin,[[-17,1668],[17,1668],[25,1640],[11,1600],[5,1588],[-5,1588],[-11,1600],[-25,1640]],4,'plate',0,0.2);
  for (const s of [-1,1]) {
    strip(mesh,skin,s,[[3,10,1556],[9,17,1586],[17,27,1614],[29,36,1645],[33,42,1678]],5,'plate');
    strip(mesh,skin,s,[[12,15,1556],[19,22,1586],[29,32,1614],[38,42,1645],[44,48,1682]],6,'edge');
    strip(mesh,skin,s,[[17,36,1556],[24,46,1586],[34,60,1614],[44,74,1645],[50,82,1686]],7,'plate');
    strip(mesh,skin,s,[[39,43,1556],[49,53,1586],[63,66,1614],[77,80,1645],[85,88,1690]],6,'edge');
    strip(mesh,skin,s,[[46,88,1556],[56,92,1586],[69,98,1614],[83,106,1645],[91,110,1694]],7,'plate');
  }
  // Rings climb the back of the neck. Each dips to a V at the spine and falls away at the sides.
  for (const y of [1612,1640,1668,1696]) {
    mesh.band(skin,180,76,t => {
      const x = Math.abs(t), sweep = 12*smoothstep(x,0.02,0.3)-34*smoothstep(x,0.5,1);
      return [y+sweep,y+sweep+(y === 1696 ? 44 : 27)];
    },2.4,'plate',30);
  }
}
