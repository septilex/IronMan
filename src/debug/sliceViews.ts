import * as T from 'three/webgpu';
import type {Island} from '../world/island';
import {spawnTower} from '../world/testWorld';
import {surfaces,tuning} from '../flight/tuning';
import type {Stream} from '../world/stream';
import type {Sky} from '../world/sky';

// Dedicated survey lens, never installed on the gameplay camera or chase rig.
export async function sliceViews(renderer:T.WebGPURenderer,scene:T.Scene,island:Island,stream?:Stream,sky?:Sky) {
  const {x,z,height:h}=spawnTower;
  const views:[string,number,T.Vector3,T.Vector3][]=[
    ['map',0,new T.Vector3(0,1600,0),new T.Vector3()],
    ['roof',60,new T.Vector3(x-4,h+26,z+32),new T.Vector3(x,h+3,z+2)],
    ['tower',57,new T.Vector3(x+155,h-52,z+223),new T.Vector3(x,h-95,z)],
    ['street',66,new T.Vector3(196,3.4,511),new T.Vector3(122,6,598)],
    ['midtown',58,new T.Vector3(196,200,552),new T.Vector3(201,0,462)],
    ['aerial',61,new T.Vector3(x+252,500,z+307),new T.Vector3(x-50,0,z-67)],
    ['river',58,new T.Vector3(1830,12,90),new T.Vector3(1915,1,-80)],
    ['park',61,new T.Vector3(-330,125,-480),new T.Vector3(-135,0,-274)],
    // Island-wide look: Empire State from the north-east, low rooftops, downtown, Midtown canyon.
    ['esb',50,new T.Vector3(-480,430,1290),new T.Vector3(-945,300,1781)],
    ['rooftops',62,new T.Vector3(-1250,95,1350),new T.Vector3(-1450,25,1620)],
    ['downtown',55,new T.Vector3(-2450,420,4550),new T.Vector3(-3288,240,5745)],
    ['canyon',60,new T.Vector3(196,70,511),new T.Vector3(-95,25,1036)],
    ['uptown',58,new T.Vector3(300,650,-400),new T.Vector3(1900,0,-6200)],
  ];
  const only=new URLSearchParams(location.search).get('views')?.split(',');
  const perspective=new T.PerspectiveCamera(54,16/9,0.3,4000);
  const map=new T.OrthographicCamera(-1024,1024,1024,-1024,1,4000);
  map.up.set(0,0,-1);
  const backend='isWebGPUBackend' in renderer.backend?'WebGPU':'WebGL';
  const device=(renderer.backend as {device?:{queue:{onSubmittedWorkDone():Promise<void>}}}).device;
  const haze=tuning.midtown.haze;
  const fog=new T.Fog(surfaces.sky,haze.near,haze.far);
  renderer.setPixelRatio(1);
  renderer.setSize(1920,1080,false);
  renderer.domElement.style.cssText='width:100vw;height:100vh';
  document.getElementById('readout')!.hidden=true;
  island.updateStage(true);
  for(const [name,fov,at,target] of views) {
    if(only&&!only.includes(name)) continue;
    // Stream the detailed tiles around the view before capturing it.
    if(stream) for(let k=0;k<400;k++) {
      stream.update(at,new T.Vector3(),false);
      if(stream.idle&&k>3) break;
      await device?.queue.onSubmittedWorkDone();
      await new Promise(requestAnimationFrame);
    }
    const lens=name==='map'?map:perspective;
    scene.fog=lens===map||sky?null:fog;
    renderer.setSize(lens===map?2048:1920,lens===map?2048:1080,false);
    perspective.fov=fov;
    lens.position.copy(at);lens.lookAt(target);
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    sky?.update(lens,target.clone().lerp(at,0.5));
    if(sky&&lens===map) scene.fogNode=null;
    renderer.render(scene,lens);
    await device?.queue.onSubmittedWorkDone();
    await new Promise(requestAnimationFrame);
    renderer.render(scene,lens);
    const capture=await new Promise<Blob>((resolve,reject)=>renderer.domElement.toBlob(
      data=>data?resolve(data):reject(Error('Screenshot failed')),'image/png'));
    const pending:Promise<void>[]=[];
    window.dispatchEvent(new CustomEvent('slice-image',{detail:{name,backend,capture,pending}}));
    await Promise.all(pending);
  }
  window.dispatchEvent(new CustomEvent('slice-ready',{detail:{backend}}));
}
