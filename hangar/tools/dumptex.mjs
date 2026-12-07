import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import sharp from 'sharp';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
for(const f of process.argv.slice(2)){const doc=await io.read('../glb/'+f+'.glb');let i=0;
 for(const t of doc.getRoot().listTextures()){const img=t.getImage();if(!img)continue;const used=t.listParents().filter(p=>p.propertyType==='Material').map(m=>m.getName());
  const slots=doc.getRoot().listMaterials().filter(m=>m.getBaseColorTexture()===t).length;if(!slots){i++;continue;}
  const meta=await sharp(Buffer.from(img)).metadata();await sharp(Buffer.from(img)).resize(512,512,{fit:'inside'}).png().toFile(`/tmp/tex/${f}_${i}.png`);console.log(f,i,meta.width+'x'+meta.height,used.join(','));i++;}}
