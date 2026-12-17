import { CatmullRomCurve3, Quaternion, Vector3, type WebGPURenderer } from 'three/webgpu';
import { TICK_DT } from '../core/loop';
import type { CollisionWorld } from '../flight/collision';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';
import type { Stream } from '../world/stream';
import { spawnTower } from '../world/testWorld';
import type { FrameTiming } from './frameTiming';

export const heapMiB = () => ((performance as Performance & { memory?: {usedJSHeapSize:number} })
  .memory?.usedJSHeapSize ?? 0)/2**20;

export function makeRoute() {
  const {x,z,height} = spawnTower;
  // World-space waypoints, including waterfront dives and tight reversals
  // beyond each tip. Arc-length parameterization maintains boost speed.
  const points = [
    [x,height+1,z],[x,490,z],[x-140,530,z+320],[-1150,530,2000],[-1900,450,3650],
    [-2650,520,5450],[-3266,505,7185],[-3380,130,7580],[-3510,80,7710],
    [-3600,135,7540],[-3590,480,6870],[-2900,520,4000],[-1600,610,1000],
    [0,1400,-1500],[1470,590,-4640],[2720,380,-7600],[3570,380,-10500],
    [4051,360,-12566],[4200,90,-12960],[4340,65,-13040],[4440,140,-12800],
    [4510,360,-11900],[2900,460,-7850],[1800,650,-3700],[400,550,-600],
    [x,490,z],[x,height+1,z],
  ];
  const curve = new CatmullRomCurve3(points.map(([a,b,c])=>new Vector3(a,b,c)));
  curve.arcLengthDivisions = 8192;
  return curve;
}

const nose = new Vector3(0,0,-1);
const reportKey = 'island.route.v1';
const round = (x: number) => Math.round(x*100)/100;
export function percentile(array: number[],p: number) {
  const sorted = array.slice().sort((a,b)=>a-b);
  return sorted[Math.ceil(sorted.length*p)-1] ?? NaN;
}

// Scripted map test only. The controller and camera settings remain untouched.
// Keep running the real swept capsule against each segment of the prescribed path.
export class Route {
  readonly curve = makeRoute();
  readonly length = this.curve.getLength();
  readonly frames: number[] = [];
  readonly label = document.createElement('pre');
  private metres=0;
  private elapsed=0;
  private calls=0;
  private triangles=0;
  private heap=0;
  private gpu=0;
  private tracked=0;
  private contact=0;
  private stop=false;
  private hidden=false;
  private run: number;
  private readonly single = new URLSearchParams(location.search).has('single');
  private worst=0;
  private at=0;
  private slow=0;
  private peakNear=0;
  private peakQueries=0;
  private previousSecond=-1;
  private lastReplies=0;
  private readonly preceding={distance:0,streamMs:0,drawMs:0,queryMs:0,attachMs:0,uploads:0,bytes:0,replies:0};
  private worstTrace?: object;
  private readonly spikes:object[]=[];
  private readonly overBudget={withUpload:0,callbackOver33:0,drawOver33:0,queryOver33:0,heapDrop:0,pendingGPU:0};

