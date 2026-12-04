import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const f of process.argv.slice(2)){const doc=await io.read('../glb/'+f+'.glb');const pts=[];
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');if(!P)continue;const v=[0,0,0];for(let i=0;i<P.getCount();i+=1){P.getElement(i,v);pts.push(mul(W,v));}}}
let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];pts.forEach(q=>{for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],q[k]);mx[k]=Math.max(mx[k],q[k]);}});
const c=[0,1,2].map(k=>(mn[k]+mx[k])/2),h=[0,1,2].map(k=>(mx[k]-mn[k])/2);
const top=pts.filter(p=>p[1]>mx[1]-h[1]*2*.04);const t=[0,0];top.forEach(p=>{t[0]+=p[0];t[1]+=p[2];});t[0]/=top.length;t[1]/=top.length;
// thin slab profile: max height in 10 bins along x and along z
const prof=(k)=>{const b=Array(10).fill(-1e9);pts.forEach(p=>{const i=Math.min(9,Math.floor((p[k]-mn[k])/(2*h[k])*10));b[i]=Math.max(b[i],p[1]);});return b.map(v=>((v-mn[1])/(2*h[1])).toFixed(2)).join(' ');};
console.log(f,'ext x/y/z',(2*h[0]).toFixed(2),(2*h[1]).toFixed(2),(2*h[2]).toFixed(2),'top at x',((t[0]-c[0])/h[0]).toFixed(2),'z',((t[1]-c[2])/h[2]).toFixed(2));
console.log('  profX(-→+)',prof(0));console.log('  profZ(-→+)',prof(2));}
