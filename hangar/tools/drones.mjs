// Збирає моделі дронів «Ворог · Дрони»: Shahed/Герань (фарбування, «Комета», Starlink Mini, ПЗРК на спинному кронштейні)
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder,MeshoptEncoder} from 'meshoptimizer';
import {mergeDocuments,getBounds} from '@gltf-transform/functions';import sharp from 'sharp';
await MeshoptDecoder.ready;await MeshoptEncoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
const SF='../sf/',OUT='../glb/dr_raw/';import fs from 'fs';fs.mkdirSync(OUT,{recursive:true});
const worldVerts=(doc)=>{const P=[];for(const n of doc.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION');const v=[];for(let i=0;i<a.getCount();i++){a.getElement(i,v);P.push([W[0]*v[0]+W[4]*v[1]+W[8]*v[2]+W[12],W[1]*v[0]+W[5]*v[1]+W[9]*v[2]+W[13],W[2]*v[0]+W[6]*v[1]+W[10]*v[2]+W[14]]);}}}return P;};
const topAt=(P,z0,z1,xw)=>{let y=-1e9;for(const p of P)if(p[2]>=z0&&p[2]<=z1&&Math.abs(p[0])<xw)y=Math.max(y,p[1]);return y;};
// примітиви
function mat(doc,name,col,rough,metal){return doc.createMaterial(name).setBaseColorFactor([...col,1]).setRoughnessFactor(rough).setMetallicFactor(metal);}
function addGeo(doc,name,pos,nor,idx,m,parent){const buf=doc.getRoot().listBuffers()[0];const P=doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf),N=doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf),I=doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf);
 const pr=doc.createPrimitive().setAttribute('POSITION',P).setAttribute('NORMAL',N).setIndices(I).setMaterial(m);const n=doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(pr));parent.addChild(n);return n;}
function box(doc,name,c,s,m,parent,rot){// c центр, s розміри, rot кут навколо x (рад) — для похилих стійок
 const [hx,hy,hz]=s.map(v=>v/2),pos=[],nor=[],idx=[];const F=[[[1,0,0],[0,1,0],[0,0,1]],[[-1,0,0],[0,1,0],[0,0,-1]],[[0,1,0],[0,0,1],[1,0,0]],[[0,-1,0],[0,0,1],[-1,0,0]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[1,0,0],[0,-1,0]]];
 const R=(v)=>{if(!rot)return v;const[a,b]=rot;// [вісь,кут]
   const c_=Math.cos(b),s_=Math.sin(b);if(a==='x')return [v[0],v[1]*c_-v[2]*s_,v[1]*s_+v[2]*c_];if(a==='z')return [v[0]*c_-v[1]*s_,v[0]*s_+v[1]*c_,v[2]];return v;};
 for(const [n,u,w] of F){const b=pos.length/3;for(const [su,sw] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const v=[0,1,2].map(i=>n[i]*[hx,hy,hz][i]+u[i]*su*[hx,hy,hz][i]+w[i]*sw*[hx,hy,hz][i]);const r=R(v);pos.push(r[0]+c[0],r[1]+c[1],r[2]+c[2]);nor.push(...R(n));}
  // орієнтація трикутників за нормаллю
  const cr=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]],ok=cr[0]*n[0]+cr[1]*n[1]+cr[2]*n[2]>0;idx.push(...(ok?[b,b+1,b+2,b,b+2,b+3]:[b,b+2,b+1,b,b+3,b+2]));}
 return addGeo(doc,name,pos,nor,idx,m,parent);}
function cyl(doc,name,c,r0,r1,h,seg,m,parent){const pos=[],nor=[],idx=[];// вісь y, зі шапкою зверху
 for(let i=0;i<=seg;i++){const a=i/seg*Math.PI*2,x=Math.cos(a),z=Math.sin(a);pos.push(c[0]+x*r0,c[1],c[2]+z*r0,c[0]+x*r1,c[1]+h,c[2]+z*r1);const ny=(r0-r1)/h;const l=Math.hypot(1,ny);nor.push(x/l,ny/l,z/l,x/l,ny/l,z/l);}
 for(let i=0;i<seg;i++){const a=i*2;idx.push(a,a+1,a+3,a,a+3,a+2);}
 const t=pos.length/3;pos.push(c[0],c[1]+h,c[2]);nor.push(0,1,0);const t0=pos.length/3;for(let i=0;i<=seg;i++){const a=i/seg*Math.PI*2;pos.push(c[0]+Math.cos(a)*r1,c[1]+h,c[2]+Math.sin(a)*r1);nor.push(0,1,0);}
 for(let i=0;i<seg;i++)idx.push(t,t0+i+1,t0+i);return addGeo(doc,name,pos,nor,idx,m,parent);}
async function darken(doc,k,tint){for(const t of doc.getRoot().listTextures()){const used=doc.getRoot().listMaterials().some(m=>m.getBaseColorTexture()===t);if(!used)continue;
  const im=sharp(Buffer.from(t.getImage()));const {data,info}=await im.raw().toBuffer({resolveWithObject:true});const ch=info.channels;
  for(let i=0;i<data.length;i+=ch){const l=(data[i]*.3+data[i+1]*.59+data[i+2]*.11)/255;const v=Math.round(255*(tint[0]+l*k));data[i]=v;data[i+1]=Math.round(255*(tint[1]+l*k));data[i+2]=Math.round(255*(tint[2]+l*k));}
  t.setImage(await sharp(data,{raw:info}).png().toBuffer()).setMimeType('image/png');}
 for(const m of doc.getRoot().listMaterials()){if(!m.getBaseColorTexture())m.setBaseColorFactor([tint[0]+.08,tint[1]+.08,tint[2]+.08,1]);m.setRoughnessFactor(Math.max(.6,m.getRoughnessFactor()));m.setMetallicFactor(Math.min(.2,m.getMetallicFactor()));}}
