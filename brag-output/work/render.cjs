// node render.cjs page.html outdir total worker workers  -> one png per frame, sub-frames where motion is fast
const {chromium}=require('playwright'),fs=require('fs');const [,,page,out,tot,w,n]=process.argv;
const B=14,fast=[[5.4,14.05],[14.5,17.05],[22,24.9],[26.9,34.6],[39.1,43.1]];
(async()=>{fs.mkdirSync(out,{recursive:true});const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});p.on('pageerror',e=>{console.log('ERR',e.message);process.exit(1)});
await p.goto('file://'+process.cwd()+'/'+page);await p.evaluate(()=>window.ready);
const lo=+(process.env.FROM||0);for(let f=+w;f<+tot;f+=+n){if(f<lo)continue;const q=String(f).padStart(4,'0');const fb=f/B;
 if(fast.some(([a,c])=>fb>=a&&fb<c)){const N=(fb>8.4&&fb<12)||(fb>28.4&&fb<32)?12:6;for(let i=0;i<N;i++){await p.evaluate(([a,y])=>seek(a,y),[f+i/N*.55,f]);await p.screenshot({path:`${out}/${q}_${String(i).padStart(2,'0')}.jpg`,type:'jpeg',quality:96})}}
 else{await p.evaluate(f=>seek(f),f);await p.screenshot({path:`${out}/${q}.png`})}}
await b.close()})()
