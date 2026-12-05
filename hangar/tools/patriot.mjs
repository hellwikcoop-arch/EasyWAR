import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {dedup,prune,textureCompress,meshopt,weld,resample} from '@gltf-transform/functions';import {MeshoptEncoder} from 'meshoptimizer';import sharp from 'sharp';
await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder});const doc=await io.read('../sf/patriot_xf.glb');
const kill=new Set();const R=doc.getRoot();
for(const n of R.listNodes())if(/^msl_show_37|^stand_cradle/.test(n.getName())){n.traverse(c=>kill.add(c));}
for(const a of R.listAnimations())for(const c of a.listChannels())if(kill.has(c.getTargetNode())){c.getSampler().dispose();c.dispose();}
for(const n of kill)n.dispose();
for(const n of R.listNodes()){const m=n.getMesh();if(!m||!/^Object_13$/.test(n.getName()))continue;for(const p of m.listPrimitives()){const P=p.getAttribute('POSITION'),I=p.getIndices(),ia=I.getArray(),out=[];const v=[0,0,0];let lo=1e9;
 for(let i=0;i<ia.length;i+=3){let ok=true;for(let k=0;k<3;k++){P.getElement(ia[i+k],v);if(v[0]<-2.1||v[0]>2.1||v[2]<-7.2||v[2]>7.2)ok=false;}if(ok)out.push(ia[i],ia[i+1],ia[i+2]);}
 console.log('clutter',ia.length/3,'->',out.length/3);I.setArray(new Uint32Array(out));}}
await doc.transform(prune(),dedup(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[1024,1024]}),meshopt({encoder:MeshoptEncoder,level:'medium'}));
await io.write('../glb/patriot2.glb',doc);console.log('ok');
