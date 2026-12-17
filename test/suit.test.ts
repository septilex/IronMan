import { Box3, DataTexture, Mesh, MeshPhysicalMaterial } from 'three/webgpu';
import { expect, it } from 'vitest';
import { SUIT_HEIGHT } from '../src/flight/state';
import { createSuit } from '../src/suit/suit';
import { lightSlots, type Light } from '../src/suit/finish';

// Each test constructs a complete model including the procedural atlas.
const modelTest = { timeout: 15_000 };
it('fits the standing sculpt to the capsule floor and stays within the suit budget', modelTest, () => {
  const { root, stats } = createSuit();
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root, true);
  expect(bounds.max.y - bounds.min.y).toBeCloseTo(1.90, 6);
  for (const name of ['leftFoot', 'rightFoot']) {
    const foot = root.getObjectByName(name)!;
    expect(new Box3().setFromObject(foot, true).min.y).toBeCloseTo(-SUIT_HEIGHT / 2, 6);
  }

  let triangles = 0;
  let drawCalls = 0;
  root.traverse(node => {
    if (!(node instanceof Mesh)) return;
    const { geometry, material } = node;
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    drawCalls += Array.isArray(material) ? geometry.groups.length : 1;
  });
  expect(stats).toEqual({ triangles, drawCalls });
  expect(triangles).toBeLessThan(80_000);
  expect(drawCalls).toBeLessThan(30);
});

it('keeps navigation lights on while switching palm and sole emitters with flight state', modelTest, () => {
  const { root, illuminate } = createSuit();
  const head = root.getObjectByName('head shell');
  if (!(head instanceof Mesh) || !(head.material instanceof MeshPhysicalMaterial)) {
    throw new Error('Expected the physical suit material');
  }
  const map = head.material.emissiveMap;
  if (!(map instanceof DataTexture)) throw new Error('Expected generated emitter data');
  const pixels = map.image.data;
  if (!pixels) throw new Error('Missing emitter data');
  const lit = (slot: Light) => pixels[lightSlots.indexOf(slot)*4+2]! > 0;
  for (const [mode, brakeTime, palms, boots] of [
    ['Grounded',0,false,false], ['Takeoff',0,false,true], ['Hover',0,true,true],
    ['Flight',0,false,true], ['Flight',0.1,true,true], ['Grounded',0,false,false],
  ] as const) {
    illuminate({ mode, brakeTime, manoeuvre: null });
    expect([lit('palm'),lit('sole')]).toEqual([palms,boots]);
    expect([lit('eye'),lit('core'),lit('rim'),lit('accent')]).toEqual([true,true,true,true]);
  }
});
