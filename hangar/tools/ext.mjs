import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import fs from 'fs';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);let i=0;for(const t of doc.getRoot().listTextures()){fs.writeFileSync(process.argv[3]+'/'+(i++)+'_'+(t.getName()||'t').replace(/\W/g,'')+'.'+(t.getMimeType().split('/')[1]),t.getImage());}
for(const m of doc.getRoot().listMaterials()){const b=m.getBaseColorTexture();console.log(m.getName(),b?doc.getRoot().listTextures().indexOf(b):-1,m.getBaseColorFactor().map(x=>x.toFixed(2)).join(','));}
