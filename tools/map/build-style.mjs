// Bake per-box facade styles and landmark sites, in archive order.
// Usage: node tools/map/build-style.mjs   (after npm run build:map and fetch-life.mjs)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { projector } from './midtown.mjs';
import { styleBytes, HIDDEN, STYLE_BYTES } from '../../src/world/facade.ts';
import { LANDMARKS } from '../../src/world/landmarks.ts';

const sha = b => createHash('sha256').update(b).digest('hex');
const out = 'public/map/', raw = 'data/raw/life/';
const manifest = JSON.parse(readFileSync(out + 'manifest.json'));
const archive = gunzipSync(readFileSync(out + manifest.archive.file));
const sources = JSON.parse(readFileSync(raw + 'sources.json'));
function read(key) {
  const s = sources.find(s => s.key === key);
  const data = readFileSync(raw + key + '.json');
  if (sha(data) !== s.sha256) throw Error('Changed ' + key);
  return JSON.parse(data);
}
const lots = new Map();
for (const r of read('pluto')) lots.set(String(Math.round(Number(r.bbl))), r);
const attrs = new Map();
for (const r of read('footprint-attrs')) attrs.set(Number(r.objectid), r);

const count = manifest.counts.boxes, stride = manifest.stride, size = manifest.tileSize;
const styles = new Uint8Array(count * STYLE_BYTES);
const tally = new Array(10).fill(0);
let known = 0, classed = 0;
const boxes = [];
for (const tile of manifest.tiles) for (let n = 0; n < tile.count; n++) {
  const p = tile.offset + n * stride, k = p / stride;
  const id = archive.readUInt32LE(p), height = archive.readFloatLE(p + 20);
  const a = attrs.get(id);
  const lot = a && lots.get(String(Math.round(Number(a.base_bbl))));
  const year = Number(a?.construction_year) || Number(lot?.yearbuilt) || 0;
  if (year) known++;
  if (lot?.bldgclass) classed++;
  styleBytes(id, lot?.bldgclass ?? '', year, Number(lot?.numfloors) || 0, height, styles, k * STYLE_BYTES);
  tally[styles[k * STYLE_BYTES]]++;
  const a16 = archive.readInt16LE(p + 16), b16 = archive.readInt16LE(p + 18), len = Math.hypot(a16, b16);
  boxes.push({ k, id, height, x: tile.i * size + archive.readUInt16LE(p + 8) / 100, z: tile.j * size + archive.readUInt16LE(p + 10) / 100,
    w: archive.readUInt16LE(p + 12) / 100, d: archive.readUInt16LE(p + 14) / 100, c: a16 / len, s: b16 / len });
}

// The tallest footprint containing each landmark point is drawn by hand instead.
const project = projector(manifest.origin);
const landmarks = LANDMARKS.map(l => {
  const [x, z] = project([l.lon, l.lat]);
  const inside = boxes.filter(b => {
    const u = (x - b.x) * b.c + (z - b.z) * b.s, v = (z - b.z) * b.c - (x - b.x) * b.s;
    return Math.abs(u) <= b.w / 2 + 30 && Math.abs(v) <= b.d / 2 + 30 && b.height > 150;
  });
  if (!inside.length) throw Error('No footprint at ' + l.key);
  const top = inside.reduce((a, b) => (b.height > a.height ? b : a));
  const parts = boxes.filter(b => b.id === top.id);
  for (const b of parts) styles[b.k * STYLE_BYTES] = HIDDEN;
  const big = parts.reduce((a, b) => (b.w * b.d > a.w * a.d ? b : a));
  // Fit one frame around every part of the footprint.
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const b of parts) for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const px = b.x + b.c * su * b.w / 2 - b.s * sv * b.d / 2, pz = b.z + b.s * su * b.w / 2 + b.c * sv * b.d / 2;
    const u = (px - big.x) * big.c + (pz - big.z) * big.s, v = (pz - big.z) * big.c - (px - big.x) * big.s;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  console.log(l.key, 'footprint', top.id, 'parts', parts.length, 'roof in data', top.height.toFixed(1), 'm');
  return { key: l.key, id: top.id, x: big.x + big.c * cu - big.s * cv, z: big.z + big.s * cu + big.c * cv,
    width: u1 - u0, depth: v1 - v0, c: big.c, s: big.s, height: top.height, roof: l.roof, tip: l.tip };
});

const packed = gzipSync(Buffer.from(styles), { level: 9 });
const file = 'styles-' + sha(packed).slice(0, 12) + '.bin';
writeFileSync(out + file, packed);
writeFileSync(out + 'style.json', JSON.stringify({
  archive: { file, sha256: sha(packed), bytes: packed.length }, count, stride: STYLE_BYTES,
  inventory: manifest.archive.sha256, landmarks,
  sources: sources.map(({ key, name, id, url, rows, fetched, sha256 }) => ({ key, name, id, url, rows, fetched, sha256 })),
}));
const attr = out + 'ATTRIBUTION.md';
const text = readFileSync(attr, 'utf8').split('\n## Island-wide look data')[0].trimEnd();
writeFileSync(attr, text + '\n\n## Island-wide look data\n\nCity of New York via NYC Open Data. Used for facade classes, streets, parks and trees. ' +
  'Landmark heights from the CTBUH Skyscraper Center.\n\n| Dataset | Query | Retrieved UTC | Rows | SHA-256 |\n|---|---|---|---:|---|\n' +
  sources.map(s => '| ' + s.name + ' (' + s.id + ') | [first page](' + s.url + ') | ' + s.fetched + ' | ' + s.rows + ' | ' + s.sha256 + ' |').join('\n') + '\n');
console.log({ count, known, classed, tally, file, bytes: packed.length });
