import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu';
import { steeringFrame } from '../flight/controller';
import { blend, WORLD_UP } from '../flight/math';
import type { SuitState } from '../flight/state';
import type { Tuning } from '../flight/tuning';

/** Lowest the camera may go, so looking up from the ground doesn't put it under the floor. */
const MIN_HEIGHT = 0.5;

/** The view this state calls for: along the nose in Flight, along the aim otherwise. */
function viewFor(suit: SuitState): Quaternion {
  if (suit.mode === 'Flight') return steeringFrame(suit);
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().lookAt(new Vector3(), suit.aim, WORLD_UP),
  );
}

/** Temporary chase camera, just enough to fly with. Replaced by the real follow rig in M3. */
export class ChaseRig {
  private view: Quaternion;
  private previousView: Quaternion;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly tuning: Tuning['camera'],
    suit: SuitState,
  ) {
    this.view = viewFor(suit);
    this.previousView = this.view;
  }

  tick(suit: SuitState, dt: number): void {
    this.previousView = this.view;
    this.view = this.view.clone().slerp(viewFor(suit), blend(this.tuning.response, dt));
  }

  render(target: Vector3, alpha: number): void {
    const { position, quaternion } = this.camera;
    quaternion.slerpQuaternions(this.previousView, this.view, alpha);
    position
      .set(0, this.tuning.height, this.tuning.distance)
      .applyQuaternion(quaternion)
      .add(target);
    position.y = Math.max(position.y, MIN_HEIGHT);
    this.camera.updateMatrixWorld();
  }
}
