// Isolate the one-shot startup workload. Browser performance.memory does not
// provide independent counters for a dedicated worker's temporary allocations.
import { createServer } from 'vite';
import { createHash } from 'node:crypto';

if (!global.gc) throw Error('Use node --expose-gc tools/map/measure-textures.mjs');
const server = await createServer({server:{middlewareMode:true,hmr:false,watch:null},
  optimizeDeps:{noDiscovery:true},logLevel:'error'});
try {
  const {buildTexturePixels}=await server.ssrLoadModule('/src/suit/finish.ts');
  const originals={Float32Array,Uint8Array,Uint32Array};
  global.gc();
  const baseline=process.memoryUsage();
  let peakBytes=0,samples=0;
  function sample() {
    const {heapUsed,arrayBuffers}=process.memoryUsage();
    peakBytes=Math.max(peakBytes,heapUsed-baseline.heapUsed+arrayBuffers-baseline.arrayBuffers);
    samples++;
  }
  // Observe only in this isolated process, with the same native array constructors.
  for(const [key,ctor] of Object.entries(originals)) {
    globalThis[key]=new Proxy(ctor,{construct(target,args){
      const result=Reflect.construct(target,args);
      if(result.byteLength>=64*1024) sample();
      return result;
    }});
  }
  let pixels;
  try { pixels=buildTexturePixels(); sample(); }
  finally { Object.assign(globalThis,originals); }
  const arrays=Object.values(pixels);
  const transfer=arrays.map(a=>a.buffer);
  const outputBytes=transfer.reduce((sum,b)=>sum+b.byteLength,0);
  const hashes=object=>Object.values(object).map(a=>createHash('sha256').update(a).digest('hex'));
  const expected=hashes(pixels);
  const received=structuredClone(pixels,{transfer});
  const actual=hashes(received);
  if(expected.some((h,i)=>h!==actual[i]) || arrays.some(a=>a.byteLength))
    throw Error('Changed or copied startup texture buffers');
  console.log(JSON.stringify({node:process.version,samples,sampledPeakDeltaMiB:peakBytes/2**20,
    transferredMiB:outputBytes/2**20,sourceDetached:true,sha256:actual},null,2));
} finally { await server.close(); }
