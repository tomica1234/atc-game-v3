import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';

const root=path.resolve('dist/aircraft-preview');
const catalog=JSON.parse(await fs.readFile(path.join(root,'catalog.json'),'utf8'));
const shard=Number(process.argv[2]||0), count=Number(process.argv[3]||4);
const out=path.resolve('aircraft-audit',String(shard));await fs.mkdir(out,{recursive:true});
const mime={'.html':'text/html','.json':'application/json','.js':'text/javascript','.glb':'model/gltf-binary','.png':'image/png','.webp':'image/webp'};
const server=http.createServer(async(req,res)=>{try{let file=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(file==='/')file='/index.html';const target=path.resolve(root,'.'+file);if(!target.startsWith(root+path.sep))throw Error('path');const data=await fs.readFile(target);res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream'});res.end(data);}catch{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1100,height:760}});
await page.route('https://cdn.jsdelivr.net/npm/three@*/**',async route=>{
 const url=new URL(route.request().url());const relative=url.pathname.split('/').slice(3).join('/');
 const filename=path.resolve('node_modules/three',relative);
 try{await route.fulfill({status:200,contentType:'application/javascript',body:await fs.readFile(filename)});}catch{await route.continue();}
});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',msg=>{if(msg.type()==='error'&&/shader|WebGLProgram/i.test(msg.text()))errors.push(msg.text().slice(0,600));});
const results=[];
const status=()=>page.locator('#status').innerText();
// Balance screenshot work by the number of paints on each model.
const work = catalog.models.map(model => ({
 model, paints: catalog.liveries.filter(l => l.model === model.id),
})).sort((a,b)=>b.paints.length-a.paints.length);
const loads = Array(count).fill(0);
for(const {model:m,paints} of work){
 const bucket=loads.indexOf(Math.min(...loads));
 loads[bucket]+=1+4*paints.length;
 if(bucket!==shard)continue;
 const start=errors.length;
 try{
  await page.goto(base+'/?model='+m.id+'&experimental=1',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(id=>document.body.dataset.modelReady===id||document.querySelector('#status')?.dataset.error==='true',m.id,{timeout:45000});
  if(await page.locator('body').getAttribute('data-model-ready')!==m.id)throw Error(await status());
  const slots=JSON.parse(await page.locator('body').getAttribute('data-slots')||'[]');
  console.log('MODEL',m.id,'SLOTS',JSON.stringify(slots));results.push({model:m.id,kind:'model',ok:true,slots});
  await page.locator('[data-view="side"]').click();await page.waitForTimeout(150);
  await page.locator('#stage').screenshot({path:path.join(out,m.id+'-original.png')});
  for(const l of paints){
   const n=errors.length;
   try{
    await page.selectOption('#paint',l.id);
    await page.waitForFunction(id=>document.body.dataset.paintReady===id||document.querySelector('#status')?.dataset.error==='true',l.id,{timeout:22000});
    await page.waitForTimeout(80);
    const ok=await page.locator('body').getAttribute('data-paint-ready')===l.id&&errors.length===n;
    const result={model:m.id,id:l.id,kind:l.kind||'texture',ok,status:await status(),errors:errors.slice(n)};
    results.push(result);console.log('PAINT',JSON.stringify(result));
    if(ok){
    await page.locator('#stage').screenshot({path:path.join(out,m.id+'-'+l.id+'.png')});
    for(const view of ['opposite','perspective','top']){
      await page.locator('[data-view="'+view+'"]').click();
      await page.waitForTimeout(100);
      await page.locator('#stage').screenshot({path:path.join(out,m.id+'-'+l.id+'--'+view+'.png')});
    }
    await page.locator('[data-view="side"]').click();await page.waitForTimeout(100);
   }
   }catch(e){const result={model:m.id,id:l.id,kind:l.kind||'texture',ok:false,status:String(e),errors:errors.slice(n)};results.push(result);console.log('PAINT',JSON.stringify(result));}
  }
 }catch(e){const result={model:m.id,kind:'model',ok:false,status:String(e),errors:errors.slice(start)};results.push(result);console.log('MODEL_ERROR',JSON.stringify(result));}
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(results,null,2));
}
const failed=results.filter(x=>!x.ok);console.log('AUDIT_SUMMARY',JSON.stringify({shard,checked:results.length,failed:failed.length}));await browser.close();server.close();
if(failed.length)process.exitCode=1;
