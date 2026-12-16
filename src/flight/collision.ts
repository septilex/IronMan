import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';
import { BUILDINGS, type BoxSpec } from '../world/testWorld';
import { WORLD_UP } from './math';
import { SUIT_HEIGHT, SUIT_RADIUS, type SuitState } from './state';
import type { Tuning } from './tuning';

const HALF_HEIGHT = SUIT_HEIGHT / 2;
const DOWN = new Vector3(0, -1, 0);
const UPRIGHT = new Quaternion();
const ready = RAPIER.init();
type Solid = BoxSpec & { rotation?: Quaternion; id?: number };
export interface Registration {
  expectedBoxes: number;
  expectedIds: ReadonlySet<number>;
  yieldBatch: (done: number, total: number) => Promise<void>;
}

function walkable(normal: RAPIER.Vector, maxSlope: number): boolean {
  return normal.y >= Math.cos(MathUtils.degToRad(maxSlope));
}

/** Only the inward component counts as impact speed. Keep the tangential velocity. */
export function contactVelocity(velocity: Vector3, normal: Vector3, impact: Tuning['impact']) {
  const inward = Math.max(0, -velocity.dot(normal));
  const hard = inward >= impact.threshold;
  const impulse = inward * (hard ? 1 + impact.restitution : 1);
  return { hard, velocity: velocity.clone().addScaledVector(normal, impulse) };
}

