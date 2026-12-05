// node zprof.mjs file.glb axis(z|x) [skipMatRegex] — профіль max y по бінах 0.5 м уздовж осі (сирі координати)
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [f,ax,skip]=process.argv.slice(2);const doc=await io.read(f);const ai=ax==='x'?0:2;const re=skip?new RegExp(skip):null;const B={};
const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){if(re&&re.test(p.getMaterial()?.getName()||''))continue;const P=p.getAttribute('POSITION'),v=[0,0,0];
 const ia=p.getIndices()?p.getIndices().getArray():null;const used=new Set(ia||[]);for(let i=0;i<P.getCount();i++){if(ia&&!used.has(i))continue;P.getElement(i,v);const w=mul(W,v);const k=Math.floor(w[ai]/.5);B[k]=Math.max(B[k]??-9,w[1]);}}}
console.log(Object.keys(B).map(Number).sort((a,b)=>a-b).map(k=>(k*.5).toFixed(1)+':'+B[k].toFixed(2)).join(' '));
