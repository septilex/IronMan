// Run in a fresh process with node --expose-gc tools/map/measure.mjs
import { createServer } from 'vite';
import { manifest, bytes } from './fixture.mjs';

if (!global.gc) throw Error('Pass --expose-gc for comparable heap samples');
const server = await createServer({ server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, logLevel: 'error' });
try {
  const load = file => server.ssrLoadModule('/src/'+file+'.ts');
  const { decodeSolids } = await load('world/solids');
  // The compat package discards its WASM exports. Observe instantiation only
  // inside this isolated measurement process, never in the game.
  let memory;
  const instantiate = WebAssembly.instantiate;
  WebAssembly.instantiate = async (...args) => {
    const result = await instantiate(...args);
    const exports = (result.instance ?? result).exports;
    if (exports.memory && Object.keys(exports).some(k => k.includes('rawcollider'))) memory = exports.memory;
    return result;
  };
  const { createCollisionWorld } = await load('flight/collision');
  const { tuning } = await load('flight/tuning');
  const { stepSuit } = await load('flight/controller');
  const { midtownStart, CollisionRun, timedQueries } = await load('debug/collisionRun');
  const { TICK_DT } = await load('core/loop');
  const inventory = await decodeSolids(manifest,bytes.buffer,async () => {});
  const { boost } = new CollisionRun();
  function sample() {
    global.gc();
    global.gc();
    const { heapUsed, external, rss, arrayBuffers } = process.memoryUsage();
    return { heapUsed, external, rss, arrayBuffers, wasmCapacity: memory.buffer.byteLength };
  }
  // Pay the engine's fixed initialization cost before sampling the incremental world.
  const empty = await createCollisionWorld(tuning,[]);
  empty.free();
  WebAssembly.instantiate = instantiate;
  const before = sample();
  const start = performance.now();
  const world = await createCollisionWorld(tuning,inventory.boxes(),{
    expectedIds: inventory.ids, expectedBoxes: inventory.boxCount,
    yieldBatch: async () => {},
  });
  const buildMs = performance.now()-start;
  const after = sample();
  const delta = Object.fromEntries(Object.keys(after).map(key => [key,after[key]-before[key]]));
  const queries = timedQueries(world);
  const times = [];
  for (let run = 0; run < 10; run++) {
    let suit = midtownStart();
    for (let i = 0; i < 600; i++) {
      suit = stepSuit(suit,boost,tuning,queries.measured,TICK_DT);
      if (Math.abs(suit.velocity.length()-320)>0.01) throw Error('Boost interrupted');
      times.push(queries.ms);
    }
  }
  times.sort((a,b) => a-b);
  console.log(JSON.stringify({ node: process.version, boxes: inventory.boxCount, buildMs,
    indexMs: world.indexMs, before, after, delta,
    incrementalMiB: (delta.heapUsed+delta.arrayBuffers+delta.wasmCapacity)/2**20,
    ticks: times.length, meanMs: times.reduce((a,b) => a+b)/times.length,
    p95Ms: times[Math.floor(times.length*0.95)], maxMs: times.at(-1) },null,2));
  world.free();
} finally { await server.close(); }
