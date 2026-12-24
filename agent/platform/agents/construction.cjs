'use strict';
// Construction Agent (niveau 3): materiaallijst, zaagplan en uitvoeringsplan uit een onderdelenlijst.
// Geen constructieve of vergunningstechnische garantie.
const {Blocked}=require('../runtime.cjs');
const {clean}=require('../../product/report.cjs');
const {douglasParts}=require('../feeds.cjs');
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
function cutPlan(pieces,stockLength,kerf){
  const boards=[],impossible=[];
  for(const p of [...pieces].sort((a,b)=>b.length-a.length||a.name.localeCompare(b.name))){
    if(p.length>stockLength){impossible.push(p);continue;}
    const board=boards.find(b=>b.rest>=p.length+kerf)||boards[boards.push({rest:stockLength,pieces:[]})-1];
    board.rest-=p.length+(board.pieces.length?kerf:0);
    board.pieces.push({name:p.name,length:p.length});
  }
  return {boards,impossible};
}
function run(input){
  const {stockLength,kerf=4,pricePerBoard={}}=input;
  // Rechtstreeks uit de onderdelenlijst van Douglas, of als losse lijst.
  const parts=input.douglasCsv===undefined?input.parts:douglasParts(input.douglasCsv);
  if(!Array.isArray(parts)||!parts.length||parts.length>500)throw new Blocked('Onderdelenlijst ontbreekt of is te groot');
  if(!int(stockLength,500,8000)||!int(kerf,0,10))throw new Blocked('Handelslengte of zaagsnede ontbreekt');
  const groups=new Map();
  parts.forEach((p,i)=>{
    if(!p||!int(p.length,1,20000)||!int(p.count??1,1,200)||typeof p.profile!=='string'||!p.profile)
      throw new Blocked(`Onderdeel ${i+1}: lengte, aantal of profiel ontbreekt; maten worden niet verzonnen`);
    const list=groups.get(p.profile)||groups.set(p.profile,[]).get(p.profile);
    for(let n=0;n<(p.count??1);n++)list.push({name:clean(p.name||`Onderdeel ${i+1}`,60),length:p.length});
    if(list.length>5000)throw new Blocked('Te veel zaagstukken');
  });
  let total=0,priced=true;
  const materials=[...groups].map(([profile,pieces])=>{
    const plan=cutPlan(pieces,stockLength,kerf),price=pricePerBoard[profile];
    if(Number.isFinite(price)&&price>=0)total+=price*plan.boards.length;else priced=false;
    const used=pieces.filter(p=>p.length<=stockLength).reduce((s,p)=>s+p.length,0);
    return {profile,boards:plan.boards.length,pieces:pieces.length,wasteMm:plan.boards.length*stockLength-used,cuts:plan.boards,tooLong:plan.impossible};
  });
  const tooLong=materials.flatMap(m=>m.tooLong.map(p=>`${p.name} (${p.length} mm, ${m.profile})`));
  return {complete:!tooLong.length,materials,cost:priced?Math.round(total*100)/100:null,
    plan:[{step:'Maten controleren',check:'Alle maten op de werkplek nagemeten en gelijk aan de lijst'},
      {step:'Materiaal inkopen',check:materials.map(m=>`${m.boards} × ${clean(m.profile,30)} van ${stockLength} mm`).join(', ')},
      {step:'Zagen volgens zaagplan',check:'Elk stuk gemerkt met de naam uit de lijst'},
      {step:'Proefpassen zonder te schroeven',check:'Haaksheid via gelijke diagonalen'},
      {step:'Monteren en afwerken',check:'Stabiliteit gecontroleerd; bij twijfel een vakman of constructeur raadplegen'}],
    missing:[...(priced?[]:['Prijs per plank voor niet elk profiel bekend']),...tooLong.map(t=>'Te lang voor de handelslengte: '+t)],
    notChecked:['Constructie en belasting','Vergunning en bouwregels','Schroeven en beslag']};
}
module.exports={id:'construction',version:'0.1.0',run,cutPlan};
