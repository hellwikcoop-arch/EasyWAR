import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const [f,axs]=process.argv.slice(2);const ax=+axs;const doc=await io.read(f);const R=doc.getRoot();const H={};let mn=1e9,mx=-1e9;const pts=[];
const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
for(const n of R.listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');const v=[0,0,0];for(let i=0;i<P.getCount();i+=3){P.getElement(i,v);const w=mul(W,v);pts.push(w);mn=Math.min(mn,w[ax]);mx=Math.max(mx,w[ax]);}}}
const B=40;const h=new Array(B).fill(0);pts.forEach(w=>h[Math.min(B-1,Math.floor((w[ax]-mn)/(mx-mn)*B))]++);console.log(mn.toFixed(2),mx.toFixed(2));console.log(h.map((c,i)=>(mn+(i+.5)*(mx-mn)/B).toFixed(1)+':'+c).join(' '));
