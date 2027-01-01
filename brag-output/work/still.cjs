const {chromium}=require('playwright');(async()=>{const fs=process.argv.slice(3).map(Number);const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>console.log(m.text()));
await p.goto('file://'+process.cwd()+'/'+process.argv[2]);await p.evaluate(()=>window.ready);fsx=require('fs');fsx.mkdirSync('stills',{recursive:true});
for(const f of fs){await p.evaluate(f=>seek(f),f);await p.screenshot({path:`stills/${String(f).padStart(4,'0')}.png`})}await b.close()})()
