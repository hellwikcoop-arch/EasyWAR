// cut.mjs in out axis(+z|-z|+x) boxesJSON  — видаляє трикутники, центроїд яких у будь-якому з боксів
// бокс: [u0,u1,v0,v1,w0,w1] — u від носа (0..1), v від низу (0..1), w = |бічне зміщення|/півширини (0..1)
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {prune,meshopt} from '@gltf-transform/functions';import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [inp,out,ax,bj]=process.argv.slice(2);const boxes=JSON.parse(bj);const doc=await io.read(inp);const R=doc.getRoot();
const mul=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
const items=[];let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
for(const n of R.listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION');const v=[0,0,0];const pts=[];for(let i=0;i<P.getCount();i++){P.getElement(i,v);const w=mul(W,v);pts.push(w);for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);}}items.push({p,pts});}}
const ai=ax.endsWith('z')?2:0,li=ai===2?0:2,sg=ax[0]==='+'?1:-1;const Lc=(mn[li]+mx[li])/2,Lh=(mx[li]-mn[li])/2;
const nf=w=>sg>0?(mx[ai]-w[ai])/(mx[ai]-mn[ai]):(w[ai]-mn[ai])/(mx[ai]-mn[ai]);let cut=0,tot=0;
for(const {p,pts} of items){const I=p.getIndices();const ia=I?Array.from(I.getArray()):pts.map((_,i)=>i);const keep=[];
 for(let i=0;i<ia.length;i+=3){const c=[0,1,2].map(k=>(pts[ia[i]][k]+pts[ia[i+1]][k]+pts[ia[i+2]][k])/3);const u=nf(c),v=(c[1]-mn[1])/(mx[1]-mn[1]),w=Math.abs(c[li]-Lc)/Lh;tot++;
  if(boxes.some(b=>u>=b[0]&&u<=b[1]&&v>=b[2]&&v<=b[3]&&w>=(b[4]??0)&&w<=(b[5]??9))){cut++;continue;}keep.push(ia[i],ia[i+1],ia[i+2]);}
 if(I)I.setArray(new Uint32Array(keep));else{const acc=doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep));p.setIndices(acc);}}
await doc.transform(prune());await io.write(out,doc);console.log('cut',cut,'/',tot,'bounds',mn.map(x=>x.toFixed(2)),mx.map(x=>x.toFixed(2)));
