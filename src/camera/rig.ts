import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { InputState } from '../core/input';

const RADIANS_PER_PIXEL = 0.0025;
const START_DISTANCE = 8;
const MIN_DISTANCE = 4;
const MAX_DISTANCE = 1500;
const ZOOM_PER_WHEEL_PIXEL = 0.002;
const MIN_PITCH = 0.05;
const MAX_PITCH = 1.4;

/**
 * Temporary mouse-orbit camera (scroll to zoom), only so the M1 world can be looked around.
 * Replaced by the real follow rig in M3.
 */
export class OrbitRig {
  private yaw = 0;
  private pitch = 0.3;
  private distance = START_DISTANCE;
  private previousYaw = this.yaw;
  private previousPitch = this.pitch;
  private readonly offset = new Vector3();

  constructor(
    private readonly camera: PerspectiveCamera,
    canvas: HTMLElement,
  ) {
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
  }

  tick(input: InputState): void {
    this.previousYaw = this.yaw;
    this.previousPitch = this.pitch;
    this.yaw -= input.mouseDx * RADIANS_PER_PIXEL;
    this.pitch = MathUtils.clamp(
      this.pitch + input.mouseDy * RADIANS_PER_PIXEL,
      MIN_PITCH,
      MAX_PITCH,
    );
  }

  render(target: Vector3, alpha: number): void {
    const yaw = MathUtils.lerp(this.previousYaw, this.yaw, alpha);
    const pitch = MathUtils.lerp(this.previousPitch, this.pitch, alpha);
    this.offset.setFromSphericalCoords(this.distance, Math.PI / 2 - pitch, yaw);
    this.camera.position.copy(target).add(this.offset);
    this.camera.lookAt(target);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    this.distance = MathUtils.clamp(
      this.distance * Math.exp(e.deltaY * ZOOM_PER_WHEEL_PIXEL),
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
  };
}
