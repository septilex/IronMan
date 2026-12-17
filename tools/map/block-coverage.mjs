// Building coverage per city block in the Midtown slice.
// Usage: node tools/map/block-coverage.mjs [--out reports/stage-b/coverage]
// Blocks are land between the city's roadbed polygons. For each block it
// compares the city's own footprints, the footprints the bake accepts and
// the boxes the game actually draws.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync, deflateSync } from 'node:zlib';
import { projector, isPark } from './midtown.mjs';
import { raster, blocksOf } from './coverage-grid.mjs';
import { midtownBake } from '../../src/flight/tuning.ts';

const arg = process.argv.indexOf('--out');
const outDir = arg > 0 ? process.argv[arg + 1] : 'reports/stage-b/coverage';
const manifest = JSON.parse(readFileSync('public/map/manifest.json'));
const project = projector(manifest.origin);
const half = midtownBake.halfTiles * manifest.tileSize;
const pitch = 1;
const grid = raster(half, pitch);
const ROAD = 1, SOURCE = 2, ACCEPTED = 4, DRAWN = 8, PARK = 16, PLAZA = 32, WATER = 64;

const ringsOf = polygon => polygon.map(r => r.map(project));
function paintGeometry(geometry, bit) {
  for (const polygon of geometry.coordinates) grid.paint(ringsOf(polygon), bit);
}
const read = f => JSON.parse(readFileSync(f));
for (const r of read('data/raw/midtown/road.json')) paintGeometry(r.the_geom, ROAD);
for (const r of read('data/raw/midtown/park.json')) if (isPark(r)) paintGeometry(r.the_geom, PARK);
for (const r of read('data/raw/midtown/plaza.json')) paintGeometry(r.the_geom, PLAZA);
for (const r of read('data/raw/midtown/pond.json')) paintGeometry(r.the_geom, WATER);

// The city's current footprints inside the slice, every feature code.
const check = read('data/raw/midtown/footprint-check.json');
const audit = read('public/map/audit.json');
const reason = new Map();
for (const [k, ids] of Object.entries(audit)) if (k !== 'shorelineCrossing') for (const id of ids) reason.set(id, k);
const inventory = new Set();
for (const s of read('data/raw/sources.json').slice(2))
  for (const r of read('data/raw/' + s.file)) inventory.add(Number(r.objectid));
const towerId = manifest.replacedFootprint;
const rowsById = new Map();
for (const r of check) {
  const id = Number(r.objectid);
  rowsById.set(id, r);
  paintGeometry(r.the_geom, SOURCE);
  const why = id === towerId ? 'tower' : !inventory.has(id) ? 'not in snapshot' : reason.get(id);
  if (!why) paintGeometry(r.the_geom, ACCEPTED);
}

// The drawn boxes, decoded from the resident archive.
const archive = gunzipSync(readFileSync('public/map/' + manifest.archive.file));
let boxes = 0;
for (const t of manifest.tiles) {
  if (Math.abs((t.i + 0.5) * manifest.tileSize) > half + manifest.tileSize ||
      Math.abs((t.j + 0.5) * manifest.tileSize) > half + manifest.tileSize) continue;
  for (let k = 0; k < t.count; k++) {
    const o = t.offset + k * manifest.stride;
    const x = archive.readUInt16LE(o + 8) / 100 + t.i * manifest.tileSize;
    const z = archive.readUInt16LE(o + 10) / 100 + t.j * manifest.tileSize;
    const w = archive.readUInt16LE(o + 12) / 200, d = archive.readUInt16LE(o + 14) / 200;
    const c = archive.readInt16LE(o + 16) / 32767, s = archive.readInt16LE(o + 18) / 32767;
    const corner = (a, b) => [x + a * w * c - b * d * s, z + a * w * s + b * d * c];
    grid.paint([[corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]], DRAWN);
    boxes++;
  }
}

