import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);const pts=[];const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');const v=[0,0,0];for(let i=0;i<P.getCount();i++){P.getElement(i,v);pts.push(mul(W,v));}}}
let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];pts.forEach(q=>{for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],q[k]);mx[k]=Math.max(mx[k],q[k]);}});
const W=+(process.argv[3]||80),H=Math.round(W*(mx[2]-mn[2])/(mx[0]-mn[0])/2);const g=[...Array(H+1)].map(()=>new Array(W+1).fill(0));
pts.forEach(q=>{const i=Math.round((q[0]-mn[0])/(mx[0]-mn[0])*W),j=Math.round((q[2]-mn[2])/(mx[2]-mn[2])*H);g[j][i]++;});
console.log('x',mn[0].toFixed(2),mx[0].toFixed(2),'z',mn[2].toFixed(2),mx[2].toFixed(2));console.log(g.map(r=>r.map(c=>c?(c>20?'#':'+'):'.').join('')).join('\n'));
