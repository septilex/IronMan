// Reconstruct potential work at the two historical route locations. This is a
// geometry and eligibility replay, not a reconstruction of browser scheduling.
import { createServer } from 'vite';
import { manifest } from './fixture.mjs';

const server=await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true},logLevel:'error'});
try {
  const {makeRoute}=await server.ssrLoadModule('/src/debug/route.ts');
  const {priority}=await server.ssrLoadModule('/src/world/handoff.ts');
  const {tuning:{streaming:t}}=await server.ssrLoadModule('/src/flight/tuning.ts');
  const curve=makeRoute(),length=curve.getLength();
  const pos=tick=>curve.getPointAt(tick*320/60/length);
  const live=new Set(),changes=[];
  // Check each fixed tick, ignoring the 16 m replan cadence. This exposes
  // changes that a particular render interpolation might never request.
  for(let tick=0;tick<=2689;tick++) {
    const p=pos(tick);
    const v=p.clone().sub(pos(Math.max(0,tick-1))).multiplyScalar(60);
    for(const tile of manifest.tiles) {
      const {corridor}=priority(tile,manifest.tileSize,p,v,t);
      if(corridor<=t.radius && !live.has(tile)) {
        live.add(tile);
        if(tick) changes.push({tick,op:'enter',tile:[tile.i,tile.j],boxes:tile.count});
      } else if(corridor>t.radius+t.retention && live.delete(tile)) {
        changes.push({tick,op:'exit',tile:[tile.i,tile.j]});
      }
    }
  }
  for(const [tick,gap] of [[7,69.5],[2689,34.7]]) {
    const beforeMax=tick-Math.floor(gap*60/1000);
    const beforeMin=tick-Math.ceil(gap*60/1000);
    console.log(JSON.stringify({tick,gap,beforeMin,beforeMax,position:pos(tick).toArray(),
      changesThroughGap:changes.filter(c=>c.tick>=beforeMin-12 && c.tick<=tick),
      lastChangeBefore:changes.filter(c=>c.tick<=beforeMax).at(-1)??null},null,2));
  }
} finally { await server.close(); }
