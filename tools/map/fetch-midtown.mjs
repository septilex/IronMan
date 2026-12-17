import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const path='data/raw/midtown/';
await mkdir(path,{recursive:true});
const datasets=[
  ['streets','inkn-q76z','Centerline','the_geom,physicalid,full_street_name,streetwidth,number_travel_lanes,number_park_lanes,trafdir,rw_type,segment_type,from_level_code,to_level_code'],
  ['walk','52n9-sdep','Planimetric Sidewalk'],
  ['road','i36f-5ih7','Planimetric Roadbed'],
  ['plaza','ue2e-9jm2','Planimetric Public Plazas'],
  ['park','y6ja-fw4f','Planimetric Open Space (Parks)'],
  ['pond','pjs3-c3z5','Planimetric Hydrography'],
  ['median','ees7-4ufv','Planimetric Median'],
];
const bounds="intersects(the_geom,'POLYGON ((-73.988 40.754,-73.961 40.754,-73.961 40.775,-73.988 40.775,-73.988 40.754))')";
const sources=await Promise.all(datasets.map(async ([key,id,name,columns='*'])=>{
  const url='https://data.cityofnewyork.us/resource/'+id+'.json?'+new URLSearchParams({$query:'select '+columns+' where '+bounds+' order by :id limit 10000'});
  const response=await fetch(url,{signal:AbortSignal.timeout(120000)});
  if (!response.ok) throw Error(key+' '+await response.text());
  const data=Buffer.from(await response.arrayBuffer());
  const rows=JSON.parse(data).length;
  if (!rows||rows>=10000) throw Error('Incomplete '+key);
  await writeFile(path+key+'.json',data);
  console.log(key,rows,data.length);
  return {key,name,id,url,rows,fetched:new Date().toISOString(),sha256:createHash('sha256').update(data).digest('hex')};
}));
await writeFile(path+'sources.json',JSON.stringify(sources,null,2));
