/* ---------- вкладка «Ворог» · авіація ПКС РФ / армійська авіація (статичні моделі, ліниве завантаження) ---------- */
const EN_ST=(()=>{const A=(file,name,len,H,nose,o)=>Object.assign({file:'aircraft-3d/'+file+'.glb',name,len,nose,cock:[len*.3,H*.5],top:[-len*.12,H*.62],en:1},o||{});
 return {
  esu25:A('a_su25','Су-25СМ3',15.53,4.8,'-x'),
  esu34:A('a_su34','Су-34',23.34,6.09,'+z'),
  esu35:A('a_su35','Су-35С',21.9,5.9,'-z'),
  esu30:A('a_su30','Су-30СМ',21.94,6.36,'+z'),
  esu27:A('a_su27','Су-27',21.94,5.93,'-z'),
  emig31:A('a_mig31','МіГ-31К',22.69,6.15,'+z'),
  etu22:A('a_tu22','Ту-22М3',42.46,11.05,'+z'),
  etu95:A('a_tu95r','Ту-95МС',49.13,13.3,'-x'),
  etu160:A('a_tu160','Ту-160',54.1,13.1,'+z'),
  ea50:A('a_a50','А-50У',46.59,14.76,'+z'),
  eil76:A('a_il76r','Іл-76МД',46.59,14.76,'-x'),
  emi28:A('a_mi28b','Мі-28Н',21.2,4.7,'+z',{heli:1,cock:[5.5,2.2],top:[-2,3.8]}),
  emi8:A('a_mi8','Мі-8АМТШ',25.24,5.65,'+z',{heli:1,cock:[6.5,2.4],top:[-2.5,4.6]}),
  emi35:A('a_mi35','Мі-35М',21.35,6.5,'-z',{heli:1,cock:[5.5,2.2],top:[-2,4.2]})};})();
/* ---------- «Ворог» · дрони (ударні, розвідувальні, імітатори): моделі на демонстраційних стійках ---------- */
const EN_DRS=(()=>{const A=(file,name,len,H,nose,vs,sub,o)=>Object.assign({file:'aircraft-3d/'+file+'.glb',name,len,H,nose,cock:[len*.3,H*.5],top:[-len*.12,H*.62],en:1,dr:1,stand:.95,vs,sub},o||{});
 return {
  dsh131:A('a_dsh136','Shahed-131',2.6,.47,'-z',2.6,'КВІР Ірану'),
  dger1:A('a_dger2','Герань-1',2.6,.47,'-z',2.6,'ЗС РФ'),
  dsh136:A('a_dsh136','Shahed-136',3.5,.63,'-z',3.5,'КВІР Ірану'),
  dger2:A('a_dger2','Герань-2',3.5,.63,'-z',3.5,'ЗС РФ'),
  dger2s:A('a_dger2s','Герань-2 · Starlink',3.5,.7,'-z',3.5,'ЗС РФ'),
  dger2m:A('a_dger2m','Герань-2 · ПЗРК',3.5,.87,'-z',3.5,'ЗС РФ'),
  dsh238:A('a_dsh238','Shahed-238',3.5,.54,'-z',3.5,'КВІР Ірану'),
  dger3:A('a_dger3','Герань-3',3.5,.54,'-z',3.5,'ЗС РФ'),
  dgerb:A('a_dgerb','Гербера',1.9,.42,'-z',2,'ЗС РФ'),
  dmoln:A('a_dmoln','Молнія',1.2,.25,'+z',2,'ЗС РФ'),
  dlanc:A('a_dlanc','Ланцет-3',1.65,.5,'-z',1.7,'ЗС РФ'),
  dorl:A('a_dorl','Орлан-10',1.83,.5,'+z',3.1,'ЗС РФ'),
  dzala:A('a_dzala','ZALA 421-16Е2',1.73,.23,'-x',2.8,'ЗС РФ'),
  dmoh:A('a_dmoh','Mohajer-6',5.7,2.0,'+z',6.4,'КВІР Ірану · ЗС РФ',{stand:0})};})();
Object.assign(EN_ST,EN_DRS);
Object.assign(ST_DEF,EN_ST);
Object.keys(EN_ST).forEach(k=>{MODELS[k]={root:null,canopy:null,mats:[],pick:[],ready:false,loading:false};LAY[k]=LAY.su;RIG[k]=[];});
