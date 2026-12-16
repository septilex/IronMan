import { Quaternion, Vector3 } from 'three/webgpu';

export type FlightMode = 'Grounded' | 'Takeoff' | 'Hover' | 'Flight' | 'Landing' | 'Impact';

/**
 * Everything the simulation knows about the suit. Treat as immutable: each tick makes a new one.
 * Body axes: +X right, +Y head, -Z nose.
 */
export interface SuitState {
  mode: FlightMode;
  /** Seconds since entering `mode`. */
  modeTime: number;
  /** Centre of the capsule, metres. */
  position: Vector3;
  /** m/s */
  velocity: Vector3;
  orientation: Quaternion;
  /** rad/s about the body axes, not counting auto-bank. */
  angularVelocity: Vector3;
  /** Auto-bank included in `orientation`, radians about body Z. Zero outside Flight. */
  bank: number;
  /** Unit world direction the player points at: the reticle in Flight, else the look direction. */
  aim: Vector3;
  /** The reticle rides on the nose: set by the arrow keys, cleared by mouse, Space or C. */
  aimOnNose: boolean;
}

export const SUIT_HEIGHT = 2;
export const SUIT_RADIUS = 0.35;

/** A suit standing still with its feet at the given point, facing -Z. */
export function createSuitState(feet: Vector3): SuitState {
  return {
    mode: 'Grounded',
    modeTime: 0,
    position: new Vector3(feet.x, feet.y + SUIT_HEIGHT / 2, feet.z),
    velocity: new Vector3(),
    orientation: new Quaternion(),
    angularVelocity: new Vector3(),
    bank: 0,
    aim: new Vector3(0, 0, -1),
    aimOnNose: false,
  };
}

/** Height of the feet above the ground plane when upright, metres. */
export function altitudeOf(suit: SuitState): number {
  return suit.position.y - SUIT_HEIGHT / 2;
}
