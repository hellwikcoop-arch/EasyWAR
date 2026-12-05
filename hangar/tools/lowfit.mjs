// node lowfit.mjs file.glb — напрям гусениць за найнижчими вершинами (сирі координати, площина xz)
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);const P=[];const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const A=p.getAttribute('POSITION'),v=[0,0,0];for(let i=0;i<A.getCount();i++){A.getElement(i,v);P.push(mul(W,v));}}}
let y0=Math.min(...P.map(p=>p[1]));const L=P.filter(p=>p[1]<y0+.06);
// PCA in xz
const mx=L.reduce((a,p)=>a+p[0],0)/L.length,mz=L.reduce((a,p)=>a+p[2],0)/L.length;let sxx=0,szz=0,sxz=0;L.forEach(p=>{const dx=p[0]-mx,dz=p[2]-mz;sxx+=dx*dx;szz+=dz*dz;sxz+=dx*dz;});
const ang=.5*Math.atan2(2*sxz,sxx-szz);console.log('n',L.length,'y0',y0.toFixed(3),'angle from +x deg',(ang*180/Math.PI).toFixed(2));
const c=Math.cos(ang),s=Math.sin(ang);const al=L.map(p=>(p[0]-mx)*c+(p[2]-mz)*s),ac=L.map(p=>-(p[0]-mx)*s+(p[2]-mz)*c);console.log('along',Math.min(...al).toFixed(2),Math.max(...al).toFixed(2),'across',Math.min(...ac).toFixed(2),Math.max(...ac).toFixed(2));
