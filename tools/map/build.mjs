import { towerPlot, tuning } from '../../src/flight/tuning.ts';
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from 'node:fs';
import { credits } from './credits.mjs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { splitFootprint } from './split.mjs';

const start = performance.now();
const sha = data => createHash('sha256').update(data).digest('hex');
const raw = 'data/raw/';
const out = 'public/map/';
mkdirSync(out, { recursive: true });
const sources = JSON.parse(readFileSync(raw + 'sources.json'));
function read(source) {
  const data = readFileSync(raw + source.file);
  if (sha(data) !== source.sha256) throw Error('Checksum mismatch ' + source.file);
  const rows = JSON.parse(data);
  if (rows.length !== source.rows) throw Error('Row count mismatch');
  return rows;
}
const total = Number(read(sources[0])[0].count);
const [borough] = read(sources[1]);
const rows = sources.slice(2).flatMap(read);
if (rows.length !== total || new Set(rows.map(r => r.objectid)).size !== total)
  throw Error('Missing or duplicate source rows');

// WGS84 ellipsoid to local east and south tangent axes, with a flat ground datum.
const origin = [-73.97447, 40.76448];
const rad = Math.PI / 180;
const lat0 = origin[1] * rad;
const e2 = 0.00669437999014;
function meridian(lat) {
  const n = 6378137 / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  return [n * Math.cos(lat), n * (1 - e2) * Math.sin(lat)];
}
const [r0, h0] = meridian(lat0);
function project([lon, lat]) {
  const d = (lon - origin[0]) * rad;
  const [r, h] = meridian(lat * rad);
  return [r * Math.sin(d), (r * Math.cos(d) - r0) * Math.sin(lat0) - (h - h0) * Math.cos(lat0)];
}
function inside([x,z], ring) {
  let odd = false;
  for (let i = 1; i < ring.length; i++) {
    const [a,b] = ring[i-1], [c,d] = ring[i];
    if ((b > z) !== (d > z) && x < a + (z-b)*(c-a)/(d-b)) odd = !odd;
  }
  return odd;
}
const rings = borough.the_geom.coordinates.find(p => inside(origin, p[0])).map(r => r.map(project));
const coast = rings[0];
const onLand = p => inside(p, coast) && !rings.slice(1).some(r => inside(p,r));
function extreme(score) {
  return coast.reduce((a,b) => score(a) > score(b) ? a : b);
}
const north = extreme(([,z]) => -z), south = extreme(([,z]) => z);
const farthest = extreme(p => Math.hypot(...p));
const bounds = [extreme(([x]) => -x)[0], north[1], extreme(([x]) => x)[0], south[1]];

// Test each edge direction and keep the tightest enclosing rectangle.
function fit(points) {
  let best, area = Infinity;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i-1][0], dz = points[i][1] - points[i-1][1];
    const len = Math.hypot(dx,dz);
    if (!len) continue;
    const c = dx/len, s = dz/len;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const [x,z] of points) {
      const u = x*c + z*s, v = z*c - x*s;
      left = Math.min(left,u); right = Math.max(right,u);
      top = Math.min(top,v); bottom = Math.max(bottom,v);
    }
    const width = right-left, depth = bottom-top;
    if (width * depth >= area) continue;
    area = width * depth;
    const u = (left+right)/2, v = (top+bottom)/2;
    best = { x: u*c-v*s, z: u*s+v*c, width, depth, c, s };
  }
  return best;
}

const tileSize = 256, stride = 24;
const tiles = new Map();
const audit = { outside: [], placeholder: [], invalid: [], unknownHeight: [], skybridge: [], shorelineCrossing: [] };
let missingGround = 0, split = 0;
const ids = [];
for (const row of rows) {
  const id = Number(row.objectid);
  const parts = row.the_geom?.coordinates;
  if (parts?.length !== 1) throw Error('Review multipart or missing geometry ' + id);
  const points = parts[0][0].map(project);
  const box = fit(points);
  if (!box || box.width <= 0 || box.depth <= 0 || !Object.values(box).every(Number.isFinite)) {
    audit.invalid.push(id);
    continue;
  }
  const { x,z } = box;
  if (!onLand([x,z])) {
    if (!points.some(onLand)) {
      audit.outside.push(id);
      continue;
    }
    audit.shorelineCrossing.push(id);
  }
  if (row.feature_code === '1003') { audit.placeholder.push(id); continue; }
  if (row.feature_code === '2110') { audit.skybridge.push(id); continue; }
  const height = Number(row.height_roof) * 0.3048;
  if (!(height > 0 && Number.isFinite(height))) { audit.unknownHeight.push(id); continue; }
  if (row.ground_elevation == null) missingGround++;
  if (id === towerPlot.objectId) {
    const centre=[tuning.tower.x,tuning.tower.z];
    if (!inside(centre,points) || parts[0].slice(1).some(r=>inside(centre,r.map(project))))
      throw Error('Tower centre must be inside the single replaced footprint');
    continue;
  }
  ids.push(id);
  const pieces = splitFootprint(box, [points,...parts[0].slice(1).map(r => r.map(project))]);
  if (pieces.length > 1) split++;
  for (const piece of pieces) writeBox(piece, id, Number(row.bin), height);
}

