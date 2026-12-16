import { density, metals, project, tiles, type Metal, type Pair, type Tile } from './atlas';
import { suitTuning } from './suitTuning';
import { bellyFolds, lumbarFolds, ribEdge, type Curve } from './torsoShape';

/** Everything the finish is made of, one entry per pixel. */
export interface Canvas {
  size: number;
  /** Which metal, and how far it stands out in mm. */
  paint: Uint8Array;
  height: Float32Array;
  /** Bright worn edges, and dark gaps, from 0 to 1. */
  trim: Float32Array;
  groove: Float32Array;
}

type Line = readonly (readonly [number, number])[];
const { min, max, abs, hypot, sqrt, floor, ceil } = Math;
const unit = (x: number) => max(0,min(1,x));

/** Cut the corners of a traced line a little, as a machined edge would be. */
function soften(points: Line, closed: boolean): Pair[] {
  const path: Pair[] = [], n = points.length;
  for (let i=0;i<n;i++) {
    const p = points[i]!;
    if (!closed && (i === 0 || i === n-1)) { path.push([p[0],p[1]]); continue; }
    const a = points[(i+n-1)%n]!, b = points[(i+1)%n]!;
    for (let j=0;j<=4;j++) {
      const t = j/4, from = 0.2*(1-t)**2, to = 0.2*t*t;
      path.push([p[0]+(a[0]-p[0])*from+(b[0]-p[0])*to,p[1]+(a[1]-p[1])*from+(b[1]-p[1])*to]);
    }
  }
  if (closed) path.push(path[0]!);
  return path;
}

/** Lines that fan evenly from one traced line to another. */
function between(a: Line, b: Line, count: number): Line[] {
  const at = (line: Line, t: number): Pair => {
    const x = t*(line.length-1), i = min(line.length-2,floor(x)), f = x-i;
    return [line[i]![0]+(line[i+1]![0]-line[i]![0])*f,line[i]![1]+(line[i+1]![1]-line[i]![1])*f];
  };
  const steps = 10;
  return Array.from({length:count},(_,k) => Array.from({length:steps+1},(_,j) => {
    const p = at(a,j/steps), q = at(b,j/steps), t = count === 1 ? 0 : k/(count-1);
    return [p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t] as Pair;
  }));
}
const shifted = (line: Line, da: number, dy: number): Line => line.map(([a,y]) => [a+da,y+dy]);

