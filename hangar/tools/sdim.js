const p=require('/workspace/hangar2/tools/node_modules/puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'/usr/bin/google-chrome',headless:'new',protocolTimeout:600000,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage();await pg.setViewport({width:1280,height:900});await pg.goto('http://localhost:8799/EasyWAR_hangar.html#garage',{timeout:180000});
for(const id of process.argv[2].split(',')){await pg.evaluate(i=>GAR.set(i),id);await pg.waitForFunction(i=>GAR.ready&&GAR.cur===i,{timeout:120000},id);await new Promise(r=>setTimeout(r,1500));
console.log(id,await pg.evaluate(id=>{const S=GAR.models[id];const f=v=>v.toArray().map(x=>+x.toFixed(2));return JSON.stringify({L:+S.L.toFixed(2),W:+S.W.toFixed(2),H:+S.H.toFixed(2),box:[f(S.box.min),f(S.box.max)],wbox:[f(S.wbox.min),f(S.wbox.max)],camD:+GAR.camD.toFixed(2)});},id));}
await b.close();})();
