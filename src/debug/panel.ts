import GUI from 'lil-gui';
import { suitTuning } from '../suit/suitTuning';
import { poseNames } from '../suit/poses';
import { seasonLook, skyPresets } from '../flight/tuning';

/** Adds a control per number/boolean/string and a folder per nested group. */
function addControls(gui: GUI, values: object): void {
  const { animation } = suitTuning;
  const isLimit = Object.values(animation.limits).some(limit => values === limit);
  for (const [key, value] of Object.entries(values)) {
    if (key === 'forcePose') gui.add(suitTuning.animation, 'forcePose',
      ['Auto', ...poseNames, 'moving backward', 'moving right', 'moving left']);
    else if (key === 'preset') gui.add(values as Record<string, string>, key, Object.keys(skyPresets)).name('time of day');
    else if (key === 'tier') gui.add(values as Record<string, string>, key, ['auto', 'low', 'medium', 'high', 'ultra']).name('graphics tier');
    else if (key === 'season') gui.add(values as Record<string, string>, key, Object.keys(seasonLook));
    else if(key==='quality') gui.add(values as Record<string,number>,key,1,3,1);
    else if (isLimit) gui.add(values as Record<string, number>, key, 0, 180);
    else if (values === animation.poles && key === 'influence') gui.add(animation.poles, key, 0, 1);
    else if (typeof value === 'object' && value !== null) {
      const child = gui.addFolder(key);
      if (key==='midtown'||'quality' in value||Object.values(suitTuning.poses).some(pose => pose === values) ||
          key === 'camera' || key === 'poses' || key === 'limits' || key === 'poles' ||
          values === suitTuning.animation.poses) child.close();
      if (values === animation.poses && key === 'Hover') child.title('Moving hover');
      addControls(child, value);
    }
    else if (typeof value === 'string' && value.startsWith('#')) gui.addColor(values as Record<string, string>, key);
    else gui.add(values as Record<string, unknown>, key);
  }
}

export function createTuningPanel(tuning: object, physicsVersion: number, rebuildSuit: (group: object) => void): GUI {
  const gui = new GUI({ title: 'Tuning' });
  gui.add({ physicsVersion }, 'physicsVersion').name('PHYSICS_VERSION').disable();
  const suit = gui.addFolder('suit').close();
  addControls(suit, suitTuning);
  suit.onFinishChange(({object}) => {
    const { animation, camera } = suitTuning;
    for (const pose of Object.values(suitTuning.poses)) {
      if (object === pose || Object.values(pose).some(value => value === object)) return;
    }
    if (object === camera || Object.values(camera).some(value => value === object)) return;
    if (object === suitTuning.bloom || object === animation || object === animation.poles ||
        Object.values(animation.limits).some(limit=>limit===object) ||
        Object.values(animation.poses).some(pose=>pose===object)) return;
    rebuildSuit(object);
  });
  addControls(gui, tuning);
  return gui;
}

export interface ReadoutValues {
  state: string;
  speed: number;
  altitude: number;
  backend: string;
  drawCalls: number;
  triangles: number;
  suitStats: { triangles: number; drawCalls: number };
  layers: string;
}

const FPS_WINDOW_SECONDS = 0.5;

export class Readout {
  private frames = 0;
  private elapsed = 0;
  private fps = 0;

  constructor(private readonly element: HTMLElement) {}

  private next=0;
  due(frameSeconds:number): boolean {
    this.frames++;
    this.elapsed += frameSeconds;
    if (this.elapsed >= FPS_WINDOW_SECONDS) {
      this.fps = this.frames / this.elapsed;
      this.frames = 0;
      this.elapsed = 0;
    }
    const now=performance.now();
    if (now<this.next) return false;
    this.next=now+100;
    return true;
  }

  update(values: ReadoutValues): void {
    this.element.textContent = [
      `state    ${values.state}`,
      `speed    ${values.speed.toFixed(1)} m/s`,
      `altitude ${values.altitude.toFixed(1)} m`,
      `fps      ${this.fps.toFixed(0)}`,
      `renderer ${values.backend}`,
      `draws    ${values.drawCalls}`,
      `tris     ${values.triangles.toLocaleString('en-US')}`,
      `suit     ${values.suitStats.drawCalls} draws / ${values.suitStats.triangles.toLocaleString('en-US')} tris`,
      `layers   ${values.layers}`,
    ].join('\n');
  }
}
