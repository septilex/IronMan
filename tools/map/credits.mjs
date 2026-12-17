const heading='## Midtown surface data';
export function credits(sources){
return ['','',heading,'',
'City of New York, NYC Open Data. Local tangent-plane extract. Distances in metres.',
'Road markings and cover locations are procedural interpretations of Centerline widths, junctions and lane counts. They are not an inventory of installed equipment. Park land cover is simplified.','',
'| Dataset | Retrieved UTC | Rows | Snapshot SHA-256 |',
'|---|---|---:|---|',...sources.map(s=>'| ['+s.name+'](https://data.cityofnewyork.us/d/'+s.id+') · [query]('+s.url+') | '+s.fetched+' | '+s.rows+' | '+s.sha256+' |'),''].join('\n');
}