function brush(canvas: Canvas, tile: Tile, side = 1, origin = 0) {
  const { size, paint, height, trim, groove } = canvas;
  const [px,py] = density(tile);
  const { seamWidth } = suitTuning.finish;
  // Panels that run on into the next part stop at the edge of the tile.
  const bottom = tiles[tile][1], top = bottom+tiles[tile][3]-1;
  const left = tiles[tile][0], right = left+tiles[tile][2]-1;

  /** Visit every pixel within `reach` mm of a line with its distance, which side it is on, and
   * how far along it lies from 0 to 1. Features over the rear seam are drawn on both ends. */
  function trace(points: Line, closed: boolean, reach: number,
                 visit: (index: number, distance: number, onLeft: boolean, along: number) => void) {
    for (const turn of [-360,0,360]) {
      const placed = points.map(([a,y]) => [origin+side*a+turn,y] as const);
      if (!placed.some(([a]) => abs(a) < 200)) continue;
      const path = soften(placed,closed).map(([a,y]) => project(tile,a,y)).map(([x,y]) => [x/px,y/py] as const);
      const xs = path.map(p=>p[0]), ys = path.map(p=>p[1]);
      const x0 = max(left,floor((min(...xs)-reach)*px)), x1 = min(right,ceil((max(...xs)+reach)*px));
      const y0 = max(bottom,floor((min(...ys)-reach)*py)), y1 = min(top,ceil((max(...ys)+reach)*py));
      if (y1 < y0 || x1 < x0) continue;
      const w = x1-x0+1;
      const near = new Float32Array(w*(y1-y0+1)).fill(Infinity), lean = new Float32Array(near.length);
      const where = new Float32Array(near.length);
      let total = 0;
      const lengths = path.slice(1).map((p,i) => hypot(p[0]-path[i]![0],p[1]-path[i]![1]));
      const whole = lengths.reduce((a,b)=>a+b,0);
      for (let i=1;i<path.length;i++) {
        const [ax,ay] = path[i-1]!, [bx,by] = path[i]!;
        const dx = bx-ax, dy = by-ay, length = lengths[i-1]!;
        if (length < 1e-6) continue;
        const j1 = min(y1,ceil((max(ay,by)+reach)*py)), k1 = min(x1,ceil((max(ax,bx)+reach)*px));
        const k0 = max(x0,floor((min(ax,bx)-reach)*px)), square = length*length;
        for (let j=max(y0,floor((min(ay,by)-reach)*py)); j<=j1; j++) {
          for (let k=k0; k<=k1; k++) {
            const u = k/px-ax, v = j/py-ay;
            const s = (u*dx+v*dy)/square, t = s < 0 ? 0 : s > 1 ? 1 : s;
            const ox = u-dx*t, oy = v-dy*t, d = sqrt(ox*ox+oy*oy);
            if (d > reach) continue;
            const cross = (dx*v-dy*u)/length, n = (j-y0)*w+k-x0;
            // At a corner both runs are equally near. The one faced more squarely decides the side.
            if (d < near[n]!-1e-4 || (d < near[n]!+1e-4 && abs(cross) > abs(lean[n]!))) {
              near[n] = d; lean[n] = cross; where[n] = (total+t*length)/whole;
            }
          }
        }
        total += length;
      }
      for (let n=0;n<near.length;n++) {
        if (near[n] === Infinity) continue;
        visit((floor(n/w)+y0)*size+n%w+x0,near[n]!,lean[n]!*side > 0,where[n]!);
      }
    }
  }

  function inside(points: Line, visit: (index: number) => void) {
    for (const turn of [-360,0,360]) {
      const placed = points.map(([a,y]) => [origin+side*a+turn,y] as const);
      if (!placed.some(([a]) => abs(a) < 200)) continue;
      const path = soften(placed,true).map(([a,y]) => project(tile,a,y));
      const ys = path.map(p=>p[1]);
      for (let y=max(bottom,ceil(min(...ys)));y<=min(top,max(...ys));y++) {
        const xs: number[] = [];
        for (let i=1;i<path.length;i++) {
          const [a,b] = path[i-1]!, [c,d] = path[i]!;
          if ((b>y) !== (d>y)) xs.push(a+(c-a)*(y-b)/(d-b));
        }
        xs.sort((a,b)=>a-b);
        for (let i=1;i<xs.length;i+=2) {
          for (let x=max(left,ceil(xs[i-1]!));x<=min(right,xs[i]!);x++) visit(y*size+x);
        }
      }
    }
  }

  /** A fine cut between two plates. */
  function line(points: Line, width = 1.3, closed = false) {
    const r = width*seamWidth, soft = 0.7/min(px,py);
    trace(points,closed,r+2.5,(i,d) => {
      height[i]! -= 1.6*unit(1-d/r);
      groove[i] = max(groove[i]!,unit((r*0.75-d)/soft+0.5)*0.9);
      trim[i] = max(trim[i]!,unit((r*0.75+0.9-d)/soft+0.5)*0.45);
    });
  }

  /** A step: the metal rises `rise` mm at the line, then falls back over `fall` mm to its left
   * (or right), like overlapping sheets. The raised edge is worn bright. */
  function step(points: Line, rise = 2.5, fall = 14, { right: flip = false, shine = 0.8 } = {}) {
    const joined = points[0]![0] === 0, soft = 0.7/min(px,py), edge = min(2.2,0.6+rise*0.35);
    trace(points,false,fall,(i,d,onLeft,t) => {
      // A line that starts on the centre line runs straight on into its mirror image.
      if (joined && t === 0) return;
      const fade = (joined ? 1 : unit(t/0.07))*unit((1-t)/0.07), out = onLeft !== flip ? d : -d;
      // A rounded lip on the high side drops over a few mm into a valley on the low side.
      const turn = unit(out/edge*0.5+0.5), over = turn*turn*(3-2*turn);
      const high = (1-d/fall)**1.4, low = -0.5*max(0,1-d/(fall*0.7))**2;
      height[i]! += rise*fade*(high*over+low*(1-over));
      if (out > 0) trim[i] = max(trim[i]!,unit((1.5*seamWidth-abs(d-edge))/soft+0.5)*shine*0.35*fade);
    });
  }

  /** A closed plate, raised (or sunk) behind a bevel, with a fine cut around it. */
  function plate(points: Line, rise = 1.6, bevel = 4, metal?: Metal, cut = 1.1) {
    const full = new Map<number,number>();
    inside(points,i => {
      full.set(i,1);
      if (metal) paint[i] = metals.indexOf(metal);
    });
    trace(points,true,bevel,(i,d) => { if (full.has(i)) full.set(i,min(full.get(i)!,d/bevel)); });
    for (const [i,t] of full) height[i]! += rise*t*t*(3-2*t);
    if (cut) line(points,cut,true);
  }
  return { line, step, plate };
}

