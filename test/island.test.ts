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
    // Without parapets the near walls and roofs are the far ones, vertex for vertex.
    const far=packTile(data,tile,manifest.tileSize,false);
    const near=packTile(data,tile,manifest.tileSize,true);
    expect(near.positions).toEqual(far.positions);
    expect(near.local).toEqual(far.local);
    expect(near.extent).toEqual(far.extent);
    const origin=new Vector3(tile.i*manifest.tileSize,0,tile.j*manifest.tileSize);
    for (let i=0;i<tile.count;i++) {
      const box=world.registeredBox(index++)!;
      const centre=box.translation(), half=box.halfExtents();
      inverse.copy(box.rotation()).invert();
      for(let n=0;n<8;n++) {
        vertex.fromArray(near.positions,(8*i+n)*3).add(origin).sub(centre).applyQuaternion(inverse);
        error=Math.max(error,Math.abs(Math.abs(vertex.x)-half.x),Math.abs(Math.abs(vertex.z)-half.z),
          Math.abs(Math.abs(vertex.y)-half.y));
      }
    }
  }
  expect(index).toBe(manifest.counts.boxes);
  expect(error).toBeLessThan(0.002);
},30000);

it('keeps near roofs on the collider when parapets rise above them',()=>{
  const data=new DataView(inventory.archive);
  const tile=manifest.tiles.find((t:{count:number})=>t.count>200)!;
  const far=packTile(data,tile,manifest.tileSize,false);
  const near=packTile(data,tile,manifest.tileSize,true,undefined,1.1);
  const heights=(p:typeof far)=>new Set([...p.positions].filter((_,k)=>k%3===1&&p.positions[k]!>0));
  expect(near.positions.length).toBeGreaterThan(far.positions.length);
  // Every far roof height is still present on the near tile; parapets only add higher rims.
  const nearHeights=heights(near);
  expect([...heights(far)].every(y=>nearHeights.has(y))).toBe(true);
  expect(near.props!.some(list=>list.length>0)).toBe(true);
});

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
  // The tower is taller than any real roof, so pick the tallest real one.
  let highest = { ...towerSolid, height: 0 };
  for (const box of inventory.boxes()) if (box.id && box.height > highest.height) highest = box;
  expect(highest.id).not.toBe(0);
  expect(highest.height).toBeGreaterThan(400);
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

it('restores the park-side footprint and leaves every neighbour clear of the new tower',()=>{
  expect(inventory.ids.has(252644)).toBe(true);
  expect(inventory.ids.has(241784)).toBe(false);
  expect(towerSolid).toMatchObject(tuning.tower);
  const {x,z,width,depth}=towerSolid;
  const neighbours=new Set<number>();
  for(const box of inventory.boxes()) {
    const u=box.x-x,v=box.z-z;
    if(!box.id || Math.hypot(u,v)>120) continue;
    neighbours.add(box.id);
    // Separating axes of both the tower and the rotated building strip.
    const axis=new Vector3(1,0,0).applyQuaternion(box.rotation);
    const c=Math.abs(axis.x),s=Math.abs(axis.z);
    const separated=2*Math.abs(u)>=width+c*box.width+s*box.depth ||
      2*Math.abs(v)>=depth+s*box.width+c*box.depth ||
      2*Math.abs(u*axis.x+v*axis.z)>=box.width+c*width+s*depth ||
      2*Math.abs(v*axis.x-u*axis.z)>=box.depth+s*width+c*depth;
    expect(separated,'overlap with '+box.id).toBe(true);
  }
  expect(neighbours.size).toBe(23);
});

it('stands the tower clearly above every building within 500 m',()=>{
  const {x,z,height}=towerSolid;
  let tallest=0;
  for(const box of inventory.boxes()) {
    // Nearest point of the rotated box to the tower centre.
    const axis=new Vector3(1,0,0).applyQuaternion(box.rotation);
    const u=(x-box.x)*axis.x+(z-box.z)*axis.z,v=(z-box.z)*axis.x-(x-box.x)*axis.z;
    const gap=Math.hypot(Math.max(0,Math.abs(u)-box.width/2),Math.max(0,Math.abs(v)-box.depth/2));
    if(box.id&&gap<=500) tallest=Math.max(tallest,box.height);
  }
  expect(tallest).toBeCloseTo(425.5,0);
  expect(height).toBe(tuning.tower.height);
  expect(height).toBeGreaterThanOrEqual(tallest*1.1);
});

it('sweeps against the resident tower with no scene dependency', () => {
  const suit = createSuitState(new Vector3(towerSolid.x,100,towerSolid.z+towerSolid.depth/2+2));
  suit.mode = 'Flight';
  suit.velocity.z = -320;
  const result = stepSuit(suit,boost,tuning,world,TICK_DT);
  expect(result.mode).toBe('Impact');
  expect(result.position.z).toBeGreaterThan(towerSolid.z+towerSolid.depth/2);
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
      const suit = createSuitState(new Vector3(towerSolid.x,100,towerSolid.z+towerSolid.depth/2+2));
      suit.mode = 'Flight';
      suit.velocity.z = -320;
      expect(stepSuit(suit,boost,tuning,first!,TICK_DT).mode).toBe('Impact');
    },
  );
  expect(ready.island).toBe(true);
  expect(reads).toBe(1);
  ready.world.free();
});