async function addPart(doc,file,{drop,scale,rot,pos,parent,recolor}){const src=await io.read(file);for(const n of src.getRoot().listNodes())if(drop&&drop.test(n.getName()))n.dispose();
 if(recolor)for(const m of src.getRoot().listMaterials()){m.setBaseColorTexture(null);m.setMetallicRoughnessTexture(null);m.setBaseColorFactor([...recolor,1]);m.setRoughnessFactor(.55);m.setMetallicFactor(0);}
 const map=mergeDocuments(doc,src);const sc=map.get(src.getRoot().listScenes()[0]);const w=doc.createNode('part_'+file.split('/').pop()).setScale([scale,scale,scale]).setRotation(rot||[0,0,0,1]).setTranslation(pos);
 for(const c of sc.listChildren()){sc.removeChild(c);w.addChild(c);}sc.dispose();parent.addChild(w);
 // зводимо буфери в один
 const B=doc.getRoot().listBuffers();for(const b of B.slice(1)){for(const a of doc.getRoot().listAccessors())if(a.getBuffer()===b)a.setBuffer(B[0]);b.dispose();}return w;}
const S136=3.5/1.9;// м на одиницю моделі Chenzoss
async function shahed(out,{black,kometa,starlink,manpads}){const doc=await io.read(SF+'sh136_chen.glb');const root=doc.getRoot().listScenes()[0];const P=worldVerts(doc);
 if(black)await darken(doc,.11,[.025,.027,.03]);
 const m=u=>u/S136;const dark=mat(doc,'kit_dark',[.06,.065,.07],.6,.3),grey=mat(doc,'kit_grey',[.12,.125,.13],.55,.5);
 if(kometa){const z=kometa.z,y=topAt(P,z-.03,z+.03,.03);cyl(doc,'kometa_base',[0,y-.004,z],m(.075),m(.07),m(.025),24,dark,root);cyl(doc,'kometa_dome',[0,y-.004+m(.025),z],m(.07),m(.045),m(.025),24,dark,root);console.log(out,'kometa y',y.toFixed(3));}
 if(starlink){const z=starlink.z,y=topAt(P,z-m(.15),z+m(.15),m(.15));const k=(.299/11.77)/S136;
   for(const dx of [-1,1])for(const dz of [-1,1])box(doc,'stl_post',[dx*m(.08),y+m(.015),z+dz*m(.09)],[m(.02),m(.04),m(.02)],grey,root);
   await addPart(doc,SF+'stlmini_rh.glb',{scale:k,pos:[0,y+m(.035)+1.19*k,z],parent:root,recolor:[.86,.87,.88]});
   box(doc,'stl_cable',[0,y+m(.012),z+m(.19)],[m(.015),m(.015),m(.12)],dark,root);console.log(out,'starlink y',y.toFixed(3));}
 if(manpads){// труба 1,55 м; торець з руків'ям і прицілом — до носа; кронштейн-рама на спині (фото refs/geran2_manpads_top.jpg)
   const k=(1.55/36.5)/S136,zf=-.95+.22*1.9,tz=zf+11*k;const y=topAt(P,zf,zf+1.55/S136,m(.08));const ty=y+m(.27);
   await addPart(doc,SF+'verba_sk.glb',{drop:/Rocket|stab/,recolor:[.11,.13,.09],scale:k,rot:[0,-Math.SQRT1_2,0,Math.SQRT1_2],pos:[0,ty,tz],parent:root});
   // A-подібні стійки (дві), поздовжня планка, хомути
   for(const zz of [zf+m(.42),zf+m(1.12)]){const yb=topAt(P,zz-.02,zz+.02,m(.12));const h=ty-m(.035)-yb;
     for(const sd of [-1,1])box(doc,'mp_leg',[sd*m(.045),yb+h/2,zz],[m(.022),h*1.04,m(.03)],grey,root,['z',sd*.32]);
     box(doc,'mp_clamp',[0,ty-m(.035),zz],[m(.09),m(.018),m(.05)],grey,root);box(doc,'mp_foot',[0,yb+m(.005),zz],[m(.16),m(.012),m(.07)],grey,root);}
   box(doc,'mp_rail',[0,ty-m(.045),zf+m(.77)],[m(.03),m(.02),m(.78)],grey,root);console.log(out,'manpads top',y.toFixed(3),'tube y',ty.toFixed(3));}
 await io.write(OUT+out+'.glb',doc);}
await shahed('sh136',{});
await shahed('ger2',{black:1,kometa:{z:-.18}});
await shahed('ger2s',{black:1,kometa:{z:-.3},starlink:{z:.02}});
await shahed('ger2m',{black:1,kometa:{z:.32},manpads:1});
// Shahed-238 / Герань-3: без текстур — сірий / чорний
for(const [out,col] of [['sh238',[.62,.64,.63]],['ger3',[.05,.052,.056]]]){const doc=await io.read(SF+'sh238_rudy.glb');for(const m of doc.getRoot().listMaterials()){m.setBaseColorFactor([...col,1]).setRoughnessFactor(.6).setMetallicFactor(.15);}await io.write(OUT+out+'.glb',doc);}
console.log('done');