export function paintPanels(canvas: Canvas) {
  for (const s of [-1,1]) {
    paintFront(canvas,s);
    paintBack(canvas,s);
  }
  paintArm(canvas);
  paintLeg(canvas);
}

function paintFront(canvas: Canvas, s: number) {
  const chest = brush(canvas,'chest',s), belly = brush(canvas,'spine',s), hips = brush(canvas,'hips',s);
  // Breastplate: lower edge, then up inside the armpit to the collar.
  chest.step([[0,1339],[13,1341],[26,1387],[40,1388],[68,1402]],2.5,10);
  const edge: Line = [[62,1594],[70,1547],[76,1506],[76,1465],[69,1437],[68,1402]];
  const armpit: Line = [[83,1600],[79,1558],[85,1512],[85,1472],[81,1424],[96,1384]];
  for (const contour of between(edge,armpit,6)) chest.step(contour,1.6,5,{shine:0.6});
  // Two shallow facets open from the light in his chest up to the collar.
  chest.step([[8,1513],[12,1540],[29,1581]],1.2,40,{shine:0.15});
  // A patch on each side of the collar carries a light.
  chest.plate([[34,1571],[40,1618],[74,1594],[66,1563]],2.5,4,'gold');
  // Light sockets, with stepped folds running off them round the ribs.
  chest.plate([[20,1341],[22,1354],[30,1380],[45,1379],[41,1352],[33,1320],[27,1315]],-2,3,'gold');
  chest.step([[16,1337],[27,1384]],1.2,6,{right:true,shine:0.5});
  for (const [a,y] of [[0,0],[6,-2],[12,-4]] as const) {
    chest.step([[35+a,1309+y],[42+a,1332+y],[46+a,1346+y],[51+a,1377+y]],2,8,{right:true,shine:0.55});
  }
  // The edge of the ribs, doubled by a second line that runs down to the tip at the back.
  chest.step(shifted(ribEdge,0,11),2.5,9,{right:true,shine:0.45});
  // Muscles between the ribs show as five rounded fingers.
  for (const [a,y] of [[68,1382],[73,1367],[78,1351],[84,1336],[89,1322]] as const) {
    chest.plate([[a-5,y-13],[a-1,y-13],[a+7,y+7],[a+7,y+14],[a+2,y+13],[a-6,y-5]],5.5,8,undefined,0);
  }
  chest.line([[62,1290],[66,1320],[76,1330],[84,1306],[96,1300]],1);

  // Belly: four folds that sweep up round the flanks, each with a second line just below it.
  for (const fold of bellyFolds) {
    belly.step(fold,7,20,{right:true,shine:0.7});
    belly.step(shifted(fold,0,-13),2,8,{right:true,shine:0.3});
  }
  // The ribs overhang the belly and the small of the back.
  belly.step(shifted(ribEdge,0,-3),5,16,{right:true,shine:0.5});
  belly.line([[14,1334],[24,1308],[17,1264]],1);
  belly.step([[27,1122],[42,1160],[51,1178],[61,1210],[68,1236]],3.5,12,{right:true});
  belly.step([[36,1300],[52,1268],[66,1262],[80,1270]],2.5,12,{right:true,shine:0.5});
  belly.line([[64,1284],[72,1192],[60,1134],[64,1110]],1);
  belly.line([[100,1290],[96,1210],[92,1130]],1);
  const socket: Line = [[30,1084],[36,1112],[42,1142],[50,1126],[60,1112],[58,1066],[48,1052],[36,1062]];
  belly.plate(socket,-1.5,3,'gold');
  hips.plate(socket,-1.5,3,'gold');

  // The smooth plate below the belt, and the folds that run from the hip bone into the groin.
  hips.step([[22,1090],[30,1078],[34,1050],[30,1000],[22,940]],1.8,10,{shine:0.5});
  const inner: Line = [[112,1140],[82,1114],[64,1094],[54,1056],[40,1016],[28,962],[16,912]];
  const outer: Line = [[114,1104],[88,1080],[72,1048],[58,1004],[48,952],[38,920],[28,900]];
  for (const fold of between(inner,outer,4)) hips.step(fold,2.6,9,{shine:0.6});
}

