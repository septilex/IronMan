import { metals, project, type Pair, type Tile } from './atlas';
import { suitTuning } from './suitTuning';

// Lines are drawn in the same angular and vertical coordinates as the sculpt. Round the bends
// with quadratic arcs, leaving straight runs near the ends for connections to adjacent plates.
function curve(points: Pair[]) {
  const path = [points[0]!];
  for (let i=1;i<points.length-1;i++) {
    const [x,y]=points[i]!, a=points[i-1]!, b=points[i+1]!;
    for (let j=0;j<=8;j++) {
      const t=j/8, p=0.33*(1-t)**2, q=0.33*t*t;
      path.push([x+(a[0]-x)*p+(b[0]-x)*q,y+(a[1]-y)*p+(b[1]-y)*q]);
    }
  }
  path.push(points.at(-1)!);
  return path;
}

export function paintPanels(paint: Uint8Array, depth: Float32Array, size: number) {
  const gold = metals.indexOf('gold'), grey = metals.indexOf('grey'), gap = metals.indexOf('gap');
  const { seamWidth, doubleSpacing } = suitTuning.finish;
  function stroke(path: Pair[], width: number) {
    const r = Math.max(0.5,width*seamWidth/2);
    for (let i=1;i<path.length;i++) {
      const [x,y]=path[i-1]!, [u,v]=path[i]!;
      const dx=u-x,dy=v-y,lengthSq=dx*dx+dy*dy || 1;
      for (let j=Math.floor(Math.min(y,v)-r);j<=Math.max(y,v)+r;j++) {
        for (let k=Math.floor(Math.min(x,u)-r);k<=Math.max(x,u)+r;k++) {
          const t=Math.max(0,Math.min(1,((k-x)*dx+(j-y)*dy)/lengthSq));
          const d=Math.sqrt((k-x-dx*t)**2+(j-y-dy*t)**2)/r;
          if (d>1) continue;
          const index=j*size+k;
          const cut=Math.min(1,(1-d)*2);
          if (cut<depth[index]!) continue;
          depth[index]=cut;
          paint[index]=d<0.36 ? gap : grey;
        }
      }
    }
  }
  function fill(path: Pair[]) {
    const ys=path.map(p=>p[1]);
    for (let y=Math.ceil(Math.min(...ys));y<=Math.max(...ys);y++) {
      const xs:number[]=[];
      for (let i=1;i<path.length;i++) {
        const [a,b]=path[i-1]!,[c,d]=path[i]!;
        if ((b>y)!==(d>y)) xs.push(a+(c-a)*(y-b)/(d-b));
      }
      xs.sort((a,b)=>a-b);
      for (let i=1;i<xs.length;i+=2) paint.fill(gold,y*size+Math.ceil(xs[i-1]!),y*size+Math.ceil(xs[i]!));
    }
  }

  function panel(tile: Tile, sign=1, origin=0) {
    const path = (points: Pair[],da=0,dy=0)=>curve(points.map(([a,y])=>
      project(tile,sign*(a+da*doubleSpacing-origin),y+dy*doubleSpacing)));
    function seam(points: Pair[],width=4,da=0,dy=0) {
      stroke(path(points),width);
      if (da || dy) stroke(path(points,da,dy),width*0.72);
    }
    function inlay(points: Pair[]) {
      const loop=path([...points,points[0]!]);
      fill(loop);
      stroke(loop,5);
    }
    return { seam, inlay };
  }

  for (const s of [-1,1]) {
    const front=panel('chest',s);
    front.seam([[9,1517],[15,1552],[26,1583],[34,1613]],4);
    front.seam([[26,1585],[51,1572],[60,1520],[64,1470],[59,1431],[72,1403]],5,2.1);
    front.seam([[10,1347],[18,1398],[34,1406],[53,1420],[60,1435]],6,0,-7);
    front.seam([[22,1342],[31,1366],[42,1390],[55,1397]],4);
    const back=panel('chest',s,180);
    back.seam([[0,1259],[12,1308],[18,1415],[22,1511],[31,1568],[45,1602]],5,2);
    back.seam([[26,1404],[43,1433],[63,1452],[73,1496],[56,1544],[39,1571]],5);
    back.seam([[19,1307],[33,1374],[43,1412],[62,1439]],5,3);
    back.seam([[0,1276],[24,1352],[47,1386],[62,1369],[81,1336]],5,0,-9);
    const abs=panel('spine',s);
    for (const y of [1067,1124,1187,1234]) {
      abs.seam([[0,y],[15,y],[24,y+18],[33,y+51],[50,y+69],[65,y+96],[89,y+111]],5);
    }
    abs.seam([[19,1067],[27,1110],[44,1150],[57,1205],[83,1264]],4,3);
    for (const y of [1053,1096,1139,1182,1225]) {
      panel('spine',s,180).seam([[0,y],[9,y+8],[23,y+61],[39,y+112],[54,y+120],[77,y+99]],4);
    }
    const hip=panel('hips',s);
    hip.seam([[13,922],[22,970],[30,1021],[49,1058],[80,1047],[121,1024],[145,1055]],4,0,8);
    hip.seam([[33,1070],[52,1014],[94,989],[123,967]],4);
    panel('head',s,180).seam([[0,1819],[48,1818],[70,1807],[88,1781]],3,0,10);
    panel('head',s).seam([[35,1690],[60,1716],[67,1754],[83,1770]],3);
    const shin=panel('Shin',s);
    shin.seam([[0,137],[29,145],[56,169],[87,183],[135,156],[180,153]],4,0,-6);
    shin.seam([[0,451],[19,456],[39,498],[60,563],[75,605]],5,0,-10);
    shin.seam([[7,140],[26,171],[38,267],[54,366],[76,444],[92,495]],5,4);
    shin.seam([[32,134],[64,173],[86,302],[110,406],[142,468],[180,494]],4,4);
    panel('Shin',s,180).seam([[0,326],[33,307],[44,254],[46,199],[69,155]],4,0,9);
    panel('Foot',s).seam([[0,49],[40,45],[60,31],[91,28],[133,63],[180,71]],3);
    panel('Foot',s).seam([[0,116],[38,113],[72,80],[108,73],[161,102]],3);
  }

  const thigh=panel('Thigh');
  thigh.inlay([[-12,969],[4,925],[6,852],[1,778],[-13,699],[-23,657],[-35,679],
    [-34,770],[-29,849],[-26,926]]);
  thigh.inlay([[29,748],[44,708],[50,648],[24,606],[16,669]]);
  thigh.seam([[-12,968],[-8,893],[-11,815],[-14,756],[-25,697]],4);
  thigh.seam([[9,977],[30,911],[39,828],[34,768],[15,687],[11,616]],6,4);
  thigh.seam([[76,973],[93,878],[92,787],[80,686],[56,603],[38,558]],5,5);
  thigh.seam([[121,985],[132,902],[149,803],[142,701],[118,601]],4);
  for (const s of [-1,1]) panel('Thigh',s,180).seam([[0,634],[31,615],[62,565],[86,534]],4,0,-9);
  const cap=panel('Shoulder');
  cap.seam([[-28,25],[8,48],[61,65],[116,65],[174,45],[194,18]],4,0,-9);
  cap.seam([[-28,-8],[2,-35],[31,-38],[74,-77],[99,-80],[143,-41],[181,-36]],5,0,-10);
  const arm=panel('UpperArm');
  arm.inlay([[21,-89],[47,-141],[68,-166],[87,-117],[93,-151],[77,-207],
    [77,-241],[59,-267],[48,-193],[33,-164]]);
  arm.seam([[9,-116],[23,-174],[23,-224],[1,-274],[-28,-307]],4,5);
  arm.seam([[92,-119],[111,-153],[119,-189],[145,-259],[168,-297]],5,5);
  const forearm=panel('Forearm');
  forearm.seam([[-120,-245],[-37,-262],[25,-257],[82,-236],[143,-247],[180,-253]],4);
  forearm.seam([[105,15],[138,-19],[158,-89],[184,-110]],4,5);
  forearm.seam([[-32,-35],[8,-44],[34,-87],[43,-163],[53,-204],[56,-270]],4,6);
  forearm.seam([[20,-14],[66,-38],[95,-75],[107,-142],[89,-199],[83,-254]],5,6);
  forearm.seam([[124,16],[150,-41],[140,-108],[116,-159],[111,-253]],4,5);
  forearm.seam([[-93,-42],[-63,-91],[-47,-165],[-12,-260]],4,6);
}
