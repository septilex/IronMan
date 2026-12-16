import { Quaternion, Vector3 } from 'three/webgpu';

export type FlightState = 'Grounded' | 'Takeoff' | 'Hover' | 'Flight' | 'Landing' | 'Impact';

/** Everything the simulation knows about the suit. Body axes: +Y head, -Z nose. */
export interface SuitState {
  mode: FlightState;
  /** Centre of the capsule, metres. */
  position: Vector3;
  /** m/s */
  velocity: Vector3;
  orientation: Quaternion;
}

export const SUIT_HEIGHT = 2;
export const SUIT_RADIUS = 0.35;

/** A suit standing still with its feet at the given point, facing -Z. */
export function createSuitState(feet: Vector3): SuitState {
  return {
    mode: 'Grounded',
    position: new Vector3(feet.x, feet.y + SUIT_HEIGHT / 2, feet.z),
    velocity: new Vector3(),
    orientation: new Quaternion(),
  };
}

export function copySuitState(from: SuitState, to: SuitState): void {
  to.mode = from.mode;
  to.position.copy(from.position);
  to.velocity.copy(from.velocity);
  to.orientation.copy(from.orientation);
}

/** Height of the feet above the ground plane when upright, metres. */
export function altitudeOf(suit: SuitState): number {
  return suit.position.y - SUIT_HEIGHT / 2;
}
