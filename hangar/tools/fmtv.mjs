import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {weld,simplify,join,dedup,prune,flatten} from '@gltf-transform/functions';import {MeshoptSimplifier} from 'meshoptimizer';
await MeshoptSimplifier.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);const doc=await io.read('../sf/m1083_ali.glb');
for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives())for(const s of p.listSemantics())if(s!=='POSITION'){const a=p.getAttribute(s);p.setAttribute(s,null);}
const OL=[[0.075,0.085,0.035],[0.062,0.07,0.03],[0.09,0.1,0.045]];let k=0;
for(const M of doc.getRoot().listMaterials()){const n=M.getName(),c=M.getBaseColorFactor();const lum=(c[0]+c[1]+c[2])/3;
 if(/wire_202209238/.test(n)){M.setBaseColorFactor([0.15,0.18,0.2,1]);M.setRoughnessFactor(.15);M.setMetallicFactor(.3);continue;}
 if(lum<0.27||/yellow|Gold/.test(n)){M.setRoughnessFactor(.85);M.setMetallicFactor(0);if(lum<0.27)M.setBaseColorFactor([0.02,0.02,0.02,1]);continue;}
 const o=OL[k++%3];M.setBaseColorFactor([o[0],o[1],o[2],1]);M.setRoughnessFactor(.75);M.setMetallicFactor(.15);}
await doc.transform(dedup(),flatten(),join(),weld({tolerance:0.0002}),simplify({simplifier:MeshoptSimplifier,ratio:+process.argv[2]||.08,error:0.004,lockBorder:false}),prune());
let tris=0;for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives())tris+=p.getIndices().getCount()/3;console.log('tris',tris);
await io.write('/tmp/fmtv_s.glb',doc);
