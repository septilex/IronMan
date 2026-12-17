import { unpack, type Manifest } from './solids';
import { STYLE_BYTES } from './facade';
import type { LandmarkSite } from './landmarks';
import type { Tile } from './packed';

interface StyleIndex {
  archive: { file: string; sha256: string; bytes: number };
  count: number; stride: number; inventory: string; landmarks: LandmarkSite[];
}

/** Per-box facade styles in archive order, baked by tools/map/build-style.mjs. */
export async function loadStyles(manifest: Manifest & { counts: { boxes: number } }) {
  const response = await fetch('/map/style.json',{ cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('Missing facade styles');
  const index: StyleIndex = await response.json();
  const bytes = new Uint8Array(await unpack(index.archive));
  if (index.stride !== STYLE_BYTES || index.count !== manifest.counts.boxes ||
      bytes.length !== index.count*STYLE_BYTES || index.inventory !== manifest.archive.sha256)
    throw Error('Facade styles do not match the building archive');
  return {
    bytes, landmarks: index.landmarks,
    /** The styles of one tile's records, as a view. */
    slice(tile: Tile) {
      const start = tile.offset/manifest.stride*STYLE_BYTES;
      return bytes.subarray(start,start+tile.count*STYLE_BYTES);
    },
  };
}
export type Styles = Awaited<ReturnType<typeof loadStyles>>;
