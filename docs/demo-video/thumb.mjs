// Clean frames of the video's factory scene, with no captions, for the thumbnails: node thumb.mjs t1 t2…
import p from 'puppeteer-core';import fs from'fs';import http from'http';
const ty={js:'text/javascript',html:'text/html',json:'application/json',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'},out=process.env.OUT||'.';
http.createServer((q,r)=>{try{const f=q.url.split('?')[0].slice(1)||'index.html',d=fs.readFileSync(f);r.writeHead(200,{'content-type':ty[f.split('.').pop()]||'text/plain'});r.end(d)}catch{r.writeHead(404);r.end()}}).listen(8190);
const b=await p.launch({executablePath:process.env.CHROME,args:['--no-sandbox','--use-angle=vulkan','--enable-features=Vulkan','--ignore-gpu-blocklist']});
const g=await b.newPage();await g.setViewport({width:1920,height:1080});await g.goto('http://localhost:8190/');await g.waitForFunction('window.READY',{timeout:60000});
for(const t of process.argv.slice(2)){await g.evaluate(t=>{render(t);for(const e of [document.getElementById('cap'),...document.querySelectorAll('#s1>*:not(canvas)')])e.style.visibility='hidden'},+t);await g.screenshot({path:`${out}/scene_${t}.png`})}
await b.close();process.exit()
