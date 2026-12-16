import type { Tile } from './packed';
import type { Tuning } from '../flight/tuning';

type Visible = { visible: boolean };
type Point = { x: number; z: number };
export type Phase = 'far'|'queued'|'building'|'uploading'|'near';

// One generation owns a job, including its asynchronous GPU fence.
export class Handoff<T extends Visible> {
  readonly far: Visible;
  near?: T;
  phase: Phase = 'far';
  generation = 0;
  constructor(far: Visible) { this.far = far; }

  queue() {
    this.phase = 'queued';
    return ++this.generation;
  }
  start() { this.phase = 'building'; return this.generation; }
  stage(id: number, mesh: T) {
    if (id !== this.generation || this.phase !== 'building') return false;
    mesh.visible = false;
    this.near = mesh;
    this.phase = 'uploading';
    return true;
  }
  ready(id: number) {
    if (id !== this.generation || this.phase !== 'uploading' || !this.near) return false;
    this.near.visible = true;
    this.far.visible = false;
    this.phase = 'near';
    return true;
  }
  cancel(id = this.generation) {
    if (id !== this.generation) return;
    this.far.visible = true;
    const old = this.near;
    if (old) old.visible = false;
    this.near = undefined;
    this.generation++;
    this.phase = 'far';
    return old;
  }
}

export function distance(tile: Tile,size: number,p: Point) {
  return Math.hypot(Math.max(0,Math.abs(p.x-(tile.i+0.5)*size)-size/2),
    Math.max(0,Math.abs(p.z-(tile.j+0.5)*size)-size/2));
}

// Project the tile centre onto the swept corridor. Always retain a radial
// disk for reversals, and score contact using approach speed along the bearing.
export function priority(tile: Tile,size: number,p: Point,v: Point,t: Tuning['streaming']) {
  const speed = Math.hypot(v.x,v.z);
  const x = (tile.i+0.5)*size-p.x, z = (tile.j+0.5)*size-p.z;
  const along = speed ? (x*v.x+z*v.z)/speed : 0;
  const lead = speed ? Math.max(0,Math.min(t.leadSeconds,t.maxLead/speed,along/speed)) : 0;
  const d = distance(tile,size,p);
  const corridor = Math.min(d,distance(tile,size,{x:p.x+v.x*lead,z:p.z+v.z*lead}));
  const closing = speed*along/Math.max(1,Math.hypot(x,z));
  return { corridor, time: d/Math.max(1,closing), d };
}
