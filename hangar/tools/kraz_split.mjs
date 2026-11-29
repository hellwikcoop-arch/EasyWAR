import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder,MeshoptSimplifier} from 'meshoptimizer';import {weld,simplify,dedup,prune,flatten,join} from '@gltf-transform/functions';
await MeshoptDecoder.ready;await MeshoptSimplifier.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read('../sf/kraz255_dj.glb');
await doc.transform(flatten(),join({keepNamed:false}),weld(),dedup(),prune());
const R=doc.getRoot();const body=R.listMaterials()[0];body.setName('kraz_body');
const ty=doc.createMaterial('kraz_tyre').setBaseColorFactor([.07,.07,.07,1]).setRoughnessFactor(.95);
const isT=(x,y,dz)=>{if(dz<.42)return false;for(const c of [3.11,-1.55,-2.97]){const r=Math.hypot(x-c,y-.81);if(r>.35&&(r<.8||(r<.95&&y<1.1)))return true;}return false;};let tot=0,tt=0;
for(const n of R.listNodes()){const m=n.getMesh();if(!m)continue;const M=n.getWorldMatrix();
 for(const p of m.listPrimitives()){const pos=p.getAttribute('POSITION'),idx=p.getIndices();let a0=new Uint32Array(idx.getArray());const P=pos.getArray();const [a]=MeshoptSimplifier.simplifySloppy(a0,P instanceof Float32Array?P:new Float32Array(P),3,null,Math.floor(a0.length*+process.argv[2]/3)*3,.01);const B=[],T=[];const v=[0,0,0],w=[0,0,0];
  const wp=(i)=>{pos.getElement(i,v);return [M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13],M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]]};
  for(let t=0;t<a.length;t+=3){let cx=0,cy=0,cz=0;for(let k=0;k<3;k++){const q=wp(a[t+k]);cx+=q[0]/3;cy+=q[1]/3;cz+=q[2]/3;}
   const dz=Math.abs(cz-(-9.6155));(isT(cx,cy,dz)?T:B).push(a[t],a[t+1],a[t+2]);}
  tot+=a.length/3;tt+=T.length/3;
  idx.setArray(new Uint32Array(B));const p2=p.clone();p2.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(T)).setBuffer(R.listBuffers()[0]));p2.setMaterial(ty);m.addPrimitive(p2);}}
console.log('tris',tot,'tyre',tt);for(const e of R.listExtensionsUsed())e.dispose();await io.write('../sf/kraz_split.glb',doc);
