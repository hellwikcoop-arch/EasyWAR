import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';import fs from 'fs';import sharp from 'sharp';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const [,,inp,idx,png,out]=process.argv;const doc=await io.read(inp);const t=doc.getRoot().listTextures()[+idx];
t.setImage(await sharp(fs.readFileSync(png)).webp({quality:90}).toBuffer());await io.write(out,doc);console.log('ok');
