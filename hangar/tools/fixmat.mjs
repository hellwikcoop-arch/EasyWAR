import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [f,o,js]=process.argv.slice(2);const cfg=JSON.parse(js);const doc=await io.read(f);
for(const m of doc.getRoot().listMaterials()){const c=cfg[m.getName()]||cfg['*'];if(!c)continue;if(c.col)m.setBaseColorFactor(c.col);if(c.met!=null)m.setMetallicFactor(c.met);if(c.rough!=null)m.setRoughnessFactor(c.rough);
 if(c.strip)for(const e of ['KHR_materials_ior','KHR_materials_specular'])m.setExtension(e,null);}
for(const e of doc.getRoot().listExtensionsUsed())if(/ior|specular/.test(e.extensionName))e.dispose();
await io.write(o,doc);console.log('ok');
