import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = 'data/raw';
await mkdir(root, { recursive: true });
const buildings = '5zhs-2jue';
const filter = 'where bin between 1000000 and 1999999';

async function get(id, query, file) {
  const url = 'https://data.cityofnewyork.us/resource/' + id + '.json?' +
    new URLSearchParams({ $query: query });
  const response = await fetch(url, { signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw new Error(url + ' ' + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  const parsed = JSON.parse(data);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const fetched = new Date().toISOString();
  await writeFile(root + '/' + file, data);
  console.log(file, parsed.length, data.length);
  return { file, id, url, fetched, sha256, bytes: data.length, rows: parsed.length };
}

const count = await get(buildings, 'select count(*) ' + filter, 'count.json');
const total = Number(JSON.parse(await readFile(root + '/count.json'))[0].count);
const shore = await get('gthc-hcne', "select * where boroname='Manhattan'", 'shore.json');
const pages = [];
const limit = 5000;
for (let offset = 0; offset < total; offset += limit) {
  pages.push(get(buildings, 'select bin,objectid,doitt_id,feature_code,height_roof,ground_elevation,the_geom ' +
    filter + ' order by objectid limit ' + limit + ' offset ' + offset, 'buildings-' + offset + '.json'));
}
const sources = await Promise.all(pages);
if (sources.reduce((n, s) => n + s.rows, 0) !== total) throw new Error('Incomplete snapshot');
await writeFile(root + '/sources.json', JSON.stringify([count, shore, ...sources], null, 2));
