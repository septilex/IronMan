import * as THREE from 'three/webgpu';
import type { CollisionWorld } from '../flight/collision';
import { spawnTower } from '../world/testWorld';
import type { Island } from '../world/island';
import type { Stream } from '../world/stream';

// Debug edges come back from registered Rapier handles, independent of visual meshes.
function colliderToggle(island: Island, world: CollisionWorld) {
  const label = document.createElement('label');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  label.append(toggle,' Colliders');
  const lines = new THREE.Group();
  island.group.add(lines);
  const material = new THREE.LineBasicMaterial({ color: 0xff7130, depthTest: false, transparent: true });
  let cursor = 0;
  const count = world.staticCount-1; // Infinite ground has no box edges.
  function addBatch() {
    if (!lines.visible || cursor === count) return;
    const end = Math.min(count,cursor+1500);
    const vertices = new Float32Array((end-cursor)*24);
    const indices: number[] = [];
    const vertex = new THREE.Vector3();
    const origin = new THREE.Vector3().copy(world.registeredBox(cursor)!.translation());
    let base = 0;
    for (; cursor < end; cursor++,base+=8) {
      const box = world.registeredBox(cursor)!;
      const h = box.halfExtents(), q = box.rotation(), p = box.translation();
      for (let i = 0; i < 8; i++) {
        vertex.set(i&1 ? h.x : -h.x,i&2 ? h.y : -h.y,i&4 ? h.z : -h.z);
        vertex.applyQuaternion(q).add(p).sub(origin).toArray(vertices,(base+i)*3);
        for (let bit = 1; bit <= 4; bit *= 2)
          if (!(i&bit)) indices.push(base+i,base+i+bit);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
    geometry.setIndex(indices);
    const chunk = new THREE.LineSegments(geometry,material);
    chunk.position.copy(origin);
    lines.add(chunk);
    requestAnimationFrame(addBatch);
  }
  toggle.onchange = () => {
    lines.visible = toggle.checked;
    if (toggle.checked) addBatch();
  };
  return label;
}

export function islandReadout(island: Island, world: CollisionWorld, stream: Stream) {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:10px;bottom:10px;padding:10px 14px;background:#0b1724db;color:white;font:13px/1.5 Consolas,monospace;border-radius:4px';
  const stats = document.createElement('div');
  stats.style.whiteSpace = 'pre';
  const grid = document.createElement('input');
  grid.type = 'checkbox';
  grid.onchange = () => { island.grid.visible = grid.checked; };
  const label = document.createElement('label');
  label.append(grid, ' 256 m tile grid');
  const credit = document.createElement('a');
  credit.href = '/map/ATTRIBUTION.md';
  credit.style.color = '#a8deff';
  credit.textContent = 'NYC Open Data';
  credit.target = '_blank';
  panel.append(stats,label,colliderToggle(island,world),'  ·  ',credit);
  document.body.append(panel);
  let last = 0, tickMs = 0, samples = 0;
  const startInfo = document.createElement('div');
  const simulation = document.createElement('select');
  for (const mode of ['normal','slow','failed']) simulation.add(new Option(mode,mode));
  simulation.onchange = () => stream.simulate(simulation.value);
  panel.append(document.createElement('br'),'Near tiles ',simulation);
  startInfo.style.cssText = 'max-width:320px;color:#a8deff;margin-bottom:6px';
  panel.prepend(startInfo);
  const { manifest, bytes, buildings } = island;
  function frame(position: THREE.Vector3, worst: number, draws: number, triangles: number) {
    if (!samples || performance.now()-last < 250) return;
    last = performance.now();
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    stats.textContent = [
      'MANHATTAN   /   1c    STREAMING',
      'Near / failed  ' + stream.stats.near + ' / ' + stream.stats.failures,
      'Loaded tiles   ' + manifest.tiles.length + ' / ' + manifest.tiles.length,
      'Buildings      ' + buildings.toLocaleString('en-US') + ' + tower',
      'Static solids  ' + world.staticCount + ' incl. tower + ground',
      'Collider IDs   ' + (world.buildingCount-1) + ' + tower',
      'Rapier queries ' + (tickMs/samples).toFixed(4) + ' ms/tick',
      'Query index    ' + world.indexMs.toFixed(1) + ' ms startup',
      'Handle buffer  ' + (world.handleBytes/2**20).toFixed(2) + ' MiB',
      'Draws / tris   ' + draws + ' / ' + triangles.toLocaleString('en-US'),
      'Geometry       ' + ((bytes+stream.stats.bytes)/2**20).toFixed(1) + ' MiB buffers',
      'JS heap        ' + (heap ? (heap.usedJSHeapSize/2**20).toFixed(1) + ' MiB' : 'unavailable'),
      'Worst frame    ' + worst.toFixed(1) + ' ms gameplay',
      'From origin    ' + position.length().toFixed(1) + ' m (3D)',
      'Tile           ' + Math.floor(position.x/manifest.tileSize) + ', ' + Math.floor(position.z/manifest.tileSize)
    ].join('\n');
    tickMs = samples = 0;
  }
  return { frame, ready(summary: string) { startInfo.textContent=summary; },
    tick(ms: number) { tickMs += ms; samples++; } };
}

// Static map inspection only. No flight loop or ChaseRig is created on these routes.
export function survey(renderer: THREE.WebGPURenderer, scene: THREE.Scene, island: Island, view: string) {
  const { north, south } = island.manifest;
  const n = new THREE.Vector3(north[0],0,north[1]), s = new THREE.Vector3(south[0],0,south[1]);
  const axis = n.clone().sub(s).normalize();
  const lens = new THREE.PerspectiveCamera(52,1,2,65000);
  if (view === 'above') {
    const centre = n.clone().lerp(s,0.5);
    lens.up.set(axis.z,0,-axis.x);
    lens.position.copy(centre).setY(15000);
    lens.lookAt(centre);
  } else if (view === 'tower') {
    const {x,z,depth,height} = spawnTower;
    lens.position.set(x,height+2,z+depth/2-1.6);
    lens.lookAt(x-270,height-250,z+600);
  } else {
    const tip = view === 'north' ? n : s;
    const direction = axis.multiplyScalar(view === 'north' ? -1 : 1);
    lens.position.copy(tip).addScaledVector(direction,-1250).setY(980);
    lens.lookAt(tip.clone().addScaledVector(direction,1150));
  }
  const redraw = () => {
    lens.aspect = innerWidth / innerHeight;
    if (view === 'above') lens.position.y = Math.max(8200,24800/lens.aspect);
    lens.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    renderer.render(scene,lens);
  };
  window.addEventListener('resize', redraw);
  redraw();
  document.body.style.cursor = 'none';
  document.getElementById('readout')!.hidden = true;
}
