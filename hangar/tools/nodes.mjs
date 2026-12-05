import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);for(const n of doc.getRoot().listNodes()){const m=n.getMesh();console.log(n.getName(),m?m.listPrimitives().map(p=>(p.getMaterial()&&p.getMaterial().getName())+':'+(p.getIndices()?p.getIndices().getCount()/3:0)).join(' '):'');}
