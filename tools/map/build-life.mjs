// Bake island-wide streets, street trees, park ground and park tree scatter.
// Usage: node tools/map/build-life.mjs   (after tools/map/fetch-life.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { projector, polygons } from './midtown.mjs';
import { lifeBake } from '../../src/flight/tuning.ts';
import { hash01 } from '../../src/world/facade.ts';

const sha = b => createHash('sha256').update(b).digest('hex');
const raw = 'data/raw/life/', out = 'public/map/';
const manifest = JSON.parse(readFileSync(out + 'manifest.json'));
const sources = JSON.parse(readFileSync(raw + 'sources.json'));
const read = key => {
  const data = readFileSync(raw + key + '.json');
  if (sha(data) !== sources.find(s => s.key === key).sha256) throw Error('Changed ' + key);
  return JSON.parse(data);
};
const project = projector(manifest.origin);
const rings = JSON.parse(gunzipSync(readFileSync(out + manifest.shoreline.file)));
function inside([x, z], ring) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [c, d] = ring[j];
    if ((b > z) !== (d > z) && x < a + (z - b) * (c - a) / (d - b)) odd = !odd;
  }
  return odd;
}
const onLand = p => inside(p, rings[0]) && !rings.slice(1).some(r => inside(p, r));

// Streets at grade: [points, width, lanes, flags, x0, z0, x1, z1, ...]. flags: 1 two-way, 2 highway.
const streets = [];
let streetCount = 0;
for (const r of read('centerline')) {
  if (!['1', '2', '9'].includes(r.rw_type) || r.from_level_code !== '13' || r.to_level_code !== '13') continue;
  for (const line of r.the_geom?.coordinates ?? []) {
    const path = line.map(project);
    if (path.length < 2 || !onLand(path[Math.floor(path.length / 2)])) continue;
    const width = Number(r.streetwidth) * 0.3048 || lifeBake.defaultWidth;
    const lanes = Number(r.number_travel_lanes) || Math.max(1, Math.round(width / 3.4));
    streets.push(path.length, width, lanes, (r.trafdir === 'TW' ? 1 : 0) + (r.rw_type === '2' ? 2 : 0) + (r.trafdir === 'TF' ? 4 : 0), ...path.flat());
    streetCount++;
  }
}

// Living street trees: x, z, crown height (m) from trunk diameter (inches).
const trees = [];
for (const r of read('trees')) {
  if (r.status !== 'Alive') continue;
  const p = project([Number(r.longitude), Number(r.latitude)]);
  if (!onLand(p)) continue;
  const dbh = Number(r.tree_dbh) || 6;
  trees.push(p[0], p[1], Math.min(lifeBake.maxTree, lifeBake.minTree + dbh * lifeBake.treePerInch));
}

// Park ground triangles (x, z) and a jittered grid of park trees with clearings.
const parkTris = [], parkTrees = [];
const green = new Set(lifeBake.greenUses), wooded = new Set(lifeBake.woodedUses);
for (const r of read('parks')) {
  if (!green.has(r.landuse) || !r.the_geom) continue;
  const first = project(r.the_geom.coordinates[0][0][0]);
  if (!onLand(first)) continue;
  const tris = [];
  polygons(r.the_geom, project, t => { tris.push(t); parkTris.push(...t.flat()); });
  if (!wooded.has(r.landuse)) continue;
  const g = lifeBake.parkSpacing;
  for (const [a, b, c] of tris) {
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]);
    const z0 = Math.min(a[1], b[1], c[1]), z1 = Math.max(a[1], b[1], c[1]);
    for (let x = Math.floor(x0 / g) * g; x < x1; x += g) for (let z = Math.floor(z0 / g) * g; z < z1; z += g) {
      const key = Math.round(x / g) * 73856093 ^ Math.round(z / g) * 19349663;
      const px = x + (hash01(key) - 0.5) * g, pz = z + (hash01(key + 1) - 0.5) * g;
      // Low-frequency clearings: lawns and meadows stay open.
      const field = Math.sin(px * 0.011) * Math.cos(pz * 0.013) + Math.sin(px * 0.004 + pz * 0.006);
      if (field > lifeBake.clearing) continue;
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      const s = ((b[0] - px) * (c[1] - pz) - (c[0] - px) * (b[1] - pz)) / area;
      const t = ((c[0] - px) * (a[1] - pz) - (a[0] - px) * (c[1] - pz)) / area;
      if (s < 0 || t < 0 || s + t > 1) continue;
      parkTrees.push(px, pz, lifeBake.parkTree[0] + hash01(key + 2) * (lifeBake.parkTree[1] - lifeBake.parkTree[0]));
    }
  }
}

const sections = {}, parts = [];
let offset = 0;
for (const [name, list] of Object.entries({ streets, trees, parkTris, parkTrees })) {
  const data = new Float32Array(list);
  sections[name] = [offset, data.length];
  parts.push(Buffer.from(data.buffer));
  offset += data.length;
}
const packed = gzipSync(Buffer.concat(parts), { level: 9 });
const file = 'life-' + sha(packed).slice(0, 12) + '.bin';
writeFileSync(out + file, packed);
writeFileSync(out + 'life.json', JSON.stringify({ archive: { file, sha256: sha(packed), bytes: packed.length }, sections,
  counts: { streets: streetCount, trees: trees.length / 3, parkTriangles: parkTris.length / 6, parkTrees: parkTrees.length / 3 } }));
console.log({ streets: streetCount, trees: trees.length / 3, parkTriangles: parkTris.length / 6, parkTrees: parkTrees.length / 3, file, bytes: packed.length });
