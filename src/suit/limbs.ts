import { MathUtils } from 'three/webgpu';
import { Sculpt } from './sculpt';
import { suitTuning } from './suitTuning';
import { accentLight, palmLight, soleLight } from './lights';

const { smoothstep } = MathUtils;
const size = suitTuning.proportions;

export function shoulder(mesh: Sculpt) {
  const cap = mesh.loft([
    [-127,34,47,0,24],[-107,61,69,0,20],[-77,77,88,0,16],
    [-45,86,99,0,8],[-5,88,105],[24,83,98,0,-7],[46,76,88,0,-14],
    [62,66,77,0,-19],[74,51,65,0,-23],[82,34,46,0,-26],[87,0,0,0,-34],
  ],40,'shell');
  // The pauldron dips down over the outside of the arm, leaving the armpit open.
  for (const y of [-113,-96]) {
    mesh.band(cap,90,134,t=>{
      const sweep = 58*smoothstep(Math.abs(t),0.04,0.73);
      return [y+sweep,y+22+sweep];
    },6,y===-113?'edge':'shell',40);
  }
  mesh.band(cap,90,139,t=>[-80+53*smoothstep(Math.abs(t),0.03,0.68),75-39*t*t],6,'plate',48);
}

export function upperArm(mesh: Sculpt) {
  const arm = mesh.loft([
    [-365,24,24],[-353,45,42],[-331,52,52],[-302,53,59],
    [-273,56,68,4],[-236,65,78,6],[-202,68,81,5],[-161,69,79],
    [-115,65,77],[-68,61,69],[-26,51,60],[2,29,38],
  ],32,'shell',0.94);
  mesh.plate(arm,[[-66,-164],[-11,-101],[35,-123],[45,-192],[18,-266],
    [-13,-302],[-43,-267]],9,'plate',0,0.32,0.5);
  mesh.plate(arm,[[112,-133],[173,-119],[211,-169],[192,-269],[150,-307],[110,-238]],8,'shell',0,0.29);
  mesh.band(arm,90,93,t=>[-232+55*t*t,-207+60*t*t],5,'shell',24);
  mesh.band(arm,90,109,t=>[-210+60*t*t,-96+37*t*t],7,'shell',24);
  mesh.band(arm,180,99,t=>[-353+39*t*t,-275+29*t*t],7,'shell',24);
  mesh.plate(arm,[[46,-237],[74,-205],[103,-223],[115,-253],[83,-300],[65,-276]],5,'plate',5);
  accentLight(mesh,arm,64,-187,-18,9);
}

export function forearm(mesh: Sculpt) {
  const arm = mesh.loft([
    [-292,33,34],[-271,37,38],[-247,38,40],[-210,41,46],
    [-163,47,52],[-118,55,61],[-81,60,67],[-50,61,67],
    [-21,56,61],[7,50,55],[31,38,44],[42,19,23],
  ],32,'shell');
  mesh.plate(arm,[[14,-64],[65,11],[111,5],[147,-78],[122,-155],
    [98,-266],[66,-253],[51,-160]],8,'plate',0,0.23);
  mesh.plate(arm,[[126,6],[161,38],[210,29],[239,-40],[204,-109],[164,-94]],8,'shell');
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
    mesh.finger(first,fingerRest.knuckle,length*fingerLength,z,fingerRest.curl);
  }
  mesh.loft([[-126,7,8,94,-48],[-119,13,13,93,-45],[-99,14,15,86,-35],
    [-96,12,13,84,-33],[-91,15,16,82,-31],[-66,19,22,64,-25],
    [-47,20,24,44,-17],[-24,13,15,31,-10]],14,'plate');
}

export function stanceOffset(y: number) {
  const { ankle, hips } = suitTuning.pivots;
  return (size.ankleSpacing-size.hipSpacing)/2 * (1-smoothstep(y,ankle,hips));
}

export function thigh(mesh: Sculpt) {
  const leg = mesh.loft([
    [507,43,46,6],[532,64,72,6],[568,69,78,6],[615,74,88,6],
    [663,81,95,6],[713,89,104,6],[771,95,109,6],[833,96,113,4],
    [889,94,109,0],[941,89,101,-3],[983,78,88,-7],[1018,59,68,-8],[1043,27,32,-7],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),36,'shell',0.91);
  // The front panel is cut directly into this surface by the finish map.
  accentLight(mesh,leg,-10,849,-3,1);
  mesh.plate(leg,[[21,910],[51,973],[100,885],[95,724],[59,610],[38,701]],6,'shell');
  mesh.plate(leg,[[108,879],[170,925],[214,889],[199,720],[155,599],[124,699]],5,'shell');
  mesh.band(leg,180,85,t=>[529-13*t*t,621-53*t*t],5,'shell');
}

export function shin(mesh: Sculpt) {
  const leg = mesh.loft([
    [79,41,44,0],[116,45,49,0],[150,45,51,0],[194,46,55,-3],
    [240,51,64,-8],[290,60,75,-12],[347,70,85,-15],[391,72,86,-14],
    [430,70,80,-10],[466,64,71,-4],[506,65,72,4],[542,69,77,8],
    [570,66,71,9],[596,55,56,11],[615,32,39,12],
  ].map(([y,w,d,z])=>[y!,w!,d!,z,stanceOffset(y!)]),36,'shell');
  mesh.plate(leg,[[-63,419],[-14,374],[14,374],[63,419],[49,240],
    [24,155],[-24,155],[-49,240]],6,'plate',0,0.22,0.5);
  mesh.plate(leg,[[112,426],[158,488],[205,477],[238,405],[208,244],
    [179,213],[137,253]],7,'plate',0,0.26);
  mesh.plate(leg,[[141,292],[177,334],[217,303],[201,161],[157,152]],6,'shell',3);
  for (const y of [402,425,448]) {
    mesh.band(leg,0,113,t=>[y+85*smoothstep(Math.abs(t),0.03,0.89),
      y+29+83*smoothstep(Math.abs(t),0.03,0.89)],7,'plate');
  }
  mesh.plate(leg,[[-57,559],[-36,614],[36,614],[57,559],[32,483],
    [13,454],[-13,454],[-32,483]],13*suitTuning.armour.knee,'plate',0,0.24,0.48);
  mesh.band(leg,0,180,t=>[126+23*t*t,151+27*t*t],5,'shell');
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
