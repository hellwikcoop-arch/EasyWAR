import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);const doc=await io.read('../objv/smerch.glb');const R=doc.getRoot();
const cx=-6,ox=-0.81;const tf=(v)=>[-v[1]/1000+ox,v[2]/1000,-(v[0]-cx)/1000],tn=(v)=>[-v[1],v[2],-v[0]];
const nodes=R.listNodes();const get=n=>nodes.find(x=>x.getName()===n);
get('Object_2').dispose();get('Object_3').dispose();
const done=new Set();
for(const nm of ['Object_4','Object_5']){const m=get(nm).getMesh();for(const p of m.listPrimitives()){for(const [sem,f] of [['POSITION',tf],['NORMAL',tn]]){const a=p.getAttribute(sem);if(!a||done.has(a))continue;done.add(a);const v=[];for(let i=0;i<a.getCount();i++){a.getElement(i,v);a.setElement(i,f(v));}}}}
// identity transforms
for(const n of R.listNodes()){n.setRotation([0,0,0,1]).setTranslation([0,0,0]).setScale([1,1,1]);}
const scene=R.listScenes()[0];
// split launcher
const bodyN=get('Object_5'),prim=bodyN.getMesh().listPrimitives()[0],pos=prim.getAttribute('POSITION'),idx=prim.getIndices();
const I=idx.getArray(),A=[],Bk=[];const v=[];
for(let t=0;t<I.length;t+=3){let sx=0,sy=0;for(let j=0;j<3;j++){pos.getElement(I[t+j],v);sx+=v[0];sy+=v[1];}sx/=3;sy/=3;((sx<1.75&&sy>2.12)?A:Bk).push(I[t],I[t+1],I[t+2]);}
console.log('housing tris',A.length/3,'body',Bk.length/3);
const IA=I.constructor;idx.setArray(new IA(Bk));
const hIdx=doc.createAccessor('hidx').setType('SCALAR').setArray(new IA(A)).setBuffer(idx.getBuffer());
const hp=doc.createPrimitive().setIndices(hIdx).setMaterial(prim.getMaterial());for(const s of prim.listSemantics())hp.setAttribute(s,prim.getAttribute(s));
const hm=doc.createMesh('housing').addPrimitive(hp);const hn=doc.createNode('housing').setMesh(hm);
// flatten: put all mesh nodes directly under scene
for(const c of scene.listChildren())scene.removeChild(c);
const gN=get('Object_4');gN.setName('glass');bodyN.setName('body');scene.addChild(gN);scene.addChild(bodyN);scene.addChild(hn);
for(const n of R.listNodes())if(!n.getMesh())n.dispose();
await io.write('/tmp/vilkha_raw.glb',doc);console.log('ok');
