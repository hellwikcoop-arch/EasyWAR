// node setcol.mjs in out '{"mat":[r,g,b,metal,rough]}'
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [,,i,o,j]=process.argv;const C=JSON.parse(j);const doc=await io.read(i);
for(const m of doc.getRoot().listMaterials()){const c=C[m.getName()];if(!c)continue;
 m.setBaseColorFactor([c[0],c[1],c[2],1]);m.setMetallicFactor(c[3]??0);m.setRoughnessFactor(c[4]??.8);}
await io.write(o,doc);