const { blocks, labels } = blocksOf(grid, ROAD);
const stats = blocks.map(b => ({ ...b, source: 0, accepted: 0, drawn: 0, park: 0, plaza: 0, water: 0 }));
for (let p = 0; p < labels.length; p++) {
  const id = labels[p];
  if (!id) continue;
  const s = stats[id - 1], v = grid.pixels[p];
  if (v & SOURCE) s.source++;
  if (v & ACCEPTED) s.accepted++;
  if (v & DRAWN) s.drawn++;
  if (v & PARK) s.park++;
  if (v & PLAZA) s.plaza++;
  if (v & WATER) s.water++;
}
// Which excluded or missing footprints touch each block.
const excluded = new Map();
for (const [id, r] of rowsById) {
  const why = id === towerId ? 'tower' : !inventory.has(id) ? 'not in snapshot' : reason.get(id);
  if (!why) continue;
  const [x, z] = project(r.the_geom.coordinates[0][0][0]);
  const i = Math.floor((x + half) / pitch), j = Math.floor((z + half) / pitch);
  if (i < 0 || j < 0 || i >= grid.n || j >= grid.n) continue;
  // Walk to the nearest labelled pixel; a footprint corner can sit on the road line.
  let label = 0;
  for (let r2 = 0; r2 < 6 && !label; r2++)
    for (let dj = -r2; dj <= r2 && !label; dj++) for (let di = -r2; di <= r2 && !label; di++) {
      const u = i + di, v = j + dj;
      if (u >= 0 && v >= 0 && u < grid.n && v < grid.n) label = labels[u + grid.n * v];
    }
  if (!label) continue;
  const list = excluded.get(label) ?? [];
  list.push({ id, bin: r.bin, code: r.feature_code, height: r.height_roof, why });
  excluded.set(label, list);
}

const area = pitch * pitch;
const real = stats.filter(s => s.size * area >= 1500);
const pct = (a, b) => Math.round((100 * a) / b);
const rows = real.map(s => {
  const open = s.park + s.plaza + s.water;
  const land = s.size - open;
  return {
    id: s.id, x: Math.round(s.x), z: Math.round(s.z), area: s.size * area, edge: s.edge,
    open: pct(open, s.size), source: pct(s.source, s.size), accepted: pct(s.accepted, s.size),
    drawn: pct(s.drawn, s.size), sourceOfLand: land > 0 ? pct(s.source, land) : 0,
    excluded: excluded.get(s.id) ?? [],
  };
}).sort((a, b) => a.id - b.id);

const built = rows.filter(r => !r.edge && r.open < 50);
const median = arr => { const a = [...arr].sort((x, y) => x - y); return a[a.length >> 1]; };
const summary = {
  pitch, half, boxes, blocks: rows.length, interior: built.length,
  medianSource: median(built.map(r => r.source)),
  medianDrawn: median(built.map(r => r.drawn)),
};
// Flags: a built-up block the city maps as mostly empty, or where the game
// draws much less than the city maps.
const sparse = built.filter(r => r.source < 35);
const lost = built.filter(r => r.source - r.drawn >= 15);

mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + '/blocks.json', JSON.stringify({ summary, rows }, null, 1));
writeFileSync(outDir + '/blocks.csv', ['id,x,z,area_m2,edge,open_pct,source_pct,accepted_pct,drawn_pct,excluded']
  .concat(rows.map(r => [r.id, r.x, r.z, r.area, r.edge, r.open, r.source, r.accepted, r.drawn,
    r.excluded.map(e => e.id + ':' + e.why).join(' ')].join(','))).join('\n'));

// Picture: road black, open space green, city footprint not drawn red,
// drawn buildings grey, and empty block land coloured by block coverage.
const n = grid.n, img = Buffer.alloc(n * (n * 3 + 1));
const byId = new Map(rows.map(r => [r.id, r]));
for (let j = 0; j < n; j++) {
  img[j * (n * 3 + 1)] = 0;
  for (let i = 0; i < n; i++) {
    const p = i + n * j, v = grid.pixels[p], o = j * (n * 3 + 1) + 1 + i * 3;
    let c = [236, 236, 230];
    const r = byId.get(labels[p]);
    if (v & ROAD) c = [40, 40, 44];
    else if (v & DRAWN) c = [150, 152, 160];
    else if (v & SOURCE) c = [220, 40, 40];
    else if (v & (PARK | PLAZA | WATER)) c = [150, 190, 130];
    else if (r && !r.edge && r.open < 50 && r.source < 35) c = [255, 190, 60];
    img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
  }
}
function png(w, h, raw) {
  const table = Array.from({ length: 256 }, (_, k) => { let c = k; for (let b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = ~0; for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
writeFileSync(outDir + '/blocks.png', png(n, n, img));

console.log(summary);
const show = r => console.log(r.id, '@', r.x, r.z, r.area + 'm²', 'open', r.open + '%', 'city', r.source + '%',
  'accepted', r.accepted + '%', 'drawn', r.drawn + '%', r.excluded.map(e => e.id + ' ' + e.why + ' code ' + e.code).join('; '));
console.log('\nSparse in city data (<35% footprint, built-up interior blocks):');
sparse.forEach(show);
console.log('\nGame draws 15+ points less than city data:');
lost.forEach(show);
