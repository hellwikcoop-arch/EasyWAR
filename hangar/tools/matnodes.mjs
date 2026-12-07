import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc=await io.read(process.argv[2]);const mat=process.argv[3];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();
for(const p of m.listPrimitives()){if(p.getMaterial()?.getName()!==mat)continue;const a=p.getAttribute('POSITION');const v=[0,0,0];const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
for(let i=0;i<a.getCount();i++){a.getElement(i,v);const w=[0,1,2].map(j=>W[j]*v[0]+W[4+j]*v[1]+W[8+j]*v[2]+W[12+j]);for(let j=0;j<3;j++){mn[j]=Math.min(mn[j],w[j]);mx[j]=Math.max(mx[j],w[j]);}}
console.log(n.getName().padEnd(20),mn.map(x=>x.toFixed(2)).join(','),'|',mx.map(x=>x.toFixed(2)).join(','));}}
