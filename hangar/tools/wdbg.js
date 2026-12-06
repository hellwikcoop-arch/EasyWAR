// node tools/wdbg.js ids — острівці коліс (__WDBG) і знайдені колеса
const p=require('/workspace/hangar2/tools/node_modules/puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'/usr/bin/google-chrome',headless:'new',protocolTimeout:600000,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage();await pg.setViewport({width:800,height:600});pg.on('pageerror',e=>console.log('PE '+e.message));
await pg.goto('http://localhost:8799/EasyWAR_hangar.html#garage',{timeout:180000});await pg.evaluate(()=>{window.__WDBG=1;});
for(const id of process.argv[2].split(',')){await pg.evaluate(i=>GAR.set(i),id);await pg.waitForFunction(i=>GAR.ready&&GAR.cur===i,{timeout:120000},id);
console.log(id,await pg.evaluate(id=>{const S=GAR.models[id];return 'wheels='+(S.wheels||[]).length+' wh='+JSON.stringify(S.D.__wh)+'\nisl:\n'+(S.D.__isl||[]).join('\n');},id));}
await b.close();})();
