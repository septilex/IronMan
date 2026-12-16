import { manifest, bytes } from '../tools/map/fixture.mjs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MeshBasicMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { createCollisionWorld, type CollisionWorld } from '../src/flight/collision';
import { stepSuit } from '../src/flight/controller';
import { createSuitState, SUIT_RADIUS } from '../src/flight/state';
import { tuning } from '../src/flight/tuning';
import { TICK_DT } from '../src/core/loop';
import { boxMesh } from '../src/world/island';
import { packTile } from '../src/world/packed';
import { prepareResident } from '../src/world/resident';
import { decodeSolids, retryUntilReady, towerSolid, type Solid } from '../src/world/solids';

const inventory = await decodeSolids(manifest,bytes.buffer,async () => {});
const boost = { held: new Set(['KeyW','KeyB']), pressed: new Set<string>(), mouseDx: 0, mouseDy: 0 };
const material = new MeshBasicMaterial();
let world: CollisionWorld;
let largestBatch = 0;
beforeAll(async () => {
  let previous = 0;
  world = await createCollisionWorld(tuning,inventory.boxes(),{
    expectedIds: inventory.ids, expectedBoxes: inventory.boxCount,
    async yieldBatch(done) {
      largestBatch = Math.max(largestBatch,done-previous);
      previous = done;
    },
  });
},30000);
afterAll(() => { world?.free(); material.dispose(); });

it('covers the pinned inventory and matches every mesh corner to the resident Rapier box', () => {
  expect(largestBatch).toBeLessThanOrEqual(1024);
  expect(world.staticCount).toBe(manifest.counts.boxes+2);
  const seen = new Set<number>();
  let index = 0, error = 0;
  const batch: Solid[] = [];
  const vertex = new Vector3();
  const inverse = new Quaternion();
  function check() {
    const mesh = boxMesh(batch,material);
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < batch.length; i++) {
      const collider = world.registeredBox(index++)!;
      if (!collider.isValid()) throw Error('Invalid handle ' + index);
      seen.add(batch[i]!.id);
      const half = collider.halfExtents(), centre = collider.translation();
      inverse.copy(collider.rotation()).invert();
      for (let v = 0; v < 20; v++) {
        vertex.fromBufferAttribute(positions,i*20+v).add(mesh.position).sub(centre).applyQuaternion(inverse);
        error = Math.max(error,Math.abs(Math.abs(vertex.x)-half.x),
          Math.abs(Math.abs(vertex.y)-half.y),Math.abs(Math.abs(vertex.z)-half.z));
      }
    }
    mesh.geometry.dispose();
    batch.length = 0;
  }
  for (const solid of inventory.boxes()) {
    batch.push(solid);
    if (batch.length === 512) check();
  }
  if (batch.length) check();
  expect(seen.size).toBe(44438);
  expect([...inventory.ids].every(id => seen.has(id))).toBe(true);
  expect(index).toBe(inventory.boxCount);
  expect(error).toBeLessThan(0.002);
},30000);

it('matches both streaming representations to all resident building colliders',()=>{
  const data=new DataView(inventory.archive);
  const vertex=new Vector3(), inverse=new Quaternion();
  let index=0, error=0;
  for (const tile of manifest.tiles) {
    const far=packTile(data,tile,manifest.tileSize,false);
    const near=packTile(data,tile,manifest.tileSize,true);
    const origin=new Vector3(tile.i*manifest.tileSize,0,tile.j*manifest.tileSize);
    for (let i=0;i<tile.count;i++) {
      const box=world.registeredBox(index++)!;
      const centre=box.translation(), half=box.halfExtents();
      inverse.copy(box.rotation()).invert();
      for(let n=0;n<12;n++) {
        const offset=(12*i+n)*3;
        if(n<4 || n>=8) {
          const corner=(8*i+(n<4?n:n-4))*3;
          for(let k=0;k<3;k++) if(far.positions[corner+k]!==near.positions[offset+k])
            throw Error('Handoff would shift geometry for box '+index);
        }
        vertex.fromArray(near.positions,offset).add(origin).sub(centre).applyQuaternion(inverse);
        error=Math.max(error,Math.abs(Math.abs(vertex.x)-half.x),Math.abs(Math.abs(vertex.z)-half.z),
          Math.abs(vertex.y-half.y*(n<4?-1:n<8?0.64:1)));
      }
    }
  }
  expect(index).toBe(manifest.counts.boxes);
  expect(error).toBeLessThan(0.002);
},30000);

