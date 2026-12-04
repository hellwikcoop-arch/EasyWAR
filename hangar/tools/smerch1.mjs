import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);const doc=await io.read('../objv/smerch.glb');
const body=doc.getRoot().listNodes().find(n=>n.getName()==='Object_5').getMesh().listPrimitives()[0];
const a=body.getAttribute('POSITION');const n=a.getCount(),v=[];const cx=194;
const H={};for(let i=0;i<n;i++){a.getElement(i,v);const X=-v[1]/1000,Y=v[2]/1000,Z=-(v[0]-cx)/1000;if(Y<1.35&&Math.abs(Z)>.8){const k=Math.round(X*10)/10;H[k]=(H[k]||0)+1;}}
console.log(Object.entries(H).sort((p,q)=>+p[0]-+q[0]).map(([k,c])=>k+':'+c).join(' '));
let ymin=1e9,ymax=-1e9;for(let i=0;i<n;i++){a.getElement(i,v);const Y=v[2]/1000;}
// launcher heights histogram for X>-?:
const H2={};for(let i=0;i<n;i++){a.getElement(i,v);const X=-v[1]/1000,Y=v[2]/1000;if(Y>2.0){const k=Math.round(X);H2[k]=(H2[k]||0)+1;}}console.log('high',JSON.stringify(H2));
const B={};for(let i=0;i<n;i++){a.getElement(i,v);const X=-v[1]/1000,Y=v[2]/1000,Z=-(v[0]-cx)/1000;if(Math.abs(Z)>.7&&Y<.12){const k=(Math.round(X*20)/20).toFixed(2);B[k]=Math.min(B[k]??9,Y);}}
console.log('bottom',Object.keys(B).sort((p,q)=>p-q).join(' '));
const Zs={};for(let i=0;i<n;i++){a.getElement(i,v);const X=-v[1]/1000,Y=v[2]/1000,Z=-(v[0]-cx)/1000;if(Y<1.3&&Y>.4&&Math.abs(Z)>.7){const k=(Math.round(Z*10)/10).toFixed(1);Zs[k]=(Zs[k]||0)+1;}}console.log('Z',JSON.stringify(Zs));
let maxY=0,minY=9;for(let i=0;i<n;i++){a.getElement(i,v);const Y=v[2]/1000;maxY=Math.max(maxY,Y);}console.log('maxY',maxY);
