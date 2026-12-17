// Run after npm run build. Only the local benchmark server injects the recorder.
import { preview } from 'vite';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const id=randomUUID();
const dir='reports/phase-1c/'+new Date().toISOString().replace(/[:.]/g,'-');
mkdirSync(dir,{recursive:true});
const html=readFileSync('dist/index.html','utf8');
function recorder(id) {
  const endpoint='/results/'+id;
  const send=(kind,fields)=>navigator.sendBeacon(endpoint,JSON.stringify({kind,...fields}));
  const route=Number(new URL(location.href).searchParams.get('route'));
  const reload=Number(sessionStorage.getItem('reload')??0);
  // Only on this explicit test page. The browser releases the lock on
  // navigation or loss of visibility. Do not change Windows power settings.
  let lock;
  let finished=false;
  async function holdScreen() {
    try {
      lock=await navigator.wakeLock.request('screen');
      if (finished) { await lock.release(); return; }
      send('wake',{route,reload,held:!lock.released});
      lock.addEventListener('release',()=>{
        if (!finished) send('wake',{route,reload,held:false});
      });
    } catch { send('wake',{route,reload,held:false}); }
  }
  function releaseScreen() {
    finished=true;
    if (lock && !lock.released) void lock.release().catch(()=>{});
  }
  const heap=()=>performance.memory?.usedJSHeapSize/1048576;
  let peak=0,first=0,initial=0,backend,startup;
  let hidden=document.hidden;
  document.addEventListener('visibilitychange',()=>{hidden ||= document.hidden;});
  addEventListener('error',e=>send('error',{message:e.message}));
  addEventListener('unhandledrejection',e=>send('error',{message:String(e.reason)}));
  send('start',{route,reload,browser:navigator.userAgent});
  void holdScreen();
  addEventListener('pagehide',releaseScreen,{once:true});
  addEventListener('game-ready',e=>{
    ({backend,startup}=e.detail);
    initial=heap();
    send('ready',{backend,startup,initial,route,reload});
    if (route) return;
    requestAnimationFrame(function sample(t) {
      if (!first) first=t;
      const current=heap();
      peak=Math.max(current,peak);
      if (t-first<6000) return requestAnimationFrame(sample);
      send('roof',{reload,backend,startup,initial,peak,end:current,hidden,elapsed:t-first,
        navigation:performance.getEntriesByType('navigation')[0].type});
      if (reload<5) {
        sessionStorage.setItem('reload',String(reload+1));
        location.reload();
      } else location.replace('/?route=1');
    });
  });
  addEventListener('route-result',e=>{
    releaseScreen();
    send('route',{backend,...e.detail});
    if (e.detail.pass===3) {
      document.title='Benchmark complete';
      setTimeout(()=>location.replace('about:blank'),1200);
    }
  });
}
const page=html.replace('<head>','<head><script>('+recorder.toString()+')('+JSON.stringify(id)+')</script>');
const records=[];
const server=await preview({preview:{host:'127.0.0.1',port:4197,strictPort:true},plugins:[{
  name:'local-measurement',
  configurePreviewServer(s) {
    s.middlewares.use((req,res,next)=>{
      const path=req.url.split('?')[0];
      if (path==='/' && req.method==='GET') {
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.setHeader('Cache-Control','no-store');
        return res.end(page);
      }
      if (path!=='/results/'+id || req.method!=='POST' || req.headers.origin!=='http://127.0.0.1:4197') return next();
      let body='';
      req.on('data',chunk=>{ if(body.length<65536) body+=chunk; });
      req.on('end',()=>{
        try {
          const row={time:new Date().toISOString(),...JSON.parse(body)};
          records.push(row);
          writeFileSync(dir+'/samples.json',JSON.stringify(records,null,2)+'\n');
          console.log(row.kind,row.pass??row.route??row.reload,row.startup??row.message??'',row.worst??'');
          if (row.kind==='route' && (row.pass===3 || row.hidden)) setTimeout(()=>server.close(),3000);
          res.writeHead(204).end();
        } catch { res.writeHead(400).end(); }
      });
    });
  }
}]});
console.log(dir,'http://127.0.0.1:4197/');
