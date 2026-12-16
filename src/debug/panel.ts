import GUI from 'lil-gui';
import { suitTuning } from '../suit/suitTuning';
import { poseNames } from '../suit/poses';

/** Adds a control per number/boolean/string and a folder per nested group. */
function addControls(gui: GUI, values: object): void {
  for (const [key, value] of Object.entries(values)) {
    if (key === 'forcePose') gui.add(suitTuning.animation, 'forcePose', ['Auto', ...poseNames]);
    else if (typeof value === 'object' && value !== null) {
      const child = gui.addFolder(key);
      if (key === 'poses' || values === suitTuning.animation.poses) child.close();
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
    if (object === suitTuning.bloom || object === suitTuning.animation ||
        Object.values(suitTuning.animation.poses).some(pose=>pose===object)) return;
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

  update(values: ReadoutValues, frameSeconds: number): void {
    this.frames++;
    this.elapsed += frameSeconds;
    if (this.elapsed >= FPS_WINDOW_SECONDS) {
      this.fps = this.frames / this.elapsed;
      this.frames = 0;
      this.elapsed = 0;
    }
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