function paintBack(canvas: Canvas, s: number) {
  // Seen from behind, angles run out from the spine.
  const chest = brush(canvas,'chest',-s,180), belly = brush(canvas,'spine',-s,180), hips = brush(canvas,'hips',-s,180);
  // Nested folds hang from the neck on either side of the spine.
  for (const fold of [
    [[0,1567],[3,1571],[10,1588]],
    [[0,1482],[3,1488],[7,1538],[14,1556]],
    [[0,1453],[4,1460],[9,1510],[16,1545]],
    [[0,1425],[4,1430],[8,1448],[13,1500],[20,1532]],
  ] as Curve[]) chest.step(fold,2.2,12,{shine:0.5});
  chest.plate([[17,1598],[40,1624],[53,1588],[44,1557],[27,1537],[17,1562]],2.5,4,'gold');
  chest.line([[17,1530],[13,1480],[12,1426],[24,1366]],1.2);
  chest.step([[0,1286],[5,1292],[12,1334],[17,1392]],2,14,{right:true,shine:0.35});
  // Three cuts follow the outside of the shoulder blade down to the light under the arm.
  const blade: Line = [[43,1549],[60,1494],[60,1452],[52,1426],[53,1408],[62,1390]];
  for (const cut of between(blade,shifted(blade,5,3),3)) chest.step(cut,1.2,4,{shine:0.6});
  chest.line([[17,1528],[15,1478],[16,1432],[19,1390],[25,1370]],1.1);
  // Flat, angular shoulder blades.
  chest.plate([[34,1531],[42,1543],[57,1487],[56,1456],[48,1420],[26,1379],[21,1392],[19,1436],[22,1480],[27,1517]],7,10);
  // Sunken vents under the blades, with two dark slots in each.
  chest.plate([[25,1366],[42,1391],[47,1394],[46,1352],[37,1306],[25,1262],[20,1290]],-4,4);
  chest.plate([[37,1384],[41,1388],[35,1312],[31,1300]],-5,3,'gap',0);
  chest.plate([[27,1366],[30,1368],[27,1284],[24,1276]],-5,3,'gap',0);
  chest.plate([[50,1398],[62,1396],[68,1352],[60,1318],[49,1316]],-1.5,3);
  chest.step([[24,1254],[34,1292],[52,1312],[70,1290]],2,10,{right:true,shine:0.5});

  // Lower back: folds in a V, tightening towards the tailbone.
  for (const fold of lumbarFolds) belly.step(fold,6,15,{right:true,shine:0.6});
  belly.step([[52,1226],[62,1196],[76,1150],[92,1118]],2.6,10,{shine:0.5});
  belly.step([[60,1238],[72,1206],[86,1162],[100,1130]],2.6,10,{shine:0.5});
  belly.line([[70,1262],[84,1214],[98,1166]],1);

  // A gold wing carries the hip light and frames the buttock.
  const wing: Line = [[40,1150],[57,1157],[90,1100],[71,1044],[50,1033],[42,997],[54,958],[44,950],[34,1002],
    [38,1042],[56,1090],[54,1104],[32,1110]];
  belly.plate(wing,1.5,3,'gold');
  hips.plate(wing,1.5,3,'gold');
  hips.step([[30,1112],[54,1105],[57,1092],[38,1042],[34,1002],[44,954],[32,920]],3,12,{right:true});
  hips.line([[0,958],[7,1030],[14,1060]],0.8);
  hips.step([[92,1100],[104,1066],[118,1020]],2.4,10,{shine:0.5});
}

function paintArm(canvas: Canvas) {
  const cap = brush(canvas,'Shoulder'), arm = brush(canvas,'UpperArm'), fore = brush(canvas,'Forearm');
  // Two bands ride above the lower edge of the shoulder. Contours wrap over from the chest.
  const rim: Line = [[-70,-30],[-36,-44],[0,-50],[30,-68],[72,-104],[100,-104],[140,-72],[165,-44],[205,-32],[240,-20]];
  cap.step(rim,2.6,9,{right:true});
  cap.step(shifted(rim,0,-13),2,8,{right:true,shine:0.55});
  for (const d of [0,9,18]) cap.step([[-62+d,-30],[-52+d,10],[-28+d,50],[30+d,74-d/3]],1.6,6,{shine:0.45});
  cap.line([[-30,20],[-8,26],[2,0],[-4,-36]],1.2);

  const clasp: Line = [[56,-116],[82,-104],[104,-160],[100,-214],[84,-250],[64,-246],[56,-190]];
  arm.plate(clasp,1,3,'gold');
  arm.line([[-64,-92],[-20,-68],[22,-78],[52,-176],[54,-262],[28,-322]],1.2);
  arm.step([[108,-104],[118,-160],[112,-216],[92,-262]],1.8,8,{shine:0.55});
  arm.plate([[122,-84],[160,-76],[206,-96],[214,-160],[182,-204],[140,-198],[124,-150]],1.6,5);
  for (const y of [0,-9]) arm.step([[116,-206+y],[140,-212+y],[170,-200+y],[206,-216+y],[232,-250+y]],1.6,6,{shine:0.5});
  arm.line([[232,-110],[242,-190],[236,-290]],1.1);

  // Long folds run from the elbow to the wrist on the outside, with gold down the inside edge.
  fore.plate([[-4,-52],[12,-92],[22,-160],[16,-244],[2,-266],[-6,-200],[-14,-120]],0.8,3,'gold');
  const high: Line = [[26,-8],[40,-46],[36,-110],[40,-180],[34,-262]];
  for (const fold of between(high,shifted(high,22,4),3)) fore.step(fold,1.8,7,{shine:0.6});
  fore.step([[78,10],[100,-40],[104,-110],[88,-180],[84,-258]],2,9,{shine:0.55});
  fore.step([[104,14],[132,-30],[134,-100],[114,-170],[110,-254]],2,9,{shine:0.45});
  fore.line([[150,10],[172,-60],[160,-150],[148,-250]],1.1);
  for (const d of [0,14]) fore.step([[-80-d,-16],[-52-d,-70],[-38-d,-140],[-24-d,-215],[-12-d,-270]],1.8,7,{right:true,shine:0.55});
}

