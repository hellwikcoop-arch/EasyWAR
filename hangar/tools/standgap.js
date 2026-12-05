// node tools/standgap.js ids  [F=EasyWAR_before.html] — зазор між верхом плити стійки та низом дрона над плитою (мм)
const p=require('/workspace/hangar2/tools/node_modules/puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'/usr/bin/google-chrome',headless:'new',protocolTimeout:900000,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage();await pg.setViewport({width:1280,height:900});
await pg.goto('http://localhost:8799/'+(process.env.F||'EasyWAR_hangar.html')+'#enemy-drones',{timeout:180000});await pg.waitForFunction(()=>window.HSIDE&&document.getElementById('load').hidden,{timeout:180000});
for(const id of process.argv[2].split(',')){await pg.evaluate(i=>__setAircraft(i),id);await pg.waitForFunction(i=>__AIR.cur===i&&document.getElementById('load').hidden,{timeout:240000},id);await new Promise(r=>setTimeout(r,800));
 console.log(id,await pg.evaluate(()=>{const T=THREE,O=__ST[__AIR.cur];O.pv.updateMatrixWorld(true);const st=O.pv.children.find(c=>c.name==='stand');if(!st)return 'no stand';
  const inv=new T.Matrix4().copy(O.pv.matrixWorld).invert(),sb=new T.Box3().setFromObject(st).applyMatrix4(inv);const top=sb.max.y;let cr=null;st.children.forEach(c=>{if(c.geometry&&c.geometry.type==='BoxGeometry')cr=c;});const cb=new T.Box3().setFromObject(cr).applyMatrix4(inv);
  let mn=Infinity,an=Infinity;const M=new T.Matrix4(),v=new T.Vector3();O.m.traverse(o=>{if(!o.isMesh)return;const a=o.geometry.attributes.position,r=a.array,k=!a.normalized?1:r instanceof Int16Array?32767:r instanceof Int8Array?127:r instanceof Uint16Array?65535:1;M.multiplyMatrices(inv,o.matrixWorld);
   for(let i=0;i<a.count;i++){v.set(a.getX(i)/k,a.getY(i)/k,a.getZ(i)/k).applyMatrix4(M);if(v.x>cb.min.x&&v.x<cb.max.x&&v.z>cb.min.z&&v.z<cb.max.z&&v.y<mn)mn=v.y;if(Math.hypot(v.x,v.z)<.6&&v.y<an)an=v.y;}});
  return 'plateTop='+top.toFixed(3)+' bellyOverPlate='+mn.toFixed(3)+' gap_mm='+((mn-top)*1000).toFixed(0)+' lowest_within_0.6m='+an.toFixed(3);}));}
await b.close();})();
