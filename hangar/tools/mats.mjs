import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const doc=await io.read(process.argv[2]);for(const m of doc.getRoot().listMaterials())console.log(m.getName(),m.getBaseColorFactor().map(x=>x.toFixed(2)).join(','),m.getAlphaMode(),m.getBaseColorTexture()?'tex':'');
