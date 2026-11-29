import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);const pts=[];const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');const v=[0,0,0];for(let i=0;i<P.getCount();i+=2){P.getElement(i,v);pts.push(mul(W,v));}}}
let cx=0,cz=0;pts.forEach(p=>{cx+=p[0];cz+=p[2];});cx/=pts.length;cz/=pts.length;let sxx=0,szz=0,sxz=0;pts.forEach(p=>{const a=p[0]-cx,b=p[2]-cz;sxx+=a*a;szz+=b*b;sxz+=a*b;});
const ang=.5*Math.atan2(2*sxz,sxx-szz);console.log('angle deg',(ang*180/Math.PI).toFixed(2));
const c=Math.cos(ang),s=Math.sin(ang);let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];pts.forEach(p=>{const u=(p[0]-cx)*c+(p[2]-cz)*s,w=-(p[0]-cx)*s+(p[2]-cz)*c;const q=[u,p[1],w];for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],q[k]);mx[k]=Math.max(mx[k],q[k]);}});
console.log('extent along/up/across',(mx[0]-mn[0]).toFixed(2),(mx[1]-mn[1]).toFixed(2),(mx[2]-mn[2]).toFixed(2));