function paintLeg(canvas: Canvas) {
  const thigh = brush(canvas,'Thigh'), shin = brush(canvas,'Shin');
  // Long gold diamond at the front of the hip, pointing down to a second panel above the knee.
  thigh.plate([[25,918],[39,985],[54,1000],[67,906],[47,772],[33,726],[23,820]],1,3,'gold');
  thigh.line([[40,874],[35,826],[44,766],[50,772]],1.1);
  thigh.plate([[42,664],[54,734],[74,746],[80,690],[66,622],[50,606]],1,3,'gold');
  // The hip folds carry on over the top of the leg.
  const crease: Line = [[-46,905],[-16,940],[12,974],[38,996],[66,1012],[100,1010]];
  for (const d of [0,16]) thigh.step(shifted(crease,0,-d),3,10,{shine:0.5});
  thigh.step([[-10,966],[-13,912],[-5,826],[12,756],[34,716]],1.8,10,{shine:0.45});
  thigh.step([[33,726],[38,690],[30,640],[8,612],[-20,604]],1.8,10,{shine:0.45});
  thigh.step([[122,966],[100,800],[94,690],[106,630],[112,560]],2,9,{shine:0.5});
  // A gold stripe wraps from under the buttock, round the outside and down towards the knee.
  thigh.plate([[164,962],[136,953],[109,888],[84,794],[74,690],[79,690],[91,790],[116,876],[140,935],[164,945]],1,3,'gold');
  thigh.line([[166,930],[164,832],[160,680]],1.1);
  const arch: Line = [[184,610],[180,650],[163,670],[147,648],[118,602],[84,548]];
  for (const fold of between(arch,shifted(arch,-7,-5),3)) thigh.step(fold,1.8,6,{right:true,shine:0.6});
  for (const d of [0,12,24]) thigh.step([[-60-d,700],[-52-d,800],[-70-d,900],[-110,960]],1.8,10,{shine:0.35});

  // Four folds gather under the kneecap and sweep up the outside.
  for (let i=0;i<4;i++) {
    shin.step([[-62,540-i*12],[-30,486-i*17],[-8,458-i*18],[16,450-i*19],[38,474-i*18],[66,520-i*15],[100,560-i*13]],
      3,12,{right:true,shine:0.7});
  }
  shin.line([[-10,380],[4,300],[2,180]],0.9);
  // Calf: plates meeting in a V behind the knee, then a silver arch round a smooth pad.
  shin.step([[148,590],[180,520],[212,590]],1.8,9,{shine:0.5});
  shin.step([[128,560],[150,500],[180,462],[210,500],[232,560]],1.8,9,{shine:0.5});
  shin.plate([[136,214],[140,290],[150,372],[180,406],[210,372],[220,290],[224,214],[210,158],[150,158]],1.6,4,'grey');
  shin.plate([[154,352],[180,386],[206,352],[180,362]],-4,4,'gap',0);
  shin.plate([[152,236],[154,330],[180,348],[206,330],[208,236],[198,160],[162,160]],1.8,4,'red');
  shin.step([[60,158],[84,190],[110,250],[126,300]],1.8,8,{shine:0.6});
  shin.step([[76,154],[98,184],[122,236],[134,280]],1.8,8,{shine:0.6});
}
