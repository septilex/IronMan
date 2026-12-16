import { Vector3 } from 'three/webgpu';
import type { InputState } from '../core/input';
import type { CollisionWorld } from '../flight/collision';
import { createSuitState, type SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';

// The controller performs a landing probe and movement query per tick.
// Measure only these two entry points, never the controller or render time.
export function timedQueries(world: CollisionWorld) {
  let total = 0;
  const measured: CollisionWorld = {
    ...world,
    landingHeight(position,landing) {
      const start = performance.now();
      const result = world.landingHeight(position,landing);
      total = performance.now()-start;
      return result;
    },
    move(state,settings,dt) {
      const start = performance.now();
      const result = world.move(state,settings,dt);
      total += performance.now()-start;
      return result;
    }
  };
  return { measured, get ms() { return total; } };
}

export function midtownStart() {
  const suit = createSuitState(new Vector3(-100,269,0));
  suit.mode = 'Flight';
  suit.aim.set(-0.484,0,0.875).normalize();
  suit.velocity.copy(suit.aim).multiplyScalar(tuning.speed.boost);
  suit.orientation.setFromUnitVectors(new Vector3(0,0,-1),suit.aim);
  return suit;
}

export class CollisionRun {
  readonly boost: InputState = { held: new Set(['KeyW','KeyB']), pressed: new Set(), mouseDx: 0, mouseDy: 0 };
  private readonly ticks: number[] = [];
  private readonly frames: number[] = [];
  private stopped = false;
  private interrupted = false;

  get running() { return this.ticks.length < 600 && !this.interrupted; }

  tick(ms: number, suit: SuitState) {
    if (!this.running) return;
    if (Math.abs(suit.velocity.length()-320)>0.01 || suit.mode !== 'Flight') this.interrupted = true;
    this.ticks.push(ms);
  }

  frame(seconds: number, canvas: HTMLCanvasElement, startup: string) {
    if (this.stopped) return;
    if (document.hidden) this.interrupted = true;
    if (seconds > 0) this.frames.push(seconds*1000);
    if (this.running) return;
    this.stopped = true;
    const average = (values: number[]) => values.reduce((a,b) => a+b,0)/values.length;
    const sorted = this.ticks.slice().sort((a,b) => a-b);
    const result = document.createElement('pre');
    result.style.cssText = 'position:fixed;top:0;left:30%;background:#102030;color:white;padding:12px';
    result.textContent = [
      this.interrupted ? 'INVALID RUN' : 'MIDTOWN 320 m/s',
      canvas.width + ' × ' + canvas.height + ' | ' + startup,
      this.ticks.length+' ticks | '+this.frames.length+' intervals',
      'Collision mean/p95/max ms ' + [average(sorted), sorted[Math.floor(sorted.length*0.95)] ?? 0,
        Math.max(...sorted)].map(n => n.toFixed(4)).join(' / '),
      'FPS '+(1000/average(this.frames)).toFixed(1)+' | worst ms '+Math.max(...this.frames).toFixed(2)+
        ' | over 33 ms '+this.frames.filter(t => t > 33).length
    ].join('\n');
    document.body.append(result);
  }
}
