// usage: node rmnodes.mjs in out names(comma) mats(comma) [keepAnim]
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {prune} from '@gltf-transform/functions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [,,i,o,ns,ms,ka]=process.argv;const N=new Set((ns||'').split(',')),M=new Set((ms||'').split(','));
const doc=await io.read(i);let c=0;
for(const n of doc.getRoot().listNodes()){const m=n.getMesh();
 if(N.has(n.getName())){n.dispose();c++;continue;}
 if(m)for(const p of m.listPrimitives())if(M.has(p.getMaterial()?.getName())){p.dispose();c++;}}
if(!ka)for(const a of doc.getRoot().listAnimations())a.dispose();
await doc.transform(prune());await io.write(o,doc);console.log('removed',c);
