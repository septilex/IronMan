import * as THREE from 'three/webgpu';
import { unpack, type Inventory, type Progress, type Solid } from './solids';

type Point = [number, number];
import { packTile, type Packed, type Tile } from './packed';
import { createBuildingMaterials, facadeUniforms } from './buildingMaterial';
import { loadStyles } from './styles';
import { makeLandmarks } from './landmarkModels';
import { tuning } from '../flight/tuning';
import { spawnTower } from './testWorld';
import { concreteBase, loadSurfaces } from './midtown';
import { makeRiver } from './river';
import { makeTower } from './tower';

export function geometryOf(packed: Packed) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(packed.positions,3));
  geometry.setAttribute('local',new THREE.BufferAttribute(packed.local,2,true));
  geometry.setAttribute('extent',new THREE.BufferAttribute(packed.extent,4,true));
  geometry.setAttribute('style',new THREE.BufferAttribute(packed.style,4,true));
  geometry.setIndex(new THREE.BufferAttribute(packed.indices,1));
  geometry.computeBoundingSphere();
  return geometry;
}

export function tileMesh(tile: Tile,size: number,packed: Packed,material: THREE.Material) {
  const mesh = new THREE.Mesh(geometryOf(packed),material);
  mesh.position.set(tile.i*size,0,tile.j*size);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate=false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Far tiles merge into chunks of CHUNK × CHUNK tiles to save draw calls. Each vertex
// carries its tile cell so a near tile can hide its far copy in the vertex stage.
const CHUNK = 2;
function chunkMesh(tiles: Tile[],parts: Packed[],size: number,material: THREE.Material) {
  const i0 = Math.floor(tiles[0]!.i/CHUNK)*CHUNK, j0 = Math.floor(tiles[0]!.j/CHUNK)*CHUNK;
  let vertices = 0, indices = 0;
  for (const p of parts) { vertices += p.positions.length/3; indices += p.indices.length; }
  const positions = new Float32Array(vertices*3), local = new Int16Array(vertices*2);
  const extent = new Uint16Array(vertices*4), style = new Uint8Array(vertices*4);
  const index = vertices>65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0, n = 0;
  tiles.forEach((tile,k) => {
    const p = parts[k]!, count = p.positions.length/3;
    const dx = (tile.i-i0)*size, dz = (tile.j-j0)*size;
    for (let q=0;q<count;q++) {
      positions[(v+q)*3] = p.positions[q*3]!+dx;
      positions[(v+q)*3+1] = p.positions[q*3+1]!;
      positions[(v+q)*3+2] = p.positions[q*3+2]!+dz;
    }
    local.set(p.local,v*2); extent.set(p.extent,v*4); style.set(p.style,v*4);
    for (let q=0;q<p.indices.length;q++) index[n+q] = p.indices[q]!+v;
    v += count; n += p.indices.length;
  });
  const geometry = geometryOf({ positions, local, extent, style, indices: index as Uint16Array });
  const mesh = new THREE.Mesh(geometry,material);
  mesh.position.set(i0*size,0,j0*size);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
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
  const ground = concreteBase(shape);
  ground.receiveShadow = true;
  ground.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(100000,100000), new THREE.MeshBasicMaterial({ color: 0x43687e }));
  sea.quaternion.copy(ground.quaternion);
  sea.position.y = -3;
  const base=new THREE.Group();
  base.renderOrder=-100;
  base.add(ground,sea);
  group.add(base);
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
  const buildings = createBuildingMaterials();
  const styles = await loadStyles(manifest);
  const target = new THREE.RenderTarget(1,1);
  const staging = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-1,1,1,-1,0.1,1);
  const far = new Map<Tile,{visible:boolean}>();
  let updateStage:(survey?:boolean)=>void;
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
    const chunks = new Map<string,Tile[]>();
    for (const tile of manifest.tiles) {
      const key = Math.floor(tile.i/CHUNK)+','+Math.floor(tile.j/CHUNK);
      const list = chunks.get(key) ?? [];
      list.push(tile); chunks.set(key,list);
      far.set(tile,buildings.tileSwitch(tile.i,tile.j));
    }
    let submitted = 0;
    for (const tiles of chunks.values()) {
      const parts = tiles.map(tile => packTile(data,tile,size,false,styles.slice(tile)));
      const mesh = chunkMesh(tiles,parts,size,buildings.far);
      mesh.frustumCulled = false;
      staging.add(mesh);
      for (const tile of tiles) { done += tile.count; submitted += tile.count; }
      if (submitted >= 6000) {
        await flush();
        submitted = 0;
      }
    }
    await flush();
    const { width,height,depth,x,z } = spawnTower;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(width,height,depth),material);
    tower.position.set(x,height/2,z);
    group.add(tower);
    const updateGround=await loadSurfaces(group,ground.material,manifest,far,progress);
    await progress('Fitting the landing deck',0,1);
    const updateTower=makeTower(group,tower);
    await progress('Landmark tops',0,1);
    const landmarks=makeLandmarks(group,styles.landmarks,buildings.near);
    await progress('Preparing the river',0,1);
    const updateRiver=makeRiver(group,sea,rings);
    updateStage=(survey=false)=>{
      updateTower();
      landmarks.update();
      const f=tuning.city.facades;
      buildings.near.visible=true;
      facadeUniforms.enabled.value=f.enabled?1:0;
      facadeUniforms.fade.value=f.detailFade*(0.6+0.2*f.quality);
      facadeUniforms.brightness.value=f.brightness;
      updateGround(survey);
      updateRiver();
    };
    updateStage();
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
    buildings.dispose();
    grid.material.dispose();
    ground.material.dispose();
    sea.material.dispose();
    throw error;
  } finally {
    target.dispose();
  }
  const buildingCount = manifest.counts.buildings;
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
  const decor = new THREE.Group();
  group.add(decor);
  return { group, decor, grid, manifest, rings, buildings: buildingCount, materials: buildings, styles, bytes, far, archive: inventory.archive, updateStage };
}
export type Island = Awaited<ReturnType<typeof loadIsland>>;
