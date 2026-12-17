import * as THREE from 'three/webgpu';
import { tuning } from '../flight/tuning';
import { distance, Handoff, priority } from './handoff';
import { buffers, type Packed } from './packed';
import type { Request } from './near.worker';
import { tileMesh, type Island } from './island';
import { createProps } from './props';

const settings = tuning.streaming;
export function streamCity(island: Island,renderer: THREE.WebGPURenderer,profile = false) {
  const size = island.manifest.tileSize;
  const entries = [...island.far].map(([tile,far]) => ({
    tile, state: new Handoff<THREE.Mesh>(far), score:0, queued:0, retry:0, bytes:0,
  }));
  type Entry = typeof entries[number];
  type Job = { entry: Entry; generation: number; started: number };
  const live = new Set<Entry>();
  const jobs = new Map<number,Job>();
  const built: (Job & { packed: Packed })[] = [];
  const waiting: Entry[] = [];
  const upload = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-1,1,1,-1,0.1,1);
  const target = new THREE.RenderTarget(1,1);
  const material = island.materials.near;
  const props = createProps(island.decor);
  const pending = new Map<Entry,Float32Array[]|undefined>();
  const device = (renderer.backend as {device?: {queue: {onSubmittedWorkDone(): Promise<void>}}}).device;
  const last = new THREE.Vector3(Infinity,0,0), heading = new THREE.Vector3();
  const current = new THREE.Vector3();
  const stats = {
    mode:'normal', near:0, bytes:0, failures:0, holes:0, late:0, closest:Infinity,
    times: [] as number[], maxAttached:0, maxUploaded:0, maxAttachMs:0,
    attached:0, uploaded:0, attachMs:0, replies:0,
  };
  let sequence = 0, dirty = true, disposed = false, worker: Worker | undefined;
  let nextRetry = Infinity;
  function release(e: Entry) {
    if (e.state.phase==='near') stats.near--;
    const mesh = e.state.cancel();
    props.remove(e.tile);
    pending.delete(e);
    if (mesh) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      stats.bytes -= e.bytes;
      e.bytes = 0;
    }
    live.delete(e);
  }
  function fail({entry,generation}: Job) {
    if (generation !== entry.state.generation) return;
    release(entry);
    stats.failures++;
    entry.retry = performance.now()+500;
    nextRetry = Math.min(nextRetry,entry.retry);
  }
  function resetWorker() {
    worker?.terminate();
    worker = undefined;
    for (const job of jobs.values()) fail(job);
    jobs.clear();
  }
  function launch() {
    const thread = new Worker(new URL('./near.worker.ts',import.meta.url),{type:'module'});
    thread.onmessage = ({data}: MessageEvent<{token:number;packed?:Packed}>) => {
      const job = jobs.get(data.token);
      jobs.delete(data.token);
      if (!job || job.entry.state.generation!==job.generation) return;
      stats.replies++;
      if (data.packed) built.push({...job,packed:data.packed});
      else fail(job);
    };
    thread.onmessageerror = thread.onerror = () => { if (worker===thread) resetWorker(); };
    return thread;
  }
  function plan(p: THREE.Vector3,v: THREE.Vector3,now: number) {
    dirty = false;
    nextRetry = Infinity;
    waiting.length = 0;
    last.copy(p);
    heading.copy(v);
    // Skip distant, inactive cells before allocating scores or doing projections.
    const reach=settings.radius+Math.min(settings.maxLead,settings.leadSeconds*Math.hypot(v.x,v.z))+size/2;
    for (const e of entries) {
      if (e.state.phase==='far' && (Math.abs((e.tile.i+0.5)*size-p.x)>reach ||
          Math.abs((e.tile.j+0.5)*size-p.z)>reach)) continue;
      const { corridor, time, d } = priority(e.tile,size,p,v,settings);
      if (corridor>settings.radius+settings.retention) {
        if (e.state.phase!=='far') release(e);
        continue;
      }
      if (e.retry>now) { nextRetry=Math.min(nextRetry,e.retry); continue; }
      if (corridor<=settings.radius && e.state.phase==='far') {
        e.queued=now;
        e.state.queue();
        live.add(e);
      }
      if (e.state.phase==='queued') {
        e.score = d<=settings.readyDistance ? d/settings.readyDistance-1 : time;
        waiting.push(e);
      }
    }
    waiting.sort((a,b)=>b.score-a.score);
    for (const [id,job] of jobs) {
      if (job.entry.state.generation===job.generation) continue;
      jobs.delete(id);
      if (stats.mode==='slow' || profile) worker?.postMessage({cancel:id});
    }
  }
  function send(now: number) {
    for (const job of jobs.values()) if (now-job.started>4000) { resetWorker(); break; }
    while (waiting.length && jobs.size+built.length<8) {
      const entry = waiting.pop()!;
      if (entry.state.phase!=='queued') continue;
      const { tile } = entry;
      const token = ++sequence;
      const data = island.archive.slice(tile.offset,tile.offset+tile.count*island.manifest.stride);
      const delay = stats.mode==='slow' ? 1800 : profile ? 50+data.byteLength*8000/50e6 : 0;
      const styles = island.styles.slice(tile).slice().buffer;
      const parapet = tuning.city.parapets.enabled ? tuning.city.parapets.height*(tuning.city.parapets.quality>=2?1:0) : 0;
      const request: Request = {token,tile,size,data,styles,parapet,delay,fail:stats.mode==='failed'};
      jobs.set(token,{entry,generation:entry.state.start(),started:now});
      try {
        worker ??= launch();
        worker.postMessage(request,[data,styles]);
      } catch { resetWorker(); break; }
    }
  }
  function complete(job: Job) {
    const {entry:e,generation} = job;
    if (e.state.ready(generation)) {
      stats.near++;
      props.add(e.tile,pending.get(e),size);
      pending.delete(e);
      if (profile) stats.times.push(performance.now()-e.queued);
      stats.closest = Math.min(stats.closest,distance(e.tile,size,current));
    }
  }
  function attach() {
    const start = performance.now();
    let bytes=0, count=0;
    while (built.length && count<settings.uploadsPerFrame && performance.now()-start<settings.attachMs) {
      const job = built[0]!;
      const { entry:e, generation, packed } = job;
      if (e.state.generation!==generation) { built.shift(); continue; }
      const cost = buffers(packed).reduce((n,b)=>n+b.byteLength,0);
      if (bytes+cost>settings.uploadBytes) {
        if (count) break;
        built.shift(); fail(job); continue;
      }
      built.shift();
      try {
        const mesh = tileMesh(e.tile,size,packed,material);
        if (!e.state.stage(generation,mesh)) { mesh.geometry.dispose(); continue; }
        pending.set(e,packed.props);
        mesh.visible=true;
        mesh.frustumCulled=false;
        upload.add(mesh);
        stats.bytes+=cost;
        e.bytes=cost;
        bytes+=cost;
        count++;
        const previous = renderer.getRenderTarget();
        try { renderer.setRenderTarget(target); renderer.render(upload,lens); }
        finally { renderer.setRenderTarget(previous); }
        mesh.visible=false;
        mesh.frustumCulled=true;
        island.group.add(mesh);
        // WebGL submission is ordered on the same context. WebGPU also
        // acknowledges the work before we retire the resident representation.
        if (device) void device.queue.onSubmittedWorkDone().then(()=>complete(job),()=>fail(job));
        else complete(job);
      } catch { fail(job); }
    }
    stats.maxAttached=Math.max(stats.maxAttached,count);
    stats.maxUploaded=Math.max(stats.maxUploaded,bytes);
    stats.attached=count;
    stats.uploaded=bytes;
    stats.attachMs=count ? performance.now()-start : 0;
    stats.maxAttachMs=Math.max(stats.maxAttachMs,stats.attachMs);
  }
  function update(p: THREE.Vector3,v: THREE.Vector3,measure=true) {
    if (disposed) return;
    current.copy(p);
    const now = performance.now();
    if (dirty || now>=nextRetry || last.distanceToSquared(p)>=settings.replanDistance**2 ||
        heading.distanceToSquared(v)*settings.leadSeconds**2>=settings.replanDistance**2) plan(p,v,now);
    send(now);
    attach();
    props.update(p);
    if (measure) for (const e of live) {
      if (!e.state.far.visible && !e.state.near?.visible) stats.holes++;
      if (e.state.phase!=='near' && distance(e.tile,size,p)<settings.readyDistance) stats.late++;
    }
  }
  return {
    stats, update, props,
    get idle() { return !waiting.length && !jobs.size && !built.length && stats.near===live.size; },
    simulate(mode: string) {
      stats.mode = mode;
      for (const e of live) release(e);
      resetWorker();
      for (const e of entries) e.retry=0;
      nextRetry=Infinity;
      built.length=0;
      dirty=true;
    },
    dispose() {
      disposed = true;
      for (const e of live) release(e);
      resetWorker();
      target.dispose();
    },
  };
}
export type Stream = ReturnType<typeof streamCity>;
