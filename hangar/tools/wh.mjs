import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const doc=await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('../sf/kraz_split.glb');
const h={};for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const M=n.getWorldMatrix();for(const p of m.listPrimitives()){if(p.getMaterial().getName()!='kraz_tyre')continue;const pos=p.getAttribute('POSITION');const a=p.getIndices().getArray();const v=[];
for(let i=0;i<a.length;i+=3){pos.getElement(a[i],v);const x=M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],y=M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13];const k=Math.round(x*5)/5+'|'+Math.round(y*2)/2;h[Math.round(x*5)/5]=(h[Math.round(x*5)/5]||0)+1;}}}
console.log(Object.entries(h).sort((a,b)=>a[0]-b[0]).map(e=>e.join(':')).join(' '));
