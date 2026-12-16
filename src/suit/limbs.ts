import { MathUtils } from 'three/webgpu';
import { Sculpt, type Surface } from './sculpt';
import { suitTuning } from './suitTuning';
import { along, aside, capEdge, hipEdge, seatAt, type Curve } from './torsoShape';
import { accentLight, palmLight, soleLight } from './lights';

const { smoothstep } = MathUtils;
const size = suitTuning.proportions;

export function shoulder(mesh: Sculpt) {
  const cap = Sculpt.through([
    [-175,56,68,0,-1],[-124,61,73,0,0],[-90,66,78,-1,0],
    [-50,73,87,-2,-1],[-8,80,96,-4,-4],[22,79,94,-4,-13],[46,73,86,-4,-24],
    [64,65,80,-3,-33],[78,50,64,-2,-45],[88,32,46,0,-56],[94,0,0,0,-66],
  ],0.95);
  // A teardrop: high by the armpits, sweeping down to a point over the outside of the arm.
  mesh.skin(cap,56,24,a=>along(capEdge,around(a)),()=>94,'shell',8);
}
const around = (angle: number) => MathUtils.euclideanModulo(angle+90,360)-90;

export function upperArm(mesh: Sculpt) {
  const arm = mesh.loft([
    [-365,24,24],[-353,44,42],[-331,50,50],[-302,52,57],
    [-273,56,64,3],[-236,61,70,5],[-202,64,72,5],[-161,64,72,2],
    [-115,61,70],[-68,59,68],[-26,60,69],[8,52,60],[36,36,42],[50,0,0],
  ],32,'shell',0.94);
  // One clean biceps plate. Everything finer is in the finish map.
  mesh.plate(arm,[[-58,-100],[-20,-78],[18,-88],[44,-180],[46,-262],[22,-310],[-18,-312],[-56,-235]],4,'plate',0,0.2,0.25);
  accentLight(mesh,arm,78,-192,-8,1,20);
}

export function forearm(mesh: Sculpt) {
  const arm = mesh.loft([
    [-292,33,34],[-271,37,38],[-247,38,40],[-210,41,46],
    [-163,47,52],[-118,54,60],[-81,58,64],[-50,58,64],
    [-21,53,58],[7,47,52],[31,38,44],[42,19,23],
  ],32,'shell');
  mesh.plate(arm,[[14,-64],[65,11],[111,5],[147,-78],[122,-155],
    [98,-266],[66,-253],[51,-160]],5,'plate',0,0.23);
  mesh.plate(arm,[[126,6],[161,38],[210,29],[239,-40],[204,-109],[164,-94]],5,'shell');
  mesh.plate(arm,[[-64,-51],[-25,-20],[12,-58],[24,-153],[-6,-244],[-45,-128]],6,'plate');
}

const fingerRest = { knuckle: -83, curl: 19 };
/** Edges of the wrist guard, going round from the palm (-90) by the thumb (0) and the back of the
 * hand (90) to the little finger (180). It covers the back and only cuffs the heel of the palm. */
const guardLow: Curve = [[-90,-6],[-40,-10],[-12,-22],[14,-58],[40,-78],[75,-90],[105,-92],[140,-84],[168,-62],[196,-24],[226,-10],[270,-6]];
const guardHigh: Curve = [[-90,4],[-40,6],[0,14],[40,27],[78,40],[92,44],[106,40],[140,28],[184,15],[225,6],[270,4]];
/** Finger by finger: place across the hand, length, girth, and offset towards the back. */
const fingers = [[42,90,1,1],[14,102,1.06,0],[-14,97,1.02,1],[-41,80,0.9,4]] as const;

