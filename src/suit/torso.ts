import { MathUtils } from 'three/webgpu';
import { Sculpt, type Surface } from './sculpt';
import { suitTuning as settings } from './suitTuning';
import { accentLight } from './lights';

const shape = settings.armour;

export function pelvis(mesh: Sculpt) {
  const skin = mesh.loft([
    [903, 32, 38], [913, 80, 74], [932, 128, 92], [966, 158, 110],
    [1005, 171, 115], [1040, 169, 110], [1082, 159, 102], [1122, 137, 91],
  ], 48, 'shell', 0.86, (a, y, z) =>
    z < 0 ? 17 * Math.sin(MathUtils.degToRad(a * 2)) ** 2 * MathUtils.smoothstep(1100-y, 0, 100) : 0);
  mesh.plate(skin, [[-45,1075],[45,1075],[30,993],[10,931],[-10,931],[-30,993]], 5, 'shell');
  for (const s of [-1, 1]) {
    mesh.plate(skin, [[s*28,1074],[s*57,1111],[s*107,1095],[s*136,1054],
      [s*115,981],[s*81,1021],[s*51,1032]], 6);
  }
}

export function abdomen(mesh: Sculpt) {
  const skin = mesh.loft([
    [1025,137,86],[1060,155,103],[1095,154,107],[1140,145,104],
    [1180,143,102],[1215,150,106],[1255,163,111],[1295,176,117],
    [1330,180,123],[1360,158,108],
  ], 56, 'shell', 0.87);
  // Interlocking chevrons sweep up around the obliques, with a short flat at the sternum.
  for (const [y, h, sweep] of [[1064,64,111],[1123,67,112],[1186,52,104],[1232,113,86]] as const) {
    mesh.band(skin, 0, 95, t => {
      const side = MathUtils.smoothstep(Math.abs(t), 0.12, 0.91);
      const dip = 13 * MathUtils.smoothstep(Math.abs(t), 0.18, 0.33);
      return [y + side * sweep + dip, y + h + side * (sweep - h * 0.45) + dip];
    }, 9 * shape.rib, 'shell', 48);
  }
  for (const y of [1050,1093,1136,1179,1222]) {
    mesh.band(skin, 180, 78, t => {
      const edge = MathUtils.smoothstep(Math.abs(t), 0.02, 0.7);
      const sweep = Math.min(123,1320-y);
      return [y + sweep * edge, y + 53 + (sweep-9) * edge];
    }, 7 * shape.rib, 'plate', 40);
  }
  for (const s of [-1,1]) {
    mesh.plate(skin, [[180+s*14,1072],[180+s*40,1157],[180+s*67,1162],
      [180+s*91,1103],[180+s*81,1066],[180+s*50,1050]], 7, 'gold');
    accentLight(mesh,skin,180+s*48,1108,-s*47,9);
    mesh.plate(skin, [[s*28,1090],[s*23,1123],[s*49,1187],[s*80,1215],
      [s*66,1131],[s*49,1080]], 6, 'gold', 8);
    accentLight(mesh,skin,s*39,1121,-s*23,16);
  }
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
  const edge: [number,number][] = [[-0.51,0.28],[-0.34,0.51],[-0.18,0.44],
    [0.18,0.44],[0.34,0.51],[0.51,0.28],[0.16,-0.47],[-0.16,-0.47]];
  mesh.plate(face, edge, reactorRim, 'edge', 0, 0.25, 0);
  mesh.plate(face, edge.map(([x,y])=>[x*0.88,y*0.88]), reactorRim*0.6, 'rim', reactorRim*0.87, 0.24, 0);
  mesh.plate(face, edge.map(([x,y])=>[x*0.73,y*0.73]), reactorRim*0.3, 'core', reactorRim*1.43, 0.23, 0);
}

