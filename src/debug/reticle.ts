import { Vector3, type PerspectiveCamera } from 'three/webgpu';

/** Far enough that the marker shows a direction rather than a nearby point. */
const PROJECT_DISTANCE = 1000;

/** Moves a screen marker to where a world direction points. Placeholder, not the real HUD. */
export class Reticle {
  private readonly point = new Vector3();

  constructor(private readonly element: HTMLElement) {}

  update(camera: PerspectiveCamera, direction: Vector3, visible: boolean): void {
    this.point.copy(camera.position).addScaledVector(direction, PROJECT_DISTANCE).project(camera);
    const inFront = this.point.z < 1;
    this.element.hidden = !visible || !inFront;
    const x = ((this.point.x + 1) / 2) * window.innerWidth;
    const y = ((1 - this.point.y) / 2) * window.innerHeight;
    this.element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  }
}
