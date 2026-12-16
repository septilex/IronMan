import { MathUtils } from 'three/webgpu';
import { Sculpt } from './sculpt';
import { suitTuning } from './suitTuning';
import { along, type Curve } from './torsoShape';
import { accentLight, palmLight, soleLight } from './lights';

const { smoothstep } = MathUtils;
const size = suitTuning.proportions;

export function shoulder(mesh: Sculpt) {
  const cap = Sculpt.through([
    [-150,58,66,0,14],[-124,62,71,0,14],[-90,67,77,0,12],
    [-50,76,88,0,8],[-8,84,99],[22,83,97,0,-9],[46,75,88,0,-21],
    [64,63,77,0,-33],[78,48,64,0,-45],[88,30,46,0,-56],[94,0,0,0,-66],
  ]);
  // The cap dips to a point over the outside of the arm and lifts clear of the armpit.
  mesh.skin(cap,44,20,a=>along(capEdge,around(a)),()=>94,'shell',9);
}
/** Lower edge of the shoulder: degrees from straight ahead, going round the outside of the arm. */
const capEdge: Curve = [[-90,-30],[-40,-72],[0,-80],[30,-98],[72,-136],[100,-136],[140,-102],[165,-74],[205,-60],[270,-30]];
const around = (angle: number) => MathUtils.euclideanModulo(angle+90,360)-90;

export function upperArm(mesh: Sculpt) {
  const arm = mesh.loft([
    [-365,24,24],[-353,44,42],[-331,50,50],[-302,52,57],
    [-273,56,64,3],[-236,61,70,5],[-202,64,72,5],[-161,66,73,2],
    [-115,65,73],[-68,61,70],[-26,48,56],[2,29,38],
  ],32,'shell',0.94);
  // One clean biceps plate and one over the triceps. Everything finer is in the finish map.
  mesh.plate(arm,[[-58,-100],[-20,-78],[18,-88],[44,-180],[46,-262],[22,-310],[-18,-312],[-56,-235]],4,'plate',0,0.2,0.25);
  mesh.plate(arm,[[122,-236],[165,-216],[212,-236],[218,-296],[170,-334],[128,-312]],3.5,'plate',0,0.2,0.2);
  accentLight(mesh,arm,78,-172,-8,1,24);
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
  mesh.band(arm,90,180,t=>[-278+7*t*t,-234-20*t*t],5,'shell');
}

const fingerRest = { knuckle: -83, curl: 19 };
export function hand(mesh: Sculpt) {
  // The broad plane of the glove faces out. Curl the fingertips in towards the palm.
  const glove = mesh.loft([[-98,14,41],[-91,21,52],[-71,26,56],[-42,29,52],
    [-15,34,43],[12,35,37],[35,32,34]],24,'shell',0.8);
  mesh.plate(glove,[[17,-52],[35,17],[86,46],[145,19],[159,-72],
    [118,-101],[72,-93]],7,'red');
  mesh.plate(glove,[[36,-70],[72,-44],[101,-52],[138,-74],[117,-96],[68,-91]],3,'gold',8);
  palmLight(mesh,glove);
  const { fingerLength, fingerWidth, fingerSpread, jointInset } = suitTuning.armour;
  for (const [z,length,x] of [[39,90,1],[13,99,0],[-13,94,1],[-39,78,4]] as const) {
    const first = mesh.vertexCount;
    // Recessed hinge rings and a slight fan give each phalanx a readable silhouette.
    const ring = (t: number, radius: number): [number,number,number,number,number] => {
      const r = radius * fingerWidth;
      return [fingerRest.knuckle-t*length*fingerLength,r,r,z*(1+(fingerSpread-1)*t),x-fingerRest.curl*t*t];
    };
    mesh.loft([ring(1,5),ring(0.97,9),ring(0.79,10),ring(0.77,10*jointInset),
      ring(0.74,10*jointInset),ring(0.72,10),ring(0.47,11),ring(0.45,11*jointInset),
      ring(0.42,11*jointInset),ring(0.4,11),ring(0.16,12),ring(0.11,11*jointInset),
      ring(0.08,12),ring(0,12)],10,row =>
        [3,4,7,8,11].includes(row) ? 'gap' : row>=9 ? 'gold' : 'red');
    mesh.finger(first,fingerRest.knuckle,length*fingerLength,z,fingerRest.curl,x);
  }
  const thumb = mesh.vertexCount;
  mesh.loft([[-126,7,8,94,-48],[-119,13,13,93,-45],[-99,14,15,86,-35],
    [-96,12,13,84,-33],[-91,15,16,82,-31],[-66,19,22,64,-25],
    [-47,20,24,44,-17],[-24,13,15,31,-10]],14,'plate');
  mesh.foldThumb(thumb);
}

export function stanceOffset(y: number) {
  const { ankle, hips } = suitTuning.pivots;
  return (size.ankleSpacing-size.hipSpacing)/2 * (1-smoothstep(y,ankle,hips));
}

export function thigh(mesh: Sculpt) {
  const leg = mesh.loft([
    [498,0,0,6],[501,18,20,6],[508,34,38,6],[532,57,65,6],[552,63,72,6],[575,67,77,6],[615,74,88,6],
    [663,81,95,6],[713,89,104,6],[771,95,109,6],[833,98,113,4],
    [889,98,114,-4],[941,94,109,-6],[983,88,98,-6],[1018,83,89,-6],[1045,71,75,-6],[1066,52,55,-6],[1084,0,0,-6],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),36,'shell',0.91);
  // All panels are cut into this surface by the finish map.
  accentLight(mesh,leg,41,906,0,1,26);
}

export function shin(mesh: Sculpt) {
  const leg = mesh.loft([
    [79,41,44,0],[116,45,49,0],[150,45,51,0],[194,46,55,-3],
    [240,51,64,-8],[290,60,75,-12],[347,70,85,-15],[391,72,86,-14],
    [430,70,80,-10],[466,64,71,-4],[506,63,70,4],[542,61,70,7],
    [570,59,67,8],[590,54,61,9],[606,43,50,10],[616,29,35,10],[622,14,17,10],[624,0,0,10],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),36,'shell');
  // A long smooth kneecap that runs up over the joint.
  mesh.plate(leg,[[-34,606],[8,612],[42,594],[40,546],[14,464],[-8,474],[-28,540]],6,'plate',0,0.2,0.3);
  mesh.band(leg,0,180,t=>[126+23*t*t,151+27*t*t],3,'shell');
}

export function boot(mesh: Sculpt) {
  const { soleHeight: sole, toeHeight: toe, toeSquareness } = suitTuning.armour;
  const outsole = mesh.loft([[0,54,132,60],[2,57,135,60],[sole,57,135,60]],32,'joint',toeSquareness,undefined,true);
  soleLight(mesh,outsole);
  const foot = mesh.loft([
    [sole,56,133,60],[sole+3,59,136,60],[toe-6,59,135,60],
    [toe,56,129,57],[toe+6,55,111,42],[68,52,84,22],
    [89,49,66,10],[111,46,55,3],[137,45,50,0],[154,42,45,0],
  ],32,'shell',toeSquareness);
  mesh.band(foot,0,88,t=>[sole+3,toe+11-14*t*t],2,'plate',28);
  mesh.band(foot,180,109,t=>[sole+3,109-58*t*t],4,'shell');
}
