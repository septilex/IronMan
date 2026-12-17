// Island-wide NYC Open Data for facades, streets, parks and trees.
// Usage: node tools/map/fetch-life.mjs   (writes data/raw/life/, pinned by SHA-256)
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const path = 'data/raw/life/';
await mkdir(path, { recursive: true });
const box = "'POLYGON ((-74.03 40.68,-73.90 40.68,-73.90 40.885,-74.03 40.885,-74.03 40.68))'";
const datasets = [
  ['footprint-attrs', '5zhs-2jue', 'Building Footprints (attributes)', 'objectid,construction_year,base_bbl',
    'bin between 1000000 and 1999999', 'objectid'],
  ['pluto', '64uk-42ks', 'Primary Land Use Tax Lot Output (PLUTO)', 'bbl,bldgclass,yearbuilt,numfloors',
    "borough='MN'", 'bbl'],
  ['centerline', 'inkn-q76z', 'Centerline', 'the_geom,physicalid,full_street_name,streetwidth,number_travel_lanes,number_park_lanes,trafdir,rw_type,from_level_code,to_level_code',
    "boroughcode='1'", 'physicalid'],
  ['parks', 'y6ja-fw4f', 'Planimetric Open Space (Parks)', 'the_geom,feat_code,parknum,park_name,landuse',
    'intersects(the_geom,' + box + ')', ':id'],
  ['trees', 'uvpi-gqnh', '2015 Street Tree Census', 'tree_id,latitude,longitude,tree_dbh,status',
    "boroname='Manhattan'", 'tree_id'],
];
const page = 10000;
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      if (attempt >= 4) throw Error(response.status + ' ' + (await response.text()).slice(0, 200));
    } catch (error) { if (attempt >= 4) throw error; }
    await new Promise(r => setTimeout(r, 4000 * (attempt + 1)));
  }
}
const sources = [];
for (const [key, id, name, columns, where, order] of datasets) {
  const rows = [];
  const urls = [];
  for (let offset = 0; ; offset += page) {
    const url = 'https://data.cityofnewyork.us/resource/' + id + '.json?' + new URLSearchParams({
      $query: 'select ' + columns + ' where ' + where + ' order by ' + order + ' limit ' + page + ' offset ' + offset });
    const part = JSON.parse(await get(url));
    urls.push(url);
    rows.push(...part);
    if (part.length < page) break;
  }
  if (!rows.length) throw Error('Empty ' + key);
  const data = Buffer.from(JSON.stringify(rows));
  await writeFile(path + key + '.json', data);
  console.log(key, rows.length, data.length);
  sources.push({ key, name, id, url: urls[0], pages: urls.length, rows: rows.length,
    fetched: new Date().toISOString(), sha256: createHash('sha256').update(data).digest('hex') });
}
await writeFile(path + 'sources.json', JSON.stringify(sources, null, 2));