it('blocks missing records, rejects wrong IDs even with equal counts, then retries', async () => {
  let attempts = 0;
  const messages: string[] = [];
  const result = await retryUntilReady(async () => {
    attempts++;
    if (attempts === 1) await decodeSolids(manifest,bytes.buffer.slice(24),async () => {});
    if (attempts === 2) await createCollisionWorld(tuning,[towerSolid],{
      expectedIds: new Set([12]), expectedBoxes: 1, yieldBatch: async () => {},
    });
    return 'ready';
  },async message => { messages.push(message); });
  expect(result).toBe('ready');
  expect(messages).toHaveLength(2);
  expect(messages[1]).toContain('Missing building collider');
});

it.each([-12544,-256,0,256,7168])('stops a 320 m/s capsule on a rotated 5 cm wall across seam %i', async z => {
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),0.51);
  const wall = { x: 256,z,width: 12,depth: 0.05,height: 15,rotation };
  const adjacent = await createCollisionWorld(tuning,[wall]);
  try {
    const suit = createSuitState(new Vector3(256,6,z+2.6));
    suit.mode = 'Flight';
    suit.velocity.z = -320;
    const hit = stepSuit(suit,boost,tuning,adjacent,TICK_DT);
    expect(hit.mode).toBe('Impact');
    expect(hit.position.z-z).toBeGreaterThan(SUIT_RADIUS);
  } finally { adjacent.free(); }
});

it('lands on both the tower and a real high roof even after visual loss', () => {
  let highest = towerSolid;
  for (const box of inventory.boxes()) if (box.height > highest.height) highest = box;
  expect(highest.id).not.toBe(0);
  for (const roof of [towerSolid,highest]) {
    const mesh = boxMesh([roof],material);
    const probe = () => {
      const suit = createSuitState(new Vector3(roof.x,roof.height+0.04,roof.z));
      suit.mode = 'Landing';
      suit.velocity.y = -5;
      const result = world.move(suit,tuning,TICK_DT);
      expect(result.mode).toBe('Grounded');
      expect(result.position.y).toBeCloseTo(roof.height+1,2);
    };
    probe();
    mesh.visible = false;
    probe();
    mesh.geometry.dispose();
    probe();
  }
});

it('sweeps against the resident tower with no scene dependency', () => {
  const suit = createSuitState(new Vector3(0,100,22));
  suit.mode = 'Flight';
  suit.velocity.z = -320;
  const result = stepSuit(suit,boost,tuning,world,TICK_DT);
  expect(result.mode).toBe('Impact');
  expect(result.position.z).toBeGreaterThan(20);
});

it('retains the same queryable world when the visual build fails and retries', async () => {
  let first: CollisionWorld | undefined;
  let reads = 0;
  const small = { manifest, archive: bytes.buffer, ids: new Set([0]), boxCount: 1, *boxes() { yield towerSolid; } };
  const ready = await prepareResident(
    async () => { reads++; return small; },
    async (_,active) => {
      if (!first) {
        first = active;
        throw Error('simulated upload error');
      }
      return active === first;
    },
    async () => {},
    async message => {
      expect(message).toContain('simulated upload error');
      const suit = createSuitState(new Vector3(0,100,22));
      suit.mode = 'Flight';
      suit.velocity.z = -320;
      expect(stepSuit(suit,boost,tuning,first!,TICK_DT).mode).toBe('Impact');
    },
  );
  expect(ready.island).toBe(true);
  expect(reads).toBe(1);
  ready.world.free();
});
