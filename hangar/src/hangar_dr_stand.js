  if(D.dr&&D.stand){const st=D.stand,L=D.len,g=new T.Group();g.name='stand';g.userData.nobox=1;   // демонстраційна стійка дрона
    // справжній низ фюзеляжу над стійкою: найнижча вершина в межах опорної плити (глобальний min.y — кілі/законцівки, а не черево)
    let y0=0;{O.pv.updateMatrixWorld(true);const cx=Math.max(.18,L*.09)/2+.04,cz=Math.max(.12,L*.05)/2+.04,inv=new T.Matrix4().copy(O.pv.matrixWorld).invert(),M=new T.Matrix4(),v=new T.Vector3();let mn=Infinity;
      O.m.traverse(o=>{if(!o.isMesh||!o.visible)return;const a=o.geometry.attributes.position,r=a.array,k=!a.normalized?1:r instanceof Int16Array?32767:r instanceof Int8Array?127:r instanceof Uint16Array?65535:r instanceof Uint8Array?255:1;M.multiplyMatrices(inv,o.matrixWorld);
        for(let i=0;i<a.count;i++){v.set(a.getX(i)/k,a.getY(i)/k,a.getZ(i)/k).applyMatrix4(M);if(Math.abs(v.x)<cx&&Math.abs(v.z)<cz&&v.y<mn)mn=v.y;}});
      if(isFinite(mn))y0=Math.max(0,mn);}
    O.standGap=y0;
    const mt=new T.MeshStandardMaterial({color:0x2b2f33,metalness:.65,roughness:.42}),ac=new T.MeshStandardMaterial({color:0xb3261e,metalness:.3,roughness:.5});[mt,ac].forEach(m=>{m.userData.op=1;m.userData.tr=false;m.userData.dw=true;F.mats.push(m);});
    const R=Math.min(.75,Math.max(.32,L*.17)),pr=Math.max(.035,L*.014);
    const base=new T.Mesh(new T.CylinderGeometry(R,R*1.06,.06,40),mt);base.position.y=.03;g.add(base);
    const ring=new T.Mesh(new T.TorusGeometry(R*.82,.012,8,48),ac);ring.rotation.x=PI/2;ring.position.y=.062;g.add(ring);
    const post=new T.Mesh(new T.CylinderGeometry(pr,pr*1.25,st-.08,20),mt);post.position.y=.06+(st-.08)/2;g.add(post);
    const head=new T.Mesh(new T.CylinderGeometry(pr*1.6,pr*1.2,.05,20),mt);head.position.y=st-.045;g.add(head);
    const cr=new T.Mesh(new T.BoxGeometry(Math.max(.18,L*.09),.025,Math.max(.12,L*.05)),mt);cr.position.y=st-.012;g.add(cr);
    O.m.position.y+=st-y0;O.pv.add(g);}