function writeBox({x,z,width,depth,c,s}, id, bin, height) {
  const i = Math.floor(x/tileSize), j = Math.floor(z/tileSize);
  const key = i + ',' + j;
  if (!tiles.has(key)) tiles.set(key, { i,j,records: [] });
  // Little endian. Local centimetres, signed normalized basis, roof height in metres.
  const record = Buffer.alloc(stride);
  record.writeUInt32LE(id);
  record.writeUInt32LE(bin,4);
  record.writeUInt16LE(Math.round((x-i*tileSize)*100),8);
  record.writeUInt16LE(Math.round((z-j*tileSize)*100),10);
  record.writeUInt16LE(Math.round(width*100),12);
  record.writeUInt16LE(Math.round(depth*100),14);
  record.writeInt16LE(Math.round(c*32767),16);
  record.writeInt16LE(Math.round(s*32767),18);
  record.writeFloatLE(height,20);
  tiles.get(key).records.push(record);
}

function asset(name, data) {
  const sha256 = sha(data);
  const file = name + '-' + sha256.slice(0,12) + '.bin';
  writeFileSync(out + file, data);
  return { file, sha256, bytes: data.length };
}
const chunks = [], index = [];
let offset = 0;
for (const {i,j,records} of [...tiles.values()].sort((a,b) => a.i-b.i || a.j-b.j)) {
  const bytes = Buffer.concat(records);
  chunks.push(bytes);
  index.push({ i,j,offset,count: records.length,sha256: sha(bytes) });
  offset += bytes.length;
}
// One compressed archive of independently indexed binary tiles for the all-resident preview.
const idHash = sha(ids.sort((a,b) => a-b).join(','));
if (idHash !== towerPlot.inventoryHash)
  throw Error('Building inventory changed. Review accepted IDs before rebuilding.');
const archive = asset('tiles', gzipSync(Buffer.concat(chunks), { level: 9 }));
const shoreline = asset('land', gzipSync(JSON.stringify(rings)));
const counts = Object.fromEntries(Object.entries(audit).map(([k,v]) => [k,v.length]));
const manifest = {
  version: 2, idHash, replacedFootprint: towerPlot.objectId, origin, projection: 'WGS84 tangent plane, X east, Z south, metres, flat ground',
  tileSize, stride, bounds, north, south, farthest, radius: Math.hypot(...farthest),
  sources, counts: { rows: total, buildings: ids.length, boxes: offset/stride, split, tiles: tiles.size, ...counts, missingGround },
  archive, shoreline, tiles: index
};
writeFileSync(out + 'manifest.json', JSON.stringify(manifest));
writeFileSync(out + 'audit.json', JSON.stringify(audit));
writeFileSync(out + 'ATTRIBUTION.md', [
  '# Manhattan map data', '',
  'City of New York via [NYC Open Data](https://data.cityofnewyork.us/stories/s/Terms-of-Use/k9k7-3cje).',
  'NYC Office of Technology and Innovation — [Building Footprints](https://data.cityofnewyork.us/d/5zhs-2jue).',
  'NYC Department of City Planning — [Borough Boundaries](https://data.cityofnewyork.us/d/gthc-hcne).',
  'Unofficial main-island extract, projected to metres and simplified to boxes. Accuracy is not guaranteed.',
  'No third-party game assets or Overture data included.', '',
  '| NYC query | Retrieved UTC | Rows | Bytes | SHA-256 |', '|---|---|---:|---:|---|',
  ...sources.map(s => '| ['+s.file+']('+s.url+') | '+s.fetched+' | '+s.rows+' | '+s.bytes+' | '+s.sha256+' |'), ''
].join('\n'));
console.log(manifest.counts, { bounds, north, south, farthest, radius: manifest.radius, archive, shoreline });
console.log('Build time (ms)', Math.round(performance.now()-start));
// Preserve surface credits when rebuilding only the footprint snapshot.
if (existsSync(out+'midtown.json')) {
  const {sources:midtown}=JSON.parse(readFileSync(out+'midtown.json'));
  appendFileSync(out+'ATTRIBUTION.md',credits(midtown));
}
