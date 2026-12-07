import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import {getBounds} from '@gltf-transform/functions';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);const R=doc.getRoot();console.log('bounds',JSON.stringify(getBounds(R.listScenes()[0])));
const cnt=new Map();for(const n of R.listNodes()){const m=n.getMesh();if(!m)continue;for(const p of m.listPrimitives()){const k=p.getMaterial()?.getName();cnt.set(k,(cnt.get(k)||0)+(p.getIndices()?p.getIndices().getCount()/3:0));}}
for(const m of R.listMaterials())console.log(m.getName(),'col',m.getBaseColorFactor().map(v=>v.toFixed(2)).join(','),'tex',!!m.getBaseColorTexture(),'tris',cnt.get(m.getName()));
