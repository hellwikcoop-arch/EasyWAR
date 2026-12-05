// node tools/gprof.js id [zmax] — профіль моделі у координатах kitbash (x від носа, y від землі): по x-бінах 0.25 м: верх (max y) і низ кузова для |z|<zmax
const p=require('/workspace/hangar2/tools/node_modules/puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'/usr/bin/google-chrome',headless:'new',protocolTimeout:600000,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage();await pg.setViewport({width:800,height:600});pg.on('pageerror',e=>console.log('PE '+e.message));
await pg.goto('http://localhost:8799/EasyWAR_hangar.html#garage',{timeout:180000});
for(const id of process.argv[2].split(',')){await pg.evaluate(i=>GAR.set(i),id);await pg.waitForFunction(i=>GAR.ready&&GAR.cur===i,{timeout:120000},id);
console.log(id,await pg.evaluate((id,zm)=>{const T=THREE,S=GAR.models[id],seat=S.seat,model=S.model;seat.updateMatrixWorld(true);const inv=new T.Matrix4().copy(seat.matrixWorld).invert();
 const kg=seat.children.find(c=>c.name==='kb');if(kg)kg.visible=false;
 let B=new T.Box3().setFromObject(model);B.applyMatrix4(inv);const X0=B.max.x,Y0=B.min.y,Z0=(B.min.z+B.max.z)/2;const bins={};const M=new T.Matrix4(),v=new T.Vector3();
 model.traverse(o=>{if(!o.isMesh||!o.visible)return;const a=o.geometry.attributes.position,r=a.array,k=!a.normalized?1:r instanceof Int16Array?32767:r instanceof Int8Array?127:r instanceof Uint16Array?65535:1;M.multiplyMatrices(inv,o.matrixWorld);
  for(let i=0;i<a.count;i++){v.set(a.getX(i)/k,a.getY(i)/k,a.getZ(i)/k).applyMatrix4(M);const x=X0-v.x,y=v.y-Y0,z=v.z-Z0;if(Math.abs(z)>zm)continue;const bi=Math.floor(x/.25);const q=bins[bi]||(bins[bi]={t:-9,zt:0,w:0});if(y>q.t){q.t=y;}if(Math.abs(z)>q.w)q.w=Math.abs(z);}});
 if(kg)kg.visible=true;
 const ks=Object.keys(bins).map(Number).sort((a,b)=>a-b);return 'L='+(B.max.x-B.min.x).toFixed(2)+' W='+(B.max.z-B.min.z).toFixed(2)+' H='+(B.max.y-B.min.y).toFixed(2)+' wheels(x from nose,y,r)='+JSON.stringify((S.wheels||[]).map(w=>[+(X0-(w.p?w.p.x:w.c?w.c.x:0)).toFixed(2)]))+' '+JSON.stringify((S.D.__wh||{}).list)+'\n'+ks.map(k=>(k*.25).toFixed(2)+':'+bins[k].t.toFixed(2)).join(' ');},id,+(process.argv[3]||1.3)));}
await b.close();})();