  constructor(run: number) {
    this.run=run;
    this.label.style.cssText='position:fixed;top:6px;left:26%;padding:8px 12px;color:white;background:#102130;white-space:pre-wrap;max-width:68vw';
    document.body.append(this.label);
    if (this.single || run===1) sessionStorage.removeItem(reportKey);
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) this.hidden=true; });
  }

  tick(previous: SuitState,world: CollisionWorld) {
    if (this.stop || this.metres>=this.length) return previous;
    this.metres=Math.min(this.length,this.metres+320*TICK_DT);
    const position = this.curve.getPointAt(this.metres/this.length);
    const velocity = position.clone().sub(previous.position).divideScalar(TICK_DT);
    const aim = velocity.clone().normalize();
    const orientation = new Quaternion().setFromUnitVectors(nose,aim);
    const state: SuitState = { ...previous,mode:'Flight',velocity,orientation,aim,
      modeTime:this.metres/320,boost:{held:true,age:this.metres/320} };
    world.landingHeight(previous.position,tuning.landing);
    const hit=world.move(state,tuning,TICK_DT);
    if (hit.position.distanceToSquared(position)>1e-6) this.contact++;
    return { ...state,position };
  }

  frame(seconds: number,renderer: WebGPURenderer,stream: Stream,startup: string,query: number,
        timing: FrameTiming,streamMs:number,drawMs:number) {
    if (this.stop) return;
    const {render,memory}=renderer.info;
    const {stats}=stream;
    const ms=seconds*1000;
    // A missed refresh follows the PREVIOUS callback. Do not charge the
    // catch-up ticks after the gap for causing it.
    if (ms>this.worst || ms>33) {
      const sample={frame:this.frames.length+1,ms:round(ms),...timing.previous,...this.preceding};
      if (ms>this.worst) this.worstTrace=sample;
      if (ms>33) {
        // Keep the event payload below the browser's beacon quota even on
        // slow hardware. Count every interval, retaining the worst separately.
        if (this.spikes.length<48) this.spikes.push(sample);
        const totals=this.overBudget;
        if (sample.uploads) totals.withUpload++;
        if (sample.callbackMs>33) totals.callbackOver33++;
        if (sample.drawMs>33) totals.drawOver33++;
        if (sample.queryMs>33) totals.queryOver33++;
        if (sample.heapDelta < -1) totals.heapDrop++;
        if (sample.pending) totals.pendingGPU++;
      }
    }
    const p=this.preceding;
    p.distance=this.metres;
    p.streamMs=streamMs;
    p.drawMs=drawMs;
    p.queryMs=query;
    p.attachMs=stats.attachMs;
    p.uploads=stats.attached;
    p.bytes=stats.uploaded;
    p.replies=stats.replies-this.lastReplies;
    this.lastReplies=stats.replies;
    if (!seconds) return;
    this.frames.push(seconds*1000);
    this.elapsed+=seconds;
    if (seconds*1000>this.worst) { this.worst=seconds*1000; this.at=this.metres; }
    if (seconds*1000>33) this.slow++;
    this.peakQueries=Math.max(this.peakQueries,query);
    this.calls=Math.max(this.calls,render.drawCalls);
    this.triangles=Math.max(this.triangles,render.triangles);
    const heap=heapMiB(),gpu=memory.total/2**20;
    this.heap=Math.max(this.heap,heap);
    this.gpu=Math.max(this.gpu,gpu);
    this.tracked=Math.max(this.tracked,heap+gpu);
    this.peakNear=Math.max(this.peakNear,stats.bytes/2**20);
    if (Math.floor(this.elapsed)!==this.previousSecond) {
      this.previousSecond=Math.floor(this.elapsed);
      this.label.textContent=(this.single?"keep this window in front, don't touch the PC\n":"Manhattan · pass "+this.run+" / 3    ")+Math.floor(this.metres)+' / '+Math.ceil(this.length)+
        ' m    '+this.slow+' frames > 33 ms    peak '+round(this.worst)+' ms';
    }
    if (this.metres<this.length) return;
    this.stop=true;
    const result={
      pass:this.run, startup, hidden:this.hidden, contacts:this.contact, metres:round(this.length),
      size:[renderer.domElement.width,renderer.domElement.height],frames:this.frames.length,
      fps:round(this.frames.length/this.elapsed),worst:round(this.worst),at:round(this.at),over33:this.slow,
      p99:round(percentile(this.frames,0.99)),tileCount:stats.times.length,
      tile95:round(percentile(stats.times,0.95)),minimum:round(stats.closest),late:stats.late,
      holes:stats.holes,failures:stats.failures,peakCalls:this.calls,peakTris:this.triangles,
      peakHeap:round(this.heap),gpu:round(this.gpu),heapPlusGPU:round(this.tracked),nearMiB:round(this.peakNear),
      attachMs:round(stats.maxAttachMs),uploaded:stats.maxUploaded,queryMax:round(this.peakQueries),
      worstTrace:this.worstTrace,spikes:this.spikes,overBudget:this.overBudget,
    };
    const all=JSON.parse(sessionStorage.getItem(reportKey) ?? '[]');
    all.push(result);
    sessionStorage.setItem(reportKey,JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('route-result',{detail:result}));
    this.label.textContent=JSON.stringify(all);
    if (!this.single && this.run<3 && !this.hidden) {
      const url=new URL(location.href);
      url.searchParams.set('route',String(this.run+1));
      location.replace(url);
    }
  }
}
