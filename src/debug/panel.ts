import GUI from 'lil-gui';

/** Adds a control per number/boolean/string and a folder per nested group. */
function addControls(gui: GUI, values: object): void {
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === 'object' && value !== null) addControls(gui.addFolder(key), value);
    else gui.add(values as Record<string, unknown>, key);
  }
}

export function createTuningPanel(tuning: object, physicsVersion: number): GUI {
  const gui = new GUI({ title: 'Tuning' });
  gui.add({ physicsVersion }, 'physicsVersion').name('PHYSICS_VERSION').disable();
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
    ].join('\n');
  }
}
