import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export const manifest = JSON.parse(readFileSync('public/map/manifest.json','utf8'));
const archive = readFileSync('public/map/'+manifest.archive.file);
if (createHash('sha256').update(archive).digest('hex') !== manifest.archive.sha256)
  throw Error('Map checksum mismatch');
export const bytes = new Uint8Array(gunzipSync(archive));