export function hand(mesh: Sculpt) {
  // A full palm, deepest across the knuckles, that thickens steadily into the wrist.
  const palm = mesh.loft([[-113,8,40],[-110,15,49],[-101,21,55],[-98,22,56],[-84,25,58],[-60,28,59],
    [-36,30,56],[-12,32,49],[10,33,42],[32,32,37]],28,row => row<3 ? 'gold' : 'red',0.82);
  // The knuckles run down to a point between each pair of fingers.
  const knuckles = Sculpt.through([[-126,15,55,0,3],[-112,22,57,0,1],[-96,26,59],[-60,30,60]],0.82);
  const web = (angle: number) => {
    const across = 58*Math.cos(MathUtils.degToRad(angle));
    const nearest = Math.min(...fingers.map(([z]) => Math.abs(across-z)))/14;
    return -102-12*Math.min(1,nearest)**2;
  };
  mesh.grid(40,3,(u,v) => {
    const angle = MathUtils.lerp(18,162,u), low = web(angle);
    return knuckles(angle,MathUtils.lerp(low,-66,v),v ? 1.5 : -3);
  },'gold');
  // One smooth guard from the forearm over the back of the hand.
  const guard = Sculpt.through([[-96,28,61,0,1],[-78,33,63,0,1],[-55,37,63,0,1],[-30,39,59,0,1],
    [-8,41,53],[14,43,48],[46,46,48,0,2]],0.88);
  const low = (angle: number) => along(guardLow,around(angle)), high = (angle: number) => along(guardHigh,around(angle));
  mesh.skin(guard,36,8,low,high,'red',6);
  mesh.grid(36,1,(u,v) => guard(u*360,high(u*360)-v*3,-9*v),'gap',true);
  palmLight(mesh,palm);
  // Cuts fan out from the light across the palm.
  for (const [a,y,b,x] of [[-108,-76,-138,-97],[-90,-80,-92,-97],[-70,-74,-40,-84],[-112,-48,-140,-16],[-86,-40,-84,-10]] as const) {
    mesh.grid(1,5,(u,v) => palm(MathUtils.lerp(a,b,v)+(u-0.5)*2.2,MathUtils.lerp(y,x,v),1.2),'gap',false,x < y);
  }
  const { fingerLength, fingerWidth, fingerSpread, jointInset } = suitTuning.armour;
  for (const [z,length,girth,x] of fingers) {
    const first = mesh.vertexCount;
    // Broad plates with a slight swell at each joint, and a narrow cut where they meet.
    const ring = (t: number, radius: number): [number,number,number,number,number] => {
      const r = radius*fingerWidth*girth;
      return [fingerRest.knuckle-t*length*fingerLength,r*0.96,r,z*(1+(fingerSpread-1)*t),x-fingerRest.curl*t*t];
    };
    mesh.loft([ring(1,4),ring(0.985,7.5),ring(0.95,10),ring(0.88,11.4),ring(0.78,12.2),ring(0.77,12.2*jointInset),
      ring(0.745,12.8*jointInset),ring(0.735,12.9),ring(0.46,13.4),ring(0.45,13.4*jointInset),
      ring(0.42,13.8*jointInset),ring(0.41,13.9),ring(0.1,14.2),ring(0,13)],12,row =>
        [5,6,9,10].includes(row) ? 'gap' : row>=11 ? 'gold' : 'red',0.88);
    mesh.finger(first,fingerRest.knuckle,length*fingerLength,z,fingerRest.curl,x);
  }
  // The thumb grows out of a deep pad at its base.
  const thumb = mesh.vertexCount;
  mesh.loft([[-131,4,5,99,-47],[-129,9,10,98,-46],[-123,12.5,13.5,96,-44],[-111,14.5,15.5,91,-40],
    [-97,15,16,84,-35],[-96,13.5,14.5,83.5,-34.5],[-93,14,15,82,-34],[-92,16,17,81.5,-33.5],
    [-77,16.5,18,74,-30],[-62,18,21,65,-26],[-61,16.5,19,64.5,-25.5],[-58,17,20,63,-25],[-57,20,24,62,-24],
    [-40,23,30,49,-19],[-20,23,31,36,-13],[2,18,24,24,-7],[16,8,10,18,-3]],14,
    row => [5,6,10,11].includes(row) ? 'gap' : 'red',0.9);
  mesh.foldThumb(thumb);
}

export function stanceOffset(y: number) {
  const { ankle, hips } = suitTuning.pivots;
  return (size.ankleSpacing-size.hipSpacing)/2 * (1-smoothstep(y,ankle,hips));
}

/** Lower edge of the thigh, going round the outside: it tucks behind the kneecap in front and
 * opens in a tall arch over the hollow of the knee. */
const kneeHem: Curve = [[-90,514],[-60,530],[-38,562],[0,576],[38,562],[66,530],[96,514],[117,543],[131,606],
  [145,654],[160,667],[177,646],[196,606],[222,556],[245,526],[270,514]];
/** Carry the leg out to the surface of the hips where the two meet, so the buttock and the hip
 * plate run into the thigh with only a cut between them. Higher up the leg slips inside. */