export function chest(mesh: Sculpt) {
  const skin = mesh.loft([
    [1265,143,98],[1300,176,113],[1335,194,124],[1375,206,135],
    [1410,212,143],[1450,219,150],[1480,222,149],[1520,220,140],
    [1550,214,125],[1575,195,110],[1590,170,99],[1610,134,89],
    [1631,91,77],[1640,66,62],
  ], 64, 'shell', 0.8, (a, y, z) => {
    const pec = Math.sin(MathUtils.degToRad(2 * a)) ** 2;
    return z > 0 ? (6 + 14 * pec) * Math.exp(-(((y-1450)/100)**2)) * shape.pectoral : 0;
  });
  const lower = (t: number) => 1340 + 61 * MathUtils.smoothstep(Math.abs(t), 0.17, 0.38)
    + 17 * Math.abs(t);
  // Keep the reactor on the continuous breastplate, including the curvature of both pecs.
  const breast: Surface = (a,y,lift) => skin(a,y,lift + 12 * shape.pectoral * settings.armour.relief);
  mesh.grid(56, 12, (u,v) => {
    const t = 2*u-1;
    const y = MathUtils.lerp(lower(t), 1579 + 7 * t*t, v);
    const rim = Math.min(MathUtils.smoothstep(v,0,0.12), MathUtils.smoothstep(1-v,0,0.12),
      MathUtils.smoothstep(1-Math.abs(t),0,0.1));
    return breast(t * (76 - 21*v*v), y, (rim-1) * 14 * shape.pectoral * settings.armour.relief);
  }, 'plate');
  reactor(mesh, breast);
  for (const s of [-1,1]) {
    mesh.plate(skin, [[s*19,1574],[s*32,1628],[s*70,1594],[s*56,1566]], 7, 'gold',0,0.31);
    accentLight(mesh,skin,s*40,1596,-s*32,9);
    mesh.plate(skin, [[s*14,1343],[s*26,1395],[s*64,1410],[s*42,1346],[s*26,1320]], 10, 'edge');
    mesh.plate(skin, [[s*18,1345],[s*27,1387],[s*53,1401],[s*36,1344],[s*25,1330]], 6, 'gold', 10);
    accentLight(mesh,skin,s*30,1360,s*42,18);
    for (const y of [1268,1301,1334]) {
      mesh.band(skin, s*73, 46, t => {
        const side = MathUtils.smoothstep(t*s,-1,0.65);
        return [y+53*side,y+49+48*side];
      }, 8 * shape.rib, 'shell', 20);
    }
  }
  back(mesh,skin);
}

function back(mesh: Sculpt, skin: Surface) {
  const rear: Surface = (a,y,h) => skin(180+a,y,h);
  // Build the centre as a ridge. Its cross-section also carries the small upper chevrons.
  const width = (y: number) => 3 + 16*MathUtils.smoothstep(y,1250,1385)
    + 20*MathUtils.smoothstep(y,1400,1580);
  const wedge: Surface = (x,y,h) => {
    const t = Math.abs(x/width(y));
    const edge = MathUtils.smoothstep(1-t,0,0.18) * MathUtils.smoothstep(y,1250,1290)
      * MathUtils.smoothstep(1616-y,0,28);
    return rear(x,y,h + (10 + 11*(1-t)) * edge * shape.spine * settings.armour.relief);
  };
  mesh.grid(32,28,(u,v)=>{
    const t = 2*u-1, y = MathUtils.lerp(1250,1616,v);
    return wedge(t*width(y),y,-0.6);
  },'shell');
  for (const y of [1413,1472,1531]) {
    mesh.band(wedge,0,27,t => {
      const sweep = MathUtils.smoothstep(Math.abs(t),0.04,0.98);
      return [y + 75*sweep,Math.min(1612,y + 67 + 57*sweep)];
    }, 5 * shape.spine,'plate',32);
  }
  for (const s of [-1,1]) {
    const blade: [number,number][] = [[s*20,1410],[s*22,1498],[s*30,1550],
      [s*44,1567],[s*68,1524],[s*74,1474],[s*58,1444],[s*31,1385]];
    mesh.plate(rear,blade,10*shape.blade,'joint',0,0.28);
    mesh.plate(rear,blade.map(([x,y])=>[s*45+(x-s*45)*0.92,1475+(y-1475)*0.92]),
      13*shape.blade,'plate',9*shape.blade,0.32,0.4);
    mesh.plate(rear,[[s*12,1285],[s*24,1395],[s*48,1430],[s*36,1355]],7,'edge');
    mesh.plate(rear,[[s*14,1305],[s*25,1390],[s*41,1413],[s*32,1354]],5,'shell',6);
    mesh.plate(rear,[[s*21,1575],[s*34,1612],[s*69,1576],[s*59,1540],[s*42,1564]],5,'plate');
    accentLight(mesh,rear,s*44,1582,-s*48,7);
    accentLight(mesh,rear,s*58,1411,s*9,3);
  }
  mesh.band(rear,0,85,t => {
    const bend = MathUtils.smoothstep(Math.abs(t),0,0.73);
    return [1252+94*bend,1290+93*bend];
  },13,'plate',48);
}

export function collar(mesh: Sculpt) {
  const skin = mesh.loft([[1569,98,95],[1602,86,88],[1640,70,70,4],
    [1665,64,64,8],[1701,62,63,13],[1722,60,56,18]],40,'joint');
  for (const y of [1572,1601,1630,1659]) {
    mesh.band(skin,0,180,t => {
      const sweep = 32*MathUtils.smoothstep(Math.abs(t),0.02,0.28)
        + 10*Math.sin(t*Math.PI)**2 - 23*MathUtils.smoothstep(Math.abs(t),0.78,1);
      return [y+sweep,y+35+sweep];
    },4,'plate',48);
  }
}
