'use strict';
// Voordeligste startmoment voor wasmachine en vaatwasser, morgenochtend. ALLEEN ADVIES: de uitkomst is data; er wordt niets gestart of aangestuurd.
// Rekent uitsluitend met bevestigde prijzen (nooit met de verwachting). Het verbruik en de duur per programma zijn aannames, niet gemeten;
// de energie wordt gelijk over de looptijd verdeeld.
const {normalize}=require('./price-forecast.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
const MIN=60000,QUARTER=15*MIN;
const WINDOW=Object.freeze({fromHour:6,toHour:12});                       // een start van 06:00 tot 12:00
const PROGRAMS=Object.freeze([
  {id:'was-eco',label:'Wasmachine eco 40-60',kwh:0.8,minutes:195},
  {id:'was-60',label:'Wasmachine 60 °C',kwh:1.3,minutes:135},
  {id:'was-kort',label:'Wasmachine kort 30 °C',kwh:0.35,minutes:45},
  {id:'vaat-eco',label:'Vaatwasser eco',kwh:0.9,minutes:210},
  {id:'vaat-intensief',label:'Vaatwasser intensief',kwh:1.5,minutes:150},
  {id:'vaat-kort',label:'Vaatwasser kort',kwh:1.1,minutes:60}
].map(Object.freeze));
// Kosten van een programma dat op `start` begint; null zodra een deel van de looptijd geen bevestigde prijs heeft.
function runCost(segments,start,{kwh,minutes}){
  const end=start+minutes*MIN;let covered=0,cost=0;
  for(const s of segments){
    const ms=Math.min(end,s.start+s.durationMinutes*MIN)-Math.max(start,s.start);
    if(ms>0){covered+=ms;cost+=kwh*ms/(minutes*MIN)*s.priceEurKwh;}
  }
  return end-start-covered<1000?cost:null;
}
// De eerstvolgende ochtend: vóór 06:00 is dat die van vandaag, daarna die van morgen.
function nextMorning(now){
  const p=localParts(now),d=new Date(Date.UTC(p.year,p.month-1,p.day+(p.hour<WINDOW.fromHour?0:1)));
  const at=h=>zonedToUtc(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),h,0);
  return {from:at(WINDOW.fromHour),to:at(WINDOW.toHour)};
}
const iso=ms=>new Date(ms).toISOString();
// known: bevestigde tariefvakken {start,durationMinutes,priceEurKwh}; priceProblem: uitleg als de prijssensor niets bruikbaars levert.
function applianceAdvice({now,known=[],priceProblem=null}){
  const segments=normalize(known).segments,{from,to}=nextMorning(now);
  const programs=PROGRAMS.map(program=>{
    let best=null,missing=0;
    for(let start=from;start<to;start+=QUARTER){
      const cost=runCost(segments,start,program);
      if(cost===null)missing++;
      else if(!best||cost<best.costEur-1e-9)best={start,costEur:cost};     // gelijke kosten: de vroegste start
    }
    if(!best)return {...program,status:'prices_missing',reason:priceProblem||'De prijzen voor morgenochtend zijn nog niet (volledig) bekend.'};
    const nowCost=runCost(segments,now,program);
    return {...program,status:'ok',startAt:iso(best.start),readyAt:iso(best.start+program.minutes*MIN),costEur:best.costEur,
      nowCostEur:nowCost,savingEur:nowCost===null?null:nowCost-best.costEur,complete:missing===0};
  });
  return {advisoryOnly:true,automaticAction:false,date:dateKey(from),computedAt:iso(now),window:{from:iso(from),to:iso(to)},programs};
}
module.exports={PROGRAMS,applianceAdvice};