function meetHips(leg: Surface): Surface {
  const across = size.hipSpacing/2;
  return (angle,y,lift) => {
    const p = leg(angle,y,lift), round = around(angle);
    const side = smoothstep(round,62,96)*(1-smoothstep(round,192,232));
    const rise = side*smoothstep(y,770,900);
    if (!rise) return p;
    const rad = MathUtils.degToRad(angle), dx = Math.sin(rad), dz = Math.cos(rad);
    // Walk out from the middle of the leg until the ray leaves the hips.
    let near = 0, far = 260, facing = 0;
    for (let i=0;i<12;i++) {
      const r = (near+far)/2, x = across+dx*r, z = dz*r;
      facing = MathUtils.radToDeg(Math.atan2(x,z));
      let low = 0, high = 180;
      // The hips are not round: find the longitude whose surface point lies in this direction.
      for (let j=0;j<10;j++) {
        const mid = (low+high)/2, q = seatAt(mid,y,0);
        if (MathUtils.radToDeg(Math.atan2(q[0],q[2])) < facing) low = mid; else high = mid;
      }
      const q = seatAt(low,y,0);
      facing = low;
      if (Math.hypot(x,z) < Math.hypot(q[0],q[2])) near = r; else far = r;
    }
    const { seam, slip, hollow } = suitTuning.armour.hipJoin;
    const above = y-along(hipEdge,aside(facing));
    // Between the legs the seat hangs clear of them, over a dark hollow.
    const inset = seam+slip*smoothstep(above,2,34)+hollow*(1-smoothstep(180-aside(facing),14,40))*smoothstep(above,-70,-8);
    const blend = rise*(1-smoothstep(above,30,70));
    // Above the cut no part of the leg may stand outside the hips.
    const limit = near-inset+lift, fit = above > 0 ? Math.min(1,limit/Math.hypot(p[0],p[2])) : 1;
    return [MathUtils.lerp(p[0]*fit,dx*limit,blend),y,MathUtils.lerp(p[2]*fit,dz*limit,blend),angle];
  };
}

export function thigh(mesh: Sculpt) {
  const leg = meetHips( Sculpt.through([
    [507,65,72,6],[552,66,74,6],[575,68,78,6],[615,74,88,6],
    [663,81,95,6],[713,89,104,6],[771,95,109,6],[833,98,113,4],
    [889,98,114,-4],[941,94,109,-6],[983,88,98,-6],[1018,83,89,-6],[1045,71,75,-6],[1066,52,55,-6],[1084,0,0,-6],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),0.91));
  mesh.skin(leg,52,44,a=>along(kneeHem,around(a)),()=>1084,'shell',5);
  // Lining inside the arch behind the knee.
  mesh.loft([[585,0,0],[590,30,36],[612,56,66],[636,69,81],[665,74,87],[690,60,70],[700,0,0]].map(([y,w,d])=>
    [y!,w!,d!,5,stanceOffset(y!)]),28,'red');
  // All panels are cut into this surface by the finish map.
  accentLight(mesh,leg,41,906,0,1,26);
}

export function shin(mesh: Sculpt) {
  const leg = mesh.loft([
    [79,41,44,0],[116,45,49,0],[150,45,51,0],[194,46,55,-3],
    [240,51,64,-8],[290,60,75,-12],[347,70,85,-15],[391,72,86,-14],
    [430,70,80,-10],[466,64,71,-4],[500,59,66,1],[542,55,62,3],
    [575,55,62,0],[594,51,58,-5],[608,44,50,-11],[618,33,37,-16],[625,18,20,-19],[628,0,0,-20],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),36,'shell');
  // A long smooth kneecap that runs up over the joint.
  mesh.plate(leg,[[-34,606],[8,612],[42,594],[40,546],[14,464],[-8,474],[-28,540]],6,'plate',0,0.2,0.3);
}

export function boot(mesh: Sculpt) {
  const { soleHeight: sole, toeHeight: toe, toeSquareness } = suitTuning.armour;
  const outsole = mesh.loft([[0,40,110,60],[3,44,115,60],[sole+2,47,119,60]],32,'joint',toeSquareness,undefined,true);
  soleLight(mesh,outsole);
  // A round ball of a heel and a deep, blunt toe, with no separate sole or cuff.
  mesh.loft([
    [sole-1,45,117,60],[sole+3,52,126,58],[17,60,136,55],[30,64,140,54],
    [44,64,139,53],[toe,62,134,49],[70,60,125,41],[81,58,111,28],[92,56,97,15],
    [104,53,84,5],[118,48,69,0],[134,43,55,0],[150,40,47,0],[164,37,42,0],
  ],44,'shell',toeSquareness);
}
