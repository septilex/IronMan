// Serve only the production build, never the reference directory.
// Start with node tools/map/stage-a.mjs. Pass --run to follow the survey with one valid route.
// Use --fix for the screenshot-only pass in reports/stage-a-fix.
import { preview } from 'vite';
import { existsSync,readFileSync,writeFileSync,mkdirSync,appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const open=process.argv.includes('--open');
const port=open?4199:4198;
const origin='http://127.0.0.1:'+port;
const fix=process.argv.includes('--fix');
const id=randomUUID(),dir=fix?'reports/stage-a-fix/':'reports/stage-a/';
const shots=dir+'shots/';
mkdirSync(shots,{recursive:true});
const session=dir+new Date().toISOString().replace(/[:.]/g,'-')+'.jsonl';
const liveFile='data/raw/stage-run-'+id;
const build=()=>readFileSync('dist/index.html','utf8');
const revision=()=>build().match(/src="([^"]+\.js)"/)?.[1];
const run=()=>process.argv.includes('--run')||existsSync(liveFile);

function capture(id,version) {
  const path='/capture/'+id+'/';
  const params=new URLSearchParams(location.search);
  const measuring=params.has('single');
  const message="keep this window in front, don't touch the PC";
  const notify=(kind,details)=>navigator.sendBeacon(path+'event',JSON.stringify({kind,...details}));
  const status=document.createElement('p');
  status.style.cssText='position:fixed;z-index:6000;left:50%;transform:translateX(-50%);top:0;padding:10px 20px;background:#132537;color:#fff;font:15px system-ui';
  const show=text=>{status.textContent=text;document.body.append(status);};
  async function watch() {
    try {
      const command=await (await fetch(path+'status',{cache:'no-store'})).json();
      if(command.version!==version) {location.replace('/?survey=slice');return;}
      if(command.finish){location.replace('/finished');return;}
      if(command.run&&document.hasFocus()&&!document.hidden) {location.replace('/?route=1&single');return;}
    } catch { /* the bundle may be rebuilding */ }
    setTimeout(watch,1600);
  }
  const report=(msg)=>notify('error',{msg:String(msg).slice(0,1300)});
  addEventListener('error',e=>report(e.message));
  addEventListener('unhandledrejection',e=>report(e.reason));
  const error=console.error;
  console.error=(...args)=>{error(...args);report(args.join(' '));};
  let lock,done=false,invalid=false,previous;
  async function wake() {
    try {lock=await navigator.wakeLock.request('screen');notify('wake',{held:!lock.released});}
    catch {notify('wake',{held:false});}
  }
  function release(){if(lock&&!lock.released) void lock.release().catch(()=>{});}
  addEventListener('pagehide',release,{once:true});
  void wake();
  notify('page',{version,measuring,webgl:params.has('webgl'),browser:navigator.userAgent});
  if(!measuring) {
    addEventListener('slice-image',({detail:d})=>{
      d.pending.push(fetch(path+d.backend+'-'+d.name,{method:'POST',body:d.capture}).then(r=>{
        if(!r.ok) throw Error('Capture failed');
      }));
    });
    addEventListener('slice-ready',({detail:d})=>{
      notify('views',d);
      if(!params.has('webgl')) location.replace('/?survey=slice&webgl');
      else {
        release();show('Survey complete');
        void watch();
      }
    });
    return;
  }
  console.log(message);
  addEventListener('DOMContentLoaded',()=>show(message));
  function retry() {
    if (!document.hasFocus()||document.hidden) {setTimeout(retry,500);return;}
    location.reload();
  }
  function invalidate(reason,ms) {
    if(done||invalid) return;
    invalid=true;
    notify('invalid',{reason,ms});
    show('INVALID · '+reason+' · Will retry automatically in the foreground');
    setTimeout(retry,1000);
  }
  addEventListener('blur',()=>invalidate('lost focus'));
  document.addEventListener('visibilitychange',()=>{if(document.hidden) invalidate('hidden');});
  function monitor(t) {
    if(done||invalid) return;
    if(previous!==undefined&&t-previous>1000) invalidate('system suspend',t-previous);
    if(document.hidden||!document.hasFocus()) invalidate('background');
    previous=t;
    requestAnimationFrame(monitor);
  }
  addEventListener('game-ready',({detail})=>{
    notify('ready',detail);
    if(!invalid) status.remove();
    requestAnimationFrame(monitor);
  });
  addEventListener('route-result',async({detail:r})=>{
    if(r.worst>1000) invalidate('system suspend',r.worst);
    if(r.hidden||document.hidden||!document.hasFocus()) invalidate('background');
    if(invalid||done) return;
    done=true;
    const response=await fetch(path+'result',{method:'POST',body:JSON.stringify(r)});
    release();
    if(!response.ok) throw Error('Could not save the result');
    location.replace('/finished');
  });
}

const server=await preview({preview:{host:'127.0.0.1',port,open,strictPort:true},plugins:[{
  name:'stage-a-validation',
  configurePreviewServer(s) {
    s.middlewares.use(async(req,res,next)=>{
      const path=req.url.split('?')[0];
      if(path==='/') {
        if(!req.url.includes('?')) {res.writeHead(302,{location:'/?survey=slice'}).end();return;}
        res.setHeader('content-type','text/html; charset=utf-8');
        res.setHeader('cache-control','no-store');
        return res.end(build().replace('<head>','<head><script>('+capture.toString()+')('+JSON.stringify(id)+','+JSON.stringify(revision())+')</script>'));
      }
      if(path==='/finished') {
        res.setHeader('content-type','text/html');
        res.end('<body style="padding:8%;color:white;background:#132537;font:24px system-ui">Stage A complete. The results have been saved locally. You can close this window.</body>');
        setTimeout(()=>server.close(),1500);
        return;
      }
      if(!path.startsWith('/capture/'+id+'/')) return next();
      const target=path.split('/').at(-1);
      if(target==='status') {
        if(!existsSync('dist/index.html')) return res.writeHead(503).end();
        res.setHeader('cache-control','no-store');
        return res.end(JSON.stringify({version:revision(),run:!fix&&run(),finish:fix}));
      }
      if(req.method!=='POST'||req.headers.origin!==origin) return res.writeHead(403).end();
      const parts=[];
      let size=0;
      for await (const chunk of req) {
        size+=chunk.length;
        if(size>12*1024*1024) return res.writeHead(413).end();
        parts.push(chunk);
      }
      const data=Buffer.concat(parts);
      const log=row=>appendFileSync(session,JSON.stringify({time:new Date().toISOString(),...row})+'\n');
      if(target==='event'||target==='result') {
        const row=JSON.parse(data.toString());
        if(target==='result') {
          if(row.hidden||row.worst>1000||row.metres<46000) return res.writeHead(400).end();
          log({kind:'valid',fps:row.fps,worst:row.worst});
          writeFileSync(dir+'route.json',JSON.stringify(row,null,2)+'\n');
        } else log(row);
      } else if(/^(WebGPU|WebGL)-(map|roof|street|midtown|aerial|tower|river|park)$/.test(target)&&data.readUInt32BE()===0x89504e47) {
        writeFileSync(shots+target+'.png',data);
      } else return res.writeHead(400).end();
      res.writeHead(204).end();
    });
  }
}]});
console.log(origin,session,liveFile);
if(!fix) console.log("keep this window in front, don't touch the PC");
