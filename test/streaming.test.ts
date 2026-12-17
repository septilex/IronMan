import { afterEach, expect, it, vi } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, Vector3, type WebGPURenderer } from 'three/webgpu';
import { manifest, bytes } from '../tools/map/fixture.mjs';
import { tuning } from '../src/flight/tuning';
import { Handoff, priority } from '../src/world/handoff';
import { streamCity } from '../src/world/stream';
import { packTile } from '../src/world/packed';
import type { Request } from '../src/world/near.worker';
import type { Island } from '../src/world/island';
import { makeRoute, percentile } from '../src/debug/route';
import { GameplayIntervals } from '../src/debug/frameTiming';

it('excludes startup and tab suspension while retaining a real 104 ms gameplay hitch',()=>{
  const clock=new GameplayIntervals();
  expect(clock.sample(5107,true)).toBe(0);
  clock.sample(5114,true);
  expect(clock.worst).toBe(7);
  clock.resetBoundary();
  clock.sample(12500,true);
  clock.sample(14000,false);
  clock.sample(18000,true);
  expect(clock.worst).toBe(7);
  clock.sample(18104,true);
  expect(clock.worst).toBe(104);
});

it('enables the replacement before hiding the old mesh in both directions',()=>{
  const changes:string[]=[];
  function target(name:string,initial:boolean) {
    let visible=initial;
    return {get visible(){return visible;},set visible(on:boolean){changes.push(name+' '+on);visible=on;}};
  }
  const state=new Handoff(target('far',true));
  const token=state.queue();
  state.start();
  state.stage(token,target('near',true));
  expect(state.far.visible).toBe(true);
  expect(state.ready(token)).toBe(true);
  state.cancel();
  expect(changes).toEqual(['near false','near true','far false','far true','near false']);
  expect(state.ready(token)).toBe(false);
});

it('uses time to contact, two seconds of lead and a hard 640 m cap',()=>{
  const tile={i:5,j:0,count:1,offset:0};
  const rank=(x:number)=>priority(tile,256,{x:0,z:128},{x,z:0},tuning.streaming);
  expect(rank(320).time).toBe(4);
  expect(rank(-320).time).toBeGreaterThan(rank(320).time);
  expect(rank(100).corridor).toBe(1080);
  expect(rank(500).corridor).toBe(640);
  expect(rank(-320).corridor).toBe(1280);
});

class FakeWorker {
  static latest:FakeWorker;
  requests:Request[]=[];
  constructor(){ FakeWorker.latest=this; }
  terminate=vi.fn();
  onmessage!:(event:unknown)=>void;
  onerror!:()=>void;
  postMessage(req:Request){this.requests.push(req);}
  answer(index=0) {
    const {token,tile,size,data,fail}=this.requests[index]!;
    const packed=fail ? undefined : packTile(new DataView(data),{...tile,offset:0},size,true);
    this.onmessage({data:{token,packed}});
  }
}

afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

function setup(count=1) {
  vi.stubGlobal('Worker',FakeWorker);
  const tiles=manifest.tiles.slice(1,1+count).map((t,i)=>({...t,i,j:0}));
  const far=tiles.map(()=>new Mesh());
  const group=new Group();
  const island={group,manifest,archive:bytes.buffer,far:new Map(tiles.map((t,i)=>[t,far[i]!])),
    decor:new Group(),materials:{near:new MeshBasicMaterial()},styles:{slice:()=>new Uint8Array(4)}};
  const fences:Array<()=>void>=[];
  const queue={onSubmittedWorkDone:()=>new Promise<void>(resolve=>fences.push(resolve))};
  const renderer={backend:{device:{queue}},render:vi.fn(),getRenderTarget:()=>null,setRenderTarget:vi.fn()};
  const stream=streamCity(island as unknown as Island,renderer as unknown as WebGPURenderer);
  const step=(x=0)=>stream.update(new Vector3(x,300,0),new Vector3());
  return {stream,step,far,group,fences,renderer};
}

