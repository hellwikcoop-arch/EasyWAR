import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {getBounds} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
for(const f of process.argv.slice(2)){const doc=await io.read(f);const b=getBounds(doc.getRoot().listScenes()[0]);
let tris=0;for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives()){const i=p.getIndices();tris+=(i?i.getCount():p.getAttribute('POSITION').getCount())/3;}
const tex=doc.getRoot().listTextures().map(t=>{const s=t.getSize();return s?s.join('x'):'?'});
console.log(f.split('/').pop(),'min',b.min.map(x=>x.toFixed(2)).join(','),'max',b.max.map(x=>x.toFixed(2)).join(','),'tris',Math.round(tris),'tex',tex.join(' '));}
