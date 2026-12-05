import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc=await io.read(process.argv[2]);const bb={};
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();
for(const p of m.listPrimitives()){const k=p.getMaterial()?.getName()||'none';const a=p.getAttribute('POSITION');const v=[0,0,0];
const b=bb[k]||(bb[k]={min:[1e9,1e9,1e9],max:[-1e9,-1e9,-1e9],n:0});b.n++;
for(let i=0;i<a.getCount();i+=7){a.getElement(i,v);const w=[0,1,2].map(j=>W[j]*v[0]+W[4+j]*v[1]+W[8+j]*v[2]+W[12+j]);for(let j=0;j<3;j++){b.min[j]=Math.min(b.min[j],w[j]);b.max[j]=Math.max(b.max[j],w[j]);}}}}
for(const[k,b]of Object.entries(bb))console.log(k.padEnd(12),b.n,b.min.map(x=>x.toFixed(2)).join(','),'|',b.max.map(x=>x.toFixed(2)).join(','));