it('keeps far visible throughout a delayed decode and upload, then retains near across the margin',async()=>{
  const {stream,step,far,group,fences}=setup();
  stream.simulate('slow');
  for(let i=0;i<300;i++) step();
  const worker=FakeWorker.latest;
  expect(worker.requests[0]!.delay).toBeGreaterThan(500);
  expect(worker.requests[0]!.data.byteLength).toBe(manifest.tiles[1]!.count*manifest.stride);
  expect(far[0]!.visible).toBe(true);
  worker.answer();
  step();
  expect(group.children[0]!.visible).toBe(false);
  expect(far[0]!.visible).toBe(true);
  fences[0]!();
  await Promise.resolve();
  expect(group.children[0]!.visible).toBe(true);
  expect(far[0]!.visible).toBe(false);
  step(-1000);
  expect(stream.stats.near).toBe(1);
  step(-1025);
  expect(far[0]!.visible).toBe(true);
  expect(group.children).toHaveLength(0);
  expect(stream.stats.holes).toBe(0);
  expect(stream.stats.bytes).toBe(0);
  stream.dispose();
});

it('ignores stale worker replies and late GPU acknowledgements after reversals',async()=>{
  const {stream,step,far,fences,group}=setup();
  step();
  const worker=FakeWorker.latest;
  step(2000);step();
  worker.answer(0);step();
  expect(group.children).toHaveLength(0);
  worker.answer(1);step();
  step(2000);step();
  fences[0]!();
  await Promise.resolve();
  expect(far[0]!.visible).toBe(true);
  expect(stream.stats.near).toBe(0);
  worker.answer(2);step();
  fences[1]!();
  await Promise.resolve();
  expect(stream.stats.near).toBe(1);
  expect(stream.stats.holes).toBe(0);
  stream.dispose();
  expect(far[0]!.visible).toBe(true);
});

it.each(['failed','crash','gpu','timeout'])('holds complete coverage on %s and recovers',async mode=>{
  let now=10;
  vi.spyOn(performance,'now').mockImplementation(()=>now);
  const {stream,step,far,fences,renderer}=setup();
  if(mode==='failed') stream.simulate('failed');
  step();
  const worker=FakeWorker.latest;
  if(mode==='crash') worker.onerror();
  else if(mode==='timeout') now+=4100;
  else {
    if(mode==='gpu') renderer.render.mockImplementationOnce(()=>{throw Error('upload');});
    worker.answer();
  }
  step();
  expect(stream.stats.failures).toBe(1);
  for(let i=0;i<50;i++){step();expect(far[0]!.visible).toBe(true);}
  stream.simulate('normal');
  now+=501;step();
  FakeWorker.latest.answer();step();
  fences[0]!();
  await Promise.resolve();
  expect(stream.stats.near).toBe(1);
  expect(stream.stats.holes).toBe(0);
  stream.dispose();
});

it('caps per-frame uploads and keeps deferred tiles visible',()=>{
  const {stream,step,renderer,far}=setup(4);
  step();
  FakeWorker.latest.requests.forEach((_,i)=>FakeWorker.latest.answer(i));
  step();
  expect(renderer.render.mock.calls.length).toBeGreaterThan(0);
  expect(renderer.render.mock.calls.length).toBeLessThanOrEqual(tuning.streaming.uploadsPerFrame);
  expect(stream.stats.maxUploaded).toBeLessThanOrEqual(tuning.streaming.uploadBytes);
  expect(far.every(m=>m.visible)).toBe(true);
  stream.dispose();
});

it('covers both tips and returns to the roof, reporting nearest-rank percentiles',()=>{
  const route=makeRoute();
  expect(route.getPointAt(0).distanceTo(route.getPointAt(1))).toBeLessThan(0.01);
  const z=route.getSpacedPoints(500).map(p=>p.z);
  expect(Math.min(...z)).toBeLessThan(manifest.north[1]);
  expect(Math.max(...z)).toBeGreaterThan(manifest.south[1]);
  expect(percentile([40,10,20,30],0.75)).toBe(30);
});
