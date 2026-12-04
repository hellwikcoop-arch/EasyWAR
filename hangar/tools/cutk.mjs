// cut.mjs in out axis(+z|-z|+x) boxesJSON  — видаляє трикутники, центроїд яких у будь-якому з боксів
// бокс: [u0,u1,v0,v1,w0,w1] — u від носа (0..1), v від низу (0..1), w = |бічне зміщення|/півширини (0..1)
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {prune,meshopt} from '@gltf-transform/functions';import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [inp,out,ks,pick]=process.argv.slice(2);const K=+ks;const doc=await io.read(inp);const R=doc.getRoot();
const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
const items=[];let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
for(const n of R.listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');const v=[0,0,0];const pts=[];for(let i=0;i<P.getCount();i++){P.getElement(i,v);const w=mul(W,v);pts.push(w);for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);}}items.push({p,pts});}}
const tris=[];for(const it of items){const I=it.p.getIndices();it.ia=I?Array.from(I.getArray()):it.pts.map((_,i)=>i);for(let i=0;i<it.ia.length;i+=3){const c=[0,2].map(k=>(it.pts[it.ia[i]][k]+it.pts[it.ia[i+1]][k]+it.pts[it.ia[i+2]][k])/3);tris.push(c);}}
let C=[...Array(K)].map((_,k)=>{const t=tris[Math.floor((k+.5)/K*tris.length)];return t.slice();});
// init along principal diagonal
{let cx=0,cz=0;tris.forEach(t=>{cx+=t[0];cz+=t[1];});cx/=tris.length;cz/=tris.length;let sxx=0,szz=0,sxz=0;tris.forEach(t=>{const a=t[0]-cx,b=t[1]-cz;sxx+=a*a;szz+=b*b;sxz+=a*b;});const an=.5*Math.atan2(2*sxz,sxx-szz);const d=tris.map(t=>(t[0]-cx)*Math.cos(an)+(t[1]-cz)*Math.sin(an));const sd=[...d].sort((a,b)=>a-b);C=[...Array(K)].map((_,k)=>{const q=sd[Math.floor((k+.5)/K*sd.length)];return [cx+q*Math.cos(an),cz+q*Math.sin(an)];});}
let lab=new Int32Array(tris.length);
for(let it=0;it<30;it++){tris.forEach((t,i)=>{let b=0,bd=1e18;C.forEach((c,k)=>{const d=(t[0]-c[0])**2+(t[1]-c[1])**2;if(d<bd){bd=d;b=k;}});lab[i]=b;});const S=C.map(()=>[0,0,0]);tris.forEach((t,i)=>{S[lab[i]][0]+=t[0];S[lab[i]][1]+=t[1];S[lab[i]][2]++;});C=S.map((s,k)=>s[2]?[s[0]/s[2],s[1]/s[2]]:C[k]);}
const order=C.map((c,k)=>[c[0]+c[1],k]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);const keepK=order[+pick];console.log('centres',JSON.stringify(C.map(c=>c.map(v=>+v.toFixed(2)))),'keep',keepK);
let ti=0,cut=0,tot=0;for(const it of items){const I=it.p.getIndices();const keep=[];for(let i=0;i<it.ia.length;i+=3){tot++;if(lab[ti++]!==keepK){cut++;continue;}keep.push(it.ia[i],it.ia[i+1],it.ia[i+2]);}
 if(I)I.setArray(new Uint32Array(keep));else{const acc=doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep));it.p.setIndices(acc);}}
await doc.transform(prune());await io.write(out,doc);console.log('cut',cut,'/',tot,'bounds',mn.map(x=>x.toFixed(2)),mx.map(x=>x.toFixed(2)));
