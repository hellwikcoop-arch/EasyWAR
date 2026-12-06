// node nodecol.mjs in out '[["regex",[r,g,b,metal,rough]],...]'  (first match on node name wins)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [,,i,o,j]=process.argv;const R=JSON.parse(j).map(([re,c])=>[new RegExp(re,'i'),c]);const doc=await io.read(i);const cache={};
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const r=R.find(([re])=>re.test(n.getName()));if(!r)continue;const k=JSON.stringify(r[1]);
 if(!cache[k]){const c=r[1];cache[k]=doc.createMaterial('nc_'+Object.keys(cache).length).setBaseColorFactor([c[0],c[1],c[2],1]).setMetallicFactor(c[3]).setRoughnessFactor(c[4]).setDoubleSided(true);}
 for(const p of m.listPrimitives())p.setMaterial(cache[k]);}
await io.write(o,doc);console.log('ok',Object.keys(cache).length);
