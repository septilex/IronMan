import { Quaternion, Vector3 } from 'three/webgpu';

export type FlightMode = 'Grounded' | 'Takeoff' | 'Hover' | 'Flight' | 'Landing' | 'Impact';

export type Manoeuvre =
  | { kind: 'roll'; tick: number; direction: number; angle: number }
  | { kind: 'reverse'; tick: number; travel: Quaternion; from: Quaternion; velocity: Vector3 }
  | { kind: 'stop'; tick: number; from: Quaternion; velocity: Vector3; heading: Quaternion };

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
  /** The reticle rides on the nose: set by A and D, cleared by mouse, Space or C. */
  aimOnNose: boolean;
  manoeuvre: Manoeuvre | null;
  rollTap: { direction: number; time: number } | null;
  /** Keep a held flight brake from becoming reverse thrust on entry to Hover. */
  brakeTime: number;
  /** Age of the last Boost start, in simulation seconds. */
  boost: { held: boolean; age: number } | null;
  /** Speed into the surface at the last touchdown. Null in the air. `modeTime` is its age. */
  touchdown: { speed: number } | null;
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
    manoeuvre: null,
    rollTap: null,
    brakeTime: 0,
    boost: null,
    touchdown: null,
  };
}

/** Height of the feet above the ground plane when upright, metres. */
export function altitudeOf(suit: SuitState): number {
  return suit.position.y - SUIT_HEIGHT / 2;
}
