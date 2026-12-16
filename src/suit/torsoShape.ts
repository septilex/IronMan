import { MathUtils } from 'three/webgpu';
import type { Surface } from './sculpt';
import { suitTuning } from './suitTuning';

const { smoothstep, lerp, clamp } = MathUtils;
export type Curve = readonly (readonly [number, number])[];

/** Height, half width, and depth in front of and behind the spine, all in mm. Chest, belly and
 * hips are cut from this one body, so no part can swell or pinch against its neighbours. */
const body = [
  [890,197,70,109],[930,197,98,115],[960,194,113,119],[1000,189,118,118],[1040,180,119,113],
  [1080,168,120,105],[1120,162,121,98],[1160,158,122,95],[1200,161,125,99],[1240,169,130,107],
  [1280,181,138,117],[1320,193,147,127],[1360,201,154,135],[1400,207,159,141],[1440,210,160,145],
  [1480,210,156,146],[1520,205,145,143],[1550,200,128,137],[1575,192,106,128],[1600,172,84,116],
  [1620,130,72,102],[1640,86,64,84],[1656,68,62,72],
] as const;

/** Smooth curve through the rows above. Straight runs between them would show as creases. */
function measure(y: number, k: 1 | 2 | 3) {
  let i = 0;
  while (i < body.length-2 && body[i+1]![0] < y) i++;
  const [a,b] = [body[i]!,body[i+1]!];
  const before = body[i-1] ?? a, after = body[i+2] ?? b;
  const span = b[0]-a[0], t = clamp((y-a[0])/span,0,1);
  const slope = (p: typeof a, q: typeof a) => q[0] === p[0] ? 0 : (q[k]-p[k])/(q[0]-p[0])*span;
  const m = slope(before,b), n = slope(a,after);
  return (2*t**3-3*t*t+1)*a[k]+(t**3-2*t*t+t)*m+(3*t*t-2*t**3)*b[k]+(t**3-t*t)*n;
}

/** Read a traced line at an angle. The line has to run one way round the body. */
export function along(curve: Curve, x: number) {
  let i = 0;
  while (i < curve.length-2 && curve[i+1]![0] < x) i++;
  const a = curve[i]!, b = curve[i+1]!;
  return lerp(a[1],b[1],clamp((x-a[0])/(b[0]-a[0]),0,1));
}

/** Degrees from straight ahead, 0 to 180 on either side. */
export const aside = (angle: number) => Math.abs(MathUtils.euclideanModulo(angle+180,360)-180);

export const torsoAt: Surface = (angle,y,lift) => {
  const rad = MathUtils.degToRad(angle), x = Math.sin(rad), z = Math.cos(rad);
  const depth = z > 0 ? measure(y,2) : measure(y,3);
  return [x*(measure(y,1)+lift),y,Math.sign(z)*Math.abs(z)**0.8*depth+z*lift,angle];
};

/** The hips with one broad, almost flat plate across both buttocks. Pelvis and thighs share it. */
export const seatAt: Surface = (angle,y,lift) => {
  const back = 180-aside(angle);
  return torsoAt(angle,y,lift+suitTuning.armour.glutes*Math.exp(-((back/52)**4)-(((y-985)/64)**2)));
};

/** Lower edge of the hips. It climbs from the groin to the hip bone. Behind that the hip plate
 * reaches down over the outside of the thigh, then steps up to the corner of the buttock. */
export const hipEdge: Curve = [[0,888],[10,892],[20,914],[30,946],[42,983],[56,1012],[70,1034],[82,1038],[91,985],
  [97,928],[103,904],[132,958],[140,944],[150,923],[162,913],[180,908]];

/** Lower edge of the rib cage, and of the belly over the hips, by degrees from straight ahead. */
export const ribEdge: Curve = [[0,1337],[14,1335],[24,1309],[42,1302],[72,1287],[90,1280],[104,1262],
  [114,1276],[127,1294],[139,1276],[152,1250],[163,1220],[172,1206],[180,1203]];
export const beltEdge: Curve = [[0,1067],[10,1069],[18,1084],[32,1094],[44,1128],[60,1120],[82,1117],
  [104,1134],[125,1156],[138,1150],[149,1110],[163,1086],[168,1057],[180,1052]];
/** Upper edge of the light sockets under the breastplate. */
export const breastEdge: Curve = [[0,1339],[13,1341],[26,1386],[40,1388],[68,1402],[90,1415]];

/** Folds across the belly, then the lower back (degrees from the spine). Top to bottom. */
export const bellyFolds: readonly Curve[] = [
  [[0,1254],[10,1254],[17,1262],[28,1294],[36,1306],[46,1304],[60,1292]],
  [[0,1208],[9,1209],[17,1217],[30,1250],[41,1281],[56,1290]],
  [[0,1142],[8,1143],[16,1172],[18,1197],[30,1219],[36,1246],[44,1259],[58,1278]],
  [[0,1079],[10,1081],[16,1111],[22,1143],[33,1178],[44,1200],[51,1236],[64,1254]],
];
export const lumbarFolds: readonly Curve[] = [
  [[0,1181],[10,1185],[24,1216],[35,1246],[50,1263],[62,1257],[72,1234]],
  [[0,1163],[6,1167],[27,1202],[43,1241],[52,1245],[60,1216]],
  [[0,1128],[5,1131],[19,1146],[38,1192],[48,1207]],
  [[0,1101],[4,1104],[16,1118],[34,1160],[52,1194]],
  [[0,1077],[5,1080],[16,1100],[32,1134],[46,1166]],
];

const mmPerDegree = 2.5;
/** Each fold ends in a soft lip, so the outline of the belly and back steps in and out. */
export function foldRelief(folds: readonly Curve[], x: number, y: number) {
  let lift = 0;
  for (const fold of folds) {
    const last = fold.at(-1)![0];
    const climb = (along(fold,x+1)-along(fold,x-1))/2/mmPerDegree;
    const d = (y-along(fold,x))/Math.hypot(1,climb);
    const fade = 1-smoothstep(x,last-20,last);
    // Steep runs across the flank are left to the finish map: they would show the mesh as teeth.
    lift += fade/(1+climb*climb*4)*(d < 0 ? 5*Math.exp(-(((d+7)/9)**2)) : -2.5*Math.exp(-(((d-4)/6)**2)));
  }
  return lift;
}

/** Lower edge of the shoulder: degrees from straight ahead, going round the outside of the arm. */
export const capEdge: Curve = [[-90,12],[-50,-22],[-20,-50],[0,-66],[30,-90],[55,-122],[80,-150],[100,-154],
  [120,-146],[142,-126],[161,-104],[180,-82],[200,-58],[220,-34],[245,-6],[270,12]];
