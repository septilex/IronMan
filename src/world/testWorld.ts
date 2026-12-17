import * as THREE from 'three/webgpu';
import { createRandom } from '../core/random';
import { tuning } from '../flight/tuning';

/** An upright box standing on the ground (y = 0). Units are metres. */
export interface BoxSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

export const WORLD_SIZE = 2000;
export const TOWER: BoxSpec = { x: 0, z: 0, width: 40, depth: 40, height: 300 };
export const islandPreview = typeof window !== 'undefined' && !new URLSearchParams(location.search).has('prototype');
export const islandTower = { ...TOWER, ...tuning.tower };
export const spawnTower = islandPreview ? islandTower : TOWER;

const WORLD_SEED = 1;
const BOX_COUNT = 50;
const BOX_HEIGHT = { min: 20, max: 250 };
const BOX_FOOTPRINT = { min: 25, max: 70 };
/** Minimum clear gap between any two buildings, so there is always room to fly through. */
const BOX_GAP = 25;
const EDGE_MARGIN = 50;

function overlaps(a: BoxSpec, b: BoxSpec, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 + gap
  );
}

/** Pure layout data (no meshes), so tests and later colliders can share it. */
export function generateBoxes(seed = WORLD_SEED): BoxSpec[] {
  const random = createRandom(seed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const reach = WORLD_SIZE / 2 - EDGE_MARGIN - BOX_FOOTPRINT.max / 2;

  const boxes: BoxSpec[] = [];
  while (boxes.length < BOX_COUNT) {
    const box: BoxSpec = {
      x: between(-reach, reach),
      z: between(-reach, reach),
      width: between(BOX_FOOTPRINT.min, BOX_FOOTPRINT.max),
      depth: between(BOX_FOOTPRINT.min, BOX_FOOTPRINT.max),
      height: between(BOX_HEIGHT.min, BOX_HEIGHT.max),
    };
    if ([TOWER, ...boxes].every((other) => !overlaps(box, other, BOX_GAP))) boxes.push(box);
  }
  return boxes;
}

// Prototype defaults and legacy camera clearance. Island flight gets a separate resident inventory.
export const BUILDINGS: readonly BoxSpec[] = islandPreview ? [spawnTower] : [TOWER, ...generateBoxes()];

/** A repeating 100 m tile: thin lines every 20 m, a thick one every 100 m. */
function createGridTexture(): THREE.CanvasTexture {
  const size = 1024;
  const cells = 5;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');

  ctx.fillStyle = '#5d6b76';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#93a3af';
  for (let i = 0; i < cells; i++) {
    const at = (i * size) / cells;
    const thickness = i === 0 ? 12 : 4;
    ctx.fillRect(at, 0, thickness, size);
    ctx.fillRect(0, at, size, thickness);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(WORLD_SIZE / 100);
  texture.anisotropy = 16;
  return texture;
}

function createBoxMesh(spec: BoxSpec, color: THREE.ColorRepresentation): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(spec.width, spec.height, spec.depth),
    new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
  );
  mesh.position.set(spec.x, spec.height / 2, spec.z);
  return mesh;
}

export function createTestWorld(): THREE.Group {
  const world = new THREE.Group();

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE),
    new THREE.MeshStandardMaterial({ map: createGridTexture(), roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  world.add(floor);

  for (const box of generateBoxes()) {
    // Taller is paler, so heights are easy to tell apart from the air.
    const lightness = 0.4 + 0.35 * (box.height / BOX_HEIGHT.max);
    world.add(createBoxMesh(box, new THREE.Color().setHSL(0.58, 0.12, lightness)));
  }
  world.add(createBoxMesh(TOWER, '#d9a441'));

  const sun = new THREE.DirectionalLight('#fff3dd', 3);
  sun.position.set(0.5, 1, 0.3);
  world.add(sun, new THREE.HemisphereLight('#cfe4f7', '#5d6b76', 1.6));

  return world;
}
