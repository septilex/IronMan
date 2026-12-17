import { towerPlot } from '../flight/tuning';
import { Quaternion, Vector3 } from 'three/webgpu';
import { islandTower, type BoxSpec } from './testWorld';

type Asset = { file: string; sha256: string; bytes: number };
export interface Manifest {
  origin: [number,number];
  version: number;
  stride: number;
  tileSize: number;
  archive: Asset;
  shoreline: Asset;
  tiles: { i: number; j: number; offset: number; count: number }[];
  north: [number,number];
  south: [number,number];
  counts: { buildings: number; boxes: number; tiles: number };
}
export type Progress = (stage: string, done: number, total: number) => Promise<void>;
export interface Solid extends BoxSpec { id: number; rotation: Quaternion }
export const towerSolid: Solid = { ...islandTower, id: 0, rotation: new Quaternion() };
const up = new Vector3(0,1,0);

async function digest(bytes: ArrayBuffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash,b => b.toString(16).padStart(2,'0')).join('');
}

export async function unpack(asset: Asset): Promise<ArrayBuffer> {
  const response = await fetch('/map/' + asset.file, { cache: 'no-cache', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error('Missing ' + asset.file);
  const data = await response.arrayBuffer();
  if (data.byteLength !== asset.bytes || await digest(data) !== asset.sha256)
    throw Error('Corrupt ' + asset.file);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function decodeSolids(manifest: Manifest, archive: ArrayBuffer, progress: Progress) {
  const { tiles, stride, tileSize, counts } = manifest;
  if (manifest.version !== 2 || tileSize !== 256 || stride !== 24 || tiles.length !== counts.tiles ||
      archive.byteLength !== counts.boxes * stride || counts.buildings !== 44437)
    throw Error('Wrong map revision or missing collision records');
  const data = new DataView(archive);
  const ids = new Set<number>();
  let offset = 0;
  const keys = new Set<string>();
  for (const tile of tiles) {
    const key = tile.i+','+tile.j;
    if (keys.has(key) || !Number.isInteger(tile.i) || !Number.isInteger(tile.j) ||
        !Number.isInteger(tile.count) || tile.count <= 0 || tile.offset !== offset)
      throw Error('Invalid collision tile ' + key);
    keys.add(key);
    for (let n = 0; n < tile.count; n++, offset += stride) {
      ids.add(data.getUint32(offset,true));
      const height = data.getFloat32(offset+20,true);
      const norm = Math.hypot(data.getInt16(offset+16,true),data.getInt16(offset+18,true));
      if (Math.abs(norm-32767)>1 || !data.getUint16(offset+12,true) || !data.getUint16(offset+14,true) ||
          !Number.isFinite(height) || height <= 0) throw Error('Invalid box at ' + offset);
    }
    if (keys.size % 128 === 0) await progress('Checking tiles',keys.size,tiles.length);
  }
  const accepted = new TextEncoder().encode([...ids].sort((a,b) => a-b).join(','));
  if (offset !== archive.byteLength || ids.size !== counts.buildings || await digest(accepted.buffer) !== towerPlot.inventoryHash)
    throw Error('Missing or unexpected island building ID');

  // Re-read the same packed records for each consumer. No long-lived object per box.
  function* boxes(): Generator<Solid> {
    for (const tile of tiles) {
      for (let n = 0; n < tile.count; n++) {
        const p = tile.offset+n*stride;
        const angle = Math.atan2(data.getInt16(p+18,true),data.getInt16(p+16,true));
        yield {
          id: data.getUint32(p,true),
          x: Math.fround(tile.i*tileSize+data.getUint16(p+8,true)/100),
          z: Math.fround(tile.j*tileSize+data.getUint16(p+10,true)/100),
          width: Math.fround(data.getUint16(p+12,true)/100),
          depth: Math.fround(data.getUint16(p+14,true)/100),
          height: data.getFloat32(p+20,true),
          rotation: new Quaternion().setFromAxisAngle(up,-angle),
        };
      }
    }
    yield towerSolid;
  }
  ids.add(towerSolid.id);
  return { manifest, ids, boxes, boxCount: counts.boxes+1, archive };
}
export type Inventory = Awaited<ReturnType<typeof decodeSolids>>;

export async function readSolids(progress: Progress) {
  const response = await fetch('/map/manifest.json',{ cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Missing map manifest');
  const manifest: Manifest = await response.json();
  return decodeSolids(manifest,await unpack(manifest.archive),progress);
}

export async function retryUntilReady<T>(load: () => Promise<T>, retry: (message: string) => Promise<void>) {
  for (;;) {
    try { return await load(); }
    catch (error) { await retry(String(error)); }
  }
}
