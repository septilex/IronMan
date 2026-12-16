import { createCollisionWorld, type CollisionWorld } from '../flight/collision';
import { tuning } from '../flight/tuning';
import { retryUntilReady, type Inventory, type Progress } from './solids';

/** Keep the validated world resident even if the visual build has to be retried. */
export async function prepareResident<T>(
  read: () => Promise<Inventory>,
  buildVisuals: (inventory: Inventory, world: CollisionWorld) => Promise<T>,
  progress: Progress,
  retry: (message: string) => Promise<void>,
) {
  const { inventory, world } = await retryUntilReady(async () => {
    const inventory = await read();
    const world = await createCollisionWorld(tuning,inventory.boxes(),{
      expectedIds: inventory.ids,
      expectedBoxes: inventory.boxCount,
      yieldBatch: (done,total) => progress(done === total ? 'Indexing collision' : 'Registering colliders',done,total),
    });
    return { inventory, world };
  },retry);
  const island = await retryUntilReady(async () => {
    await progress('Preparing shoreline',0,1);
    return buildVisuals(inventory,world);
  },retry);
  return { island, world };
}
