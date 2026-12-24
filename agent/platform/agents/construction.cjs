'use strict';
// Construction Agent (niveau 3): materiaallijst, zaagplan en uitvoeringsplan uit een onderdelenlijst.
// Geen constructieve of vergunningstechnische garantie.
const {Blocked}=require('../runtime.cjs');
const {clean}=require('../../product/report.cjs');
const {douglasParts}=require('../feeds.cjs');
const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
// Eerst restlengtes uit de voorraad (kortste waarin het past), pas daarna een nieuwe plank.
function cutPlan(pieces,stockLength,kerf,offcuts=[]){
  const boards=[],impossible=[],spare=[...offcuts].sort((a,b)=>a-b).map(length=>({length,rest:length,pieces:[],fromStock:true}));
  const fits=(b,p)=>b.rest>=p.length+(b.pieces.length?kerf:0);
  const cut=(b,p)=>{b.rest-=p.length+(b.pieces.length?kerf:0);b.pieces.push({name:p.name,length:p.length});};
  for(const p of [...pieces].sort((a,b)=>b.length-a.length||a.name.localeCompare(b.name))){
    let board=spare.find(b=>fits(b,p))||boards.find(b=>fits(b,p));
    if(!board){
      if(p.length>stockLength){impossible.push(p);continue;}
      board={length:stockLength,rest:stockLength,pieces:[],fromStock:false};boards.push(board);
    }
    cut(board,p);
  }
  return {boards,used:spare.filter(b=>b.pieces.length),impossible};
}
function run(input){
  const {stockLength,kerf=4,pricePerBoard={},offcuts=[],keepFrom=300}=input;
  // Rechtstreeks uit de onderdelenlijst van Douglas, of als losse lijst.
  const parts=input.douglasCsv===undefined?input.parts:douglasParts(input.douglasCsv);
  if(!Array.isArray(parts)||!parts.length||parts.length>500)throw new Blocked('Onderdelenlijst ontbreekt of is te groot');
  if(!int(stockLength,500,8000)||!int(kerf,0,10))throw new Blocked('Handelslengte of zaagsnede ontbreekt');
  if(!Array.isArray(offcuts)||offcuts.length>200||offcuts.some(o=>!o||!int(o.length,1,8000)||!int(o.count??1,1,100)||typeof o.profile!=='string'||!o.profile))
    throw new Blocked('Restvoorraad: per regel profiel, lengte en aantal');
  if(!int(keepFrom,0,8000))throw new Blocked('Ongeldige minimale restlengte');
  const stock=profile=>offcuts.filter(o=>o.profile===profile).flatMap(o=>Array(o.count??1).fill(o.length));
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
    const plan=cutPlan(pieces,stockLength,kerf,stock(profile)),price=pricePerBoard[profile];
    if(plan.boards.length){if(Number.isFinite(price)&&price>=0)total+=price*plan.boards.length;else priced=false;}
    const all=[...plan.used,...plan.boards];
    // Wat overblijft na de laatste zaagsnede; bruikbare resten gaan terug in de voorraad.
    const rests=all.map(x=>Math.max(0,x.rest-(x.rest>0?kerf:0)));
    return {profile,boards:plan.boards.length,fromStock:plan.used.length,pieces:pieces.length,
      wasteMm:rests.filter(r=>r<keepFrom).reduce((s,r)=>s+r,0),keep:rests.filter(r=>r>=keepFrom&&r>0).sort((x,y)=>y-x),
      cuts:all.map(x=>({stockMm:x.length,fromStock:x.fromStock,rest:x.rest,pieces:x.pieces})),tooLong:plan.impossible};
  });
  const tooLong=materials.flatMap(m=>m.tooLong.map(p=>`${p.name} (${p.length} mm, ${m.profile})`));
  return {complete:!tooLong.length,materials,cost:priced?Math.round(total*100)/100:null,
    plan:[{step:'Maten controleren',check:'Alle maten op de werkplek nagemeten en gelijk aan de lijst'},
      {step:'Materiaal inkopen',check:materials.filter(m=>m.boards).map(m=>`${m.boards} × ${clean(m.profile,30)} van ${stockLength} mm`).join(', ')||'Niets: alles komt uit de restvoorraad'},
      {step:'Zagen volgens zaagplan',check:'Elk stuk gemerkt met de naam uit de lijst'},
      {step:'Proefpassen zonder te schroeven',check:'Haaksheid via gelijke diagonalen'},
      {step:'Monteren en afwerken',check:'Stabiliteit gecontroleerd; bij twijfel een vakman of constructeur raadplegen'}],
    missing:[...(priced?[]:['Prijs per plank voor niet elk profiel bekend']),...tooLong.map(t=>'Te lang voor de handelslengte: '+t)],
    notChecked:['Constructie en belasting','Vergunning en bouwregels','Schroeven en beslag']};
}
module.exports={id:'construction',version:'0.2.0',run,cutPlan};
