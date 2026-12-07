import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import {getBounds} from '@gltf-transform/functions';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
for(const f of process.argv.slice(2)){const doc=await io.read(f);const sc=doc.getRoot().listScenes()[0];const b=getBounds(sc);
 // sample world verts
 const P=[];for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION');const v=[];const st=Math.max(1,Math.floor(a.getCount()/4000));for(let i=0;i<a.getCount();i+=st){a.getElement(i,v);const x=W[0]*v[0]+W[4]*v[1]+W[8]*v[2]+W[12],y=W[1]*v[0]+W[5]*v[1]+W[9]*v[2]+W[13],z=W[2]*v[0]+W[6]*v[1]+W[10]*v[2]+W[14];P.push([x,y,z]);}}}
 const ax=(b.max[0]-b.min[0])>(b.max[2]-b.min[2])?0:2,o=2-ax;const L=b.max[ax]-b.min[ax];
 const prof=[];for(let k=0;k<10;k++){const lo=b.min[ax]+k*L/10,hi=lo+L/10;let mn=1e9,mx=-1e9,ymn=1e9,ymx=-1e9;for(const p of P)if(p[ax]>=lo&&p[ax]<hi){mn=Math.min(mn,p[o]);mx=Math.max(mx,p[o]);ymn=Math.min(ymn,p[1]);ymx=Math.max(ymx,p[1]);}prof.push((mx-mn).toFixed(2)+'/'+(ymx-ymn).toFixed(2));}
 console.log(f.split('/').pop(),'min',b.min.map(v=>v.toFixed(2)).join(','),'max',b.max.map(v=>v.toFixed(2)).join(','),'longAx',ax?'z':'x','prof(min→max) w/h',prof.join(' '),'mats',doc.getRoot().listMaterials().length,'tex',doc.getRoot().listTextures().length);}
