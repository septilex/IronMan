import { heapMiB } from './route';

// Never carry a timestamp across a loading or visibility boundary.
export class GameplayIntervals {
  private previous?: number;
  worst = 0;
  resetBoundary() { this.previous=undefined; }
  sample(time: number,visible: boolean) {
    const delta=visible && this.previous!==undefined ? time-this.previous : 0;
    this.previous=visible ? time : undefined;
    this.worst=Math.max(this.worst,delta);
    return delta;
  }
}

export class FrameTiming {
  readonly intervals = new GameplayIntervals();
  private cpu = 0;
  private heap = 0;
  private readonly line = document.createElement('div');
  private readonly observer?: PerformanceObserver;
  private longTask = 0;
  private frame = 0;
  private previousStart = 0;
  private completed = 0;
  private lastFenceMs=0;
  readonly previous={ callbackMs:0, callbackGap:0, heapDelta:0, pending:0, lastFenceMs:0, longTask:0 };
  private readonly fence?: ()=>Promise<void>;
  constructor(fence?: ()=>Promise<void>) {
    this.fence=fence;
    this.line.style.cssText='position:fixed;bottom:8px;right:8px;background:#102130dd;color:white;font:12px monospace;padding:6px';
    document.body.append(this.line);
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      this.observer = new PerformanceObserver(list=>{
        for (const entry of list.getEntries()) this.longTask=Math.max(entry.duration,this.longTask);
      });
      this.observer.observe({type:'longtask'});
    }
    document.addEventListener('visibilitychange',()=>this.intervals.resetBoundary());
  }
  measure(time: number,callback: (time: number)=>void) {
    const start=performance.now();
    const worst=this.intervals.worst;
    const delta=this.intervals.sample(time,!document.hidden);
    const heap=heapMiB();
    if (this.fence) {
      const p=this.previous;
      p.callbackMs=this.cpu;
      p.callbackGap=start-this.previousStart;
      p.heapDelta=heap-this.heap;
      p.pending=this.frame-this.completed;
      p.lastFenceMs=this.lastFenceMs;
      p.longTask=this.longTask;
    }
    if (delta>worst) {
      const diagnostic=this.fence ? ' · callback gap '+(start-this.previousStart).toFixed(1)+
        ' ms · pending GPU callbacks '+(this.frame-this.completed) : '';
      this.line.textContent='Worst '+delta.toFixed(1)+' ms at frame '+this.frame+' · prior JS '+this.cpu.toFixed(1)+
        ' ms · heap Δ '+(heap-this.heap).toFixed(1)+' MiB · longest task '+this.longTask.toFixed(0)+' ms'+diagnostic;
    }
    this.heap=heap;
    this.previousStart=start;
    callback(time);
    this.cpu=performance.now()-start;
    const sequence=++this.frame;
    if (this.fence) {
      const submitted=performance.now();
      void this.fence().then(()=>{
        this.completed=Math.max(this.completed,sequence);
        this.lastFenceMs=performance.now()-submitted;
      },()=>{});
    }
  }
}
