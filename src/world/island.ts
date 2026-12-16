import * as THREE from 'three/webgpu';
import { unpack, type Inventory, type Progress, type Solid } from './solids';

type Point = [number, number];
import { packTile, type Packed, type Tile } from './packed';
import { spawnTower } from './testWorld';

export function tileMesh(tile: Tile,size: number,packed: Packed,material: THREE.Material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(packed.positions,3));
  if (packed.greys) geometry.setAttribute('color',new THREE.BufferAttribute(packed.greys,4,true));
  geometry.setIndex(new THREE.BufferAttribute(packed.indices,1));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry,material);
  mesh.position.set(tile.i*size,0,tile.j*size);
  return mesh;
}

// One static batch, in a local frame. Five independent quads per box.
export function boxMesh(boxes: Solid[], material: THREE.Material) {
  const { x: x0, z: z0 } = boxes[0]!;
  const vertices = new Float32Array(boxes.length * 60);
  const indices = new Uint16Array(boxes.length * 30);
  const corners = new Float32Array(8);
  for (let i = 0; i < boxes.length; i++) {
    const { x,z,width,depth,height,rotation } = boxes[i]!;
    const c = 1-2*rotation.y*rotation.y, s = -2*rotation.y*rotation.w;
    for (let k = 0; k < 4; k++) {
      const u = (k === 1 || k === 2 ? width : -width)/2;
      const v = (k < 2 ? -depth : depth)/2;
      corners[2*k] = x-x0+c*u-s*v;
      corners[2*k+1] = z-z0+s*u+c*v;
    }
    for (let f = 0; f < 5; f++) {
      const first = (i*5+f)*4;
      for (let k = 0; k < 4; k++) {
        const corner = f === 4 ? (4-k)%4 : (f + (k >= 2 ? 1 : 0))%4;
        const v = (first+k)*3;
        vertices[v] = corners[2*corner]!;
        vertices[v+1] = f === 4 || k === 1 || k === 2 ? height : 0;
        vertices[v+2] = corners[2*corner+1]!;
      }
      indices.set([first,first+1,first+2,first,first+2,first+3],(i*5+f)*6);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
  geometry.setIndex(new THREE.BufferAttribute(indices,1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry,material);
  mesh.position.set(x0,0,z0);
  return mesh;
}

// Submit actual vertex/index buffers once, including geometry outside the launch
// frustum. The tiny target keeps the warmup independent of the gameplay camera.
export async function loadIsland(inventory: Inventory, renderer: THREE.WebGPURenderer, progress: Progress) {
  const { manifest } = inventory;
  const land = await unpack(manifest.shoreline);
  const group = new THREE.Group();
  const rings: Point[][] = JSON.parse(new TextDecoder().decode(land));
  const [outline,...holes] = rings.map(r => r.map(([x,z]) => new THREE.Vector2(x,-z)));
  const shape = new THREE.Shape(outline);
  shape.holes = holes.map(r => new THREE.Path(r));
  const ground = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0x84888a }));
  ground.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(100000,100000), new THREE.MeshBasicMaterial({ color: 0x43687e }));
  sea.quaternion.copy(ground.quaternion);
  sea.position.y = -3;
  group.add(ground,sea);
  const lines: number[] = [];
  const size = manifest.tileSize;
  for (const tile of manifest.tiles) {
    const x = tile.i*size, z = tile.j*size;
    lines.push(x,1,z, x+size,1,z, x+size,1,z, x+size,1,z+size,
      x+size,1,z+size, x,1,z+size, x,1,z+size, x,1,z);
  }
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(lines,3)),
    new THREE.LineBasicMaterial({ color: 0x51efff, transparent: true, opacity: 0.55, depthTest: false })
  );
  grid.visible = false;
  group.add(grid);

  const material = new THREE.MeshStandardMaterial({ color: 0xb6b6b6, roughness: 1, flatShading: true });
  const target = new THREE.RenderTarget(1,1);
  const staging = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-1,1,1,-1,0.1,1);
  const far = new Map<Tile,THREE.Mesh>();
  const data = new DataView(inventory.archive);
  let done = 0;
  async function flush() {
    if (!staging.children.length) return;
    renderer.setRenderTarget(target);
    try { renderer.render(staging,lens); }
    finally { renderer.setRenderTarget(null); }
    for (const mesh of [...staging.children]) {
      mesh.frustumCulled = true;
      group.add(mesh);
    }
    await progress('Uploading city blocks',done,inventory.boxCount);
  }
  try {
    let submitted = 0;
    for (const tile of manifest.tiles) {
      const mesh = tileMesh(tile,size,packTile(data,tile,size,false),material);
      mesh.frustumCulled = false;
      staging.add(mesh);
      far.set(tile,mesh);
      done += tile.count;
      submitted += tile.count;
      if (submitted >= 3000 || staging.children.length >= 24) {
        await flush();
        submitted = 0;
      }
    }
    await flush();
    const { width,height,depth,x,z } = spawnTower;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(width,height,depth),material);
    tower.position.set(x,height/2,z);
    group.add(tower);
    done++;
    if (done !== inventory.boxCount) throw Error('Incomplete city geometry');
  } catch (error) {
    // A retry reuses the physics world but must release any partially uploaded buffers.
    for (const parent of [group,staging]) {
      for (const mesh of parent.children) {
        if (mesh instanceof THREE.Mesh || mesh instanceof THREE.LineSegments) mesh.geometry.dispose();
      }
    }
    material.dispose();
    grid.material.dispose();
    ground.material.dispose();
    sea.material.dispose();
    throw error;
  } finally {
    target.dispose();
  }
  const buildings = manifest.counts.buildings;
  const sun = new THREE.DirectionalLight(0xfff9ef, 2.6);
  sun.position.set(-0.8,1,0.35);
  group.add(sun,new THREE.HemisphereLight(0xe5f1ff,0x787c80,1.4));
  let bytes = 0;
  group.traverse(obj => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      const geometry: THREE.BufferGeometry = obj.geometry;
      for (const attr of Object.values(geometry.attributes)) bytes += attr.array.byteLength;
      bytes += geometry.index?.array.byteLength ?? 0;
    }
  });
  return { group, grid, manifest, buildings, bytes, far, archive: inventory.archive };
}
export type Island = Awaited<ReturnType<typeof loadIsland>>;