/** Rapier supplies queries and grounded movement. It never integrates flight. */
export async function createCollisionWorld(
  tuning: Tuning,
  buildings: Iterable<Solid> = BUILDINGS,
  registration?: Registration,
) {
  await ready;
  const world = new RAPIER.World(new Vector3());
  world.createCollider(new RAPIER.ColliderDesc(new RAPIER.HalfSpace(WORLD_UP)));
  const handles = new Float64Array(registration?.expectedBoxes ?? 0);
  const ids = new Set<number>();
  let count = 0, batch = 0, started = performance.now();
  try {
    for (const { x, z, width, height, depth, rotation = UPRIGHT, id } of buildings) {
      const box = world.createCollider(
        RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
          .setTranslation(x, height / 2, z)
          .setRotation(rotation),
      );
      if (registration) {
        if (!box.isValid()) throw Error('Rapier rejected box ' + id);
        handles[count] = box.handle;
        if (id !== undefined) ids.add(id);
        if (++batch >= 1024 || performance.now()-started >= 5) {
          await registration.yieldBatch(count+1,registration.expectedBoxes);
          batch = 0;
          started = performance.now();
        }
      }
      count++;
    }
    if (registration) {
      if (count !== registration.expectedBoxes || ids.size !== registration.expectedIds.size ||
          world.colliders.len() !== count + 1) throw Error('Incomplete collision inventory');
      for (const id of registration.expectedIds)
        if (!ids.has(id)) throw Error('Missing building collider ' + id);
      await registration.yieldBatch(count,count);
    }
  } catch (error) {
    world.free();
    throw error;
  }

  // Keep the gameplay capsule upright so rolls and hover lean can't rotate it into a wall.
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const capsule = new RAPIER.Capsule(HALF_HEIGHT - SUIT_RADIUS, SUIT_RADIUS);
  const collider = world.createCollider(new RAPIER.ColliderDesc(capsule), body);
  const walker = world.createCharacterController(tuning.collision.skin);
  const indexStart = performance.now();
  world.updateSceneQueries();
  const indexMs = performance.now() - indexStart;

  function place(position: Vector3): void {
    body.setTranslation(position, true);
    world.propagateModifiedBodyPositionsToColliders();
  }

  /** Vertical clearance below the feet. Reject the first surface if it is too steep. */
  function landingHeight(position: Vector3, landing: Tuning['landing']): number {
    const hit = world.castRayAndGetNormal(
      new RAPIER.Ray(position, DOWN), HALF_HEIGHT + landing.startHeight, true,
      undefined, undefined, collider,
    );
    if (!hit || !walkable(hit.normal, landing.maxSlope)) return Infinity;
    // On a slope the rounded foot touches uphill of the centre ray.
    const rise = SUIT_RADIUS * (1 / hit.normal.y - 1);
    return Math.max(0, hit.toi - HALF_HEIGHT - rise);
  }

  function walk(suit: SuitState, t: Tuning, dt: number): SuitState {
    // The visible feet rest exactly on the roof. Give the controller its skin for the
    // movement query so a horizontal sweep doesn't snag on that same roof.
    place(suit.position.clone().addScaledVector(WORLD_UP, t.collision.skin));
    walker.setOffset(t.collision.skin);
    walker.setMaxSlopeClimbAngle(MathUtils.degToRad(t.landing.maxSlope));
    walker.computeColliderMovement(collider, suit.velocity.clone().multiplyScalar(dt));
    const delta = new Vector3().copy(walker.computedMovement());
    const position = suit.position.clone().add(delta);
    const velocity = delta.divideScalar(dt);
    if (landingHeight(position, t.landing) > t.collision.skin) {
      return { ...suit, position, velocity, mode: 'Hover', modeTime: 0 };
    }
    return { ...suit, position, velocity };
  }

  /** Unit direction makes Rapier's time of impact a distance in metres. */
  function sweep(position: Vector3, displacement: Vector3, skin: number) {
    const distance = displacement.length();
    if (distance === 0) return { position: position.clone(), normal: null };
    const direction = displacement.clone().normalize();
    const hit = world.castShape(
      position, UPRIGHT, direction, capsule, distance, false, undefined, undefined, collider,
    );
    if (!hit) return { position: position.clone().add(displacement), normal: null };
    const travel = Math.max(0, hit.toi - skin);
    return {
      position: position.clone().addScaledVector(direction, travel),
      normal: new Vector3().copy(hit.normal1).normalize(),
    };
  }

  /** Feet first onto a gentle surface: stand on it, keeping some speed along it. */
  function touchDown(suit: SuitState, contact: Vector3, normal: Vector3, t: Tuning): SuitState | null {
    const { skin } = t.collision;
    const { maxSlope, hardSpeed, maxDiveSpeed, maxDiveSlide, keepSpeed } = t.landing;
    if (!walkable(normal, maxSlope)) return null;
    const speed = -suit.velocity.dot(normal);
    const along = suit.velocity.clone().addScaledVector(normal, speed).setY(0);
    // Skimming the ground in Flight still slides. Only a real dive lands.
    const dive = suit.mode === 'Flight' && speed >= hardSpeed && speed <= maxDiveSpeed &&
      along.length() <= maxDiveSlide;
    if (!dive && suit.mode !== 'Landing' && !(suit.mode === 'Hover' && speed > 0)) return null;
    const gap = landingHeight(contact, t.landing);
    if (gap > skin * 2) return null;
    return {
      ...suit, position: contact.clone().setY(contact.y - gap), velocity: along.clampLength(0, keepSpeed),
      mode: 'Grounded', modeTime: 0, bank: 0, aimOnNose: false, touchdown: { speed },
    };
  }

  function airborne(suit: SuitState, t: Tuning, dt: number): SuitState {
    const { skin } = t.collision;
    const delta = suit.velocity.clone().multiplyScalar(dt);
    let { position, normal } = sweep(suit.position, delta, skin);
    if (!normal) return { ...suit, position };
    const landed = touchDown(suit, position, normal, t);
    if (landed) return landed;
    let { hard, velocity } = contactVelocity(suit.velocity, normal, t.impact);

    // When already touching a wall, held input may push back into it every tick.
    // Sweep the tangent from rest at that contact, stopping at any new obstacle.
    if (!hard && position.equals(suit.position)) {
      const slide = sweep(position, velocity.clone().multiplyScalar(dt), skin);
      if (!slide.normal) return { ...suit, position: slide.position, velocity };
      position = slide.position;
      normal = slide.normal;
      ({ hard, velocity } = contactVelocity(velocity, normal, t.impact));
    }
    if (hard) {
      return { ...suit, position, velocity, mode: 'Impact', modeTime: 0, bank: 0, aimOnNose: false };
    }
    return { ...suit, position, velocity };
  }

  function move(suit: SuitState, t: Tuning, dt: number): SuitState {
    const next = suit.mode === 'Grounded' ? walk(suit, t, dt) : airborne(suit, t, dt);
    place(next.position);
    return next;
  }

  return {
    landingHeight, move, free: () => world.free(),
    staticCount: count+1, buildingCount: ids.size, indexMs,
    handleBytes: handles.byteLength,
    registeredBox: (index: number) => world.colliders.get(handles[index]!),
  };
}

export type CollisionWorld = Awaited<ReturnType<typeof createCollisionWorld>>;
