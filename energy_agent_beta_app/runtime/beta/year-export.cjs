'use strict';
// Opt-in lokale koppeling (alleen bestanden): een klein, begrensd overzicht van de jaarvergelijking van de adviezen, van de prijsverwachting van de vloerverwarming, van de cv-ketel en van het sluipverbruik, elk voor HA-sensoren.
// Alleen vooraf gekozen velden verlaten de app; geen token, geen ruwe metingen, geen uurreeksen.
const {NOT_CORRECTED,outdoorText}=require('./year-comparison.cjs');
const {dayStart,CFG:FLOOR}=require('../predictive/floor-heating.cjs');
const {roundParts,CFG:BOILER}=require('../predictive/boiler.cjs');
const fs=require('node:fs'),path=require('node:path');
const NAMES={gridImportKwh:'Stroomafname',gridExportKwh:'Teruglevering',gasM3:'Gas',practiceImportKwh:'Praktijkruimte'};
const ORDER=['gasM3','gridImportKwh','gridExportKwh'];      // praktijkruimte alleen als er genoeg data is, maar niet in de korte regel
const PICK=['week','today'];                                // voorkeursperiode voor de korte regel
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const pct=v=>`${v>0?'+':v<0?'−':'±'}${String(Math.abs(v)).replace('.',',')}%`;
function yearSnapshot(cmp,now=Date.now()){
  const asOf=new Date(now).toISOString();
  if(!cmp||!cmp.comparison||!cmp.comparison.channels)return {schema:1,asOf,status:'none',line:'',items:[]};
  const items=[];
  for(const [name,ch] of Object.entries(cmp.comparison.channels)){
    if(!NAMES[name]||!ch||!ch.available)continue;
    for(const p of ch.periods||[]){
      if(p.status!=='ok'||num(p.diffPct)===null)continue;
      const w=p.weather&&p.weather.status==='ok'?num(p.weather.adjustedDiffPct):null;
      items.push({channel:name,name:NAMES[name],period:p.period,label:String(p.label||'').slice(0,40),unit:ch.unit,diffPct:p.diffPct,diffValue:num(p.diffValue),
        comparedHours:num(p.comparedHours),elapsedHours:num(p.elapsedHours),partial:p.partial===true,weatherAdjustedPct:w,outdoorC:num(p.outdoor?.current),outdoorPreviousC:num(p.outdoor?.previous)});
    }
  }
  const parts=[];let outdoor='';
  for(const name of ORDER){
    const it=PICK.map(k=>items.find(i=>i.channel===name&&i.period===k)).find(Boolean);
    if(!it)continue;
    const notes=[it.weatherAdjustedPct!==null?`${pct(it.weatherAdjustedPct)} na correctie voor de buitentemperatuur`:NOT_CORRECTED[name],it.partial?`${it.comparedHours} van ${it.elapsedHours} uur vergeleken`:null].filter(Boolean);
    parts.push(`${it.name} ${it.label}: ${pct(it.diffPct)}${notes.length?` (${notes.join('; ')})`:''}`);
    if(!outdoor&&it.outdoorC!==null&&it.outdoorPreviousC!==null)outdoor=outdoorText({outdoor:{current:it.outdoorC,previous:it.outdoorPreviousC}});
  }
  const line=parts.length?`${parts.join(' · ')} ten opzichte van dezelfde uren vorig jaar.${outdoor}`:'';
  return {schema:1,asOf,status:parts.length?'ok':'insufficient',line,items:items.slice(0,24)};
}
function writeFile(out,dest){
  fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
  const tmp=dest+'.tmp-'+process.pid;
  try{fs.writeFileSync(tmp,JSON.stringify(out),{mode:0o600});fs.renameSync(tmp,dest);}
  finally{try{fs.unlinkSync(tmp);}catch{}}
  return out;
}
const writeYearSnapshot=(cmp,dest,now=Date.now())=>writeFile(yearSnapshot(cmp,now),dest);
// Adviezen: de lijst uit advice-list.cjs is al begrensd tot vaste velden.
const writeAdviceSnapshot=({advice,practiceWeather},dest,now=Date.now())=>writeFile({schema:1,asOf:new Date(now).toISOString(),practice:practiceWeather,advice},dest);
// Prijsverwachting: alleen uren zonder bekend tarief, met de gemeten fout van de gebruikte methode. asOf is het moment van de berekening zelf, zodat een storing het bestand laat verouderen.
const r4=v=>num(v)===null?null:Math.round(v*1e4)/1e4;
function priceSnapshot(payload,now=Date.now()){
  const p=payload?.snapshot?.prices,method=p?.forecastMethod||null,measured=(payload?.learning?.prices?.daily||[]).map(d=>d.methods?.[method]).filter(m=>num(m?.maeEurKwh)!==null&&num(m?.biasEurKwh)!==null).slice(0,7);
  const avg=f=>measured.length?r4(measured.reduce((s,m)=>s+m[f],0)/measured.length):null;
  const hours=(p?.forecastHours||[]).filter(h=>num(h.priceEurKwh)!==null&&Date.parse(h.start)+3600e3>now).slice(0,120).map(h=>({start:h.start,price:r4(h.priceEurKwh),low:r4(h.low),high:r4(h.high)}));
  return {schema:1,asOf:payload?.snapshot?.generatedAt||new Date(now).toISOString(),method,accuracy:{days:measured.length,maeEurKwh:avg('maeEurKwh'),biasEurKwh:avg('biasEurKwh')},hours};
}
const writePriceSnapshot=(payload,dest,now=Date.now())=>writeFile(priceSnapshot(payload,now),dest);
// Vloerverwarming: tien waarden voor het dashboard. value is null als er te weinig gemeten is, nooit 0. asOf is het moment van het lezen zelf, zodat een storing het bestand laat verouderen.
// validUntil: na middernacht betekenen vandaag en gisteren iets anders; een blijvend oud bestand telt dan niet meer.
function floorSnapshot(v,now=Date.now()){
  const r2=x=>num(x)===null?null:Math.round(x*100)/100,b=v.status==='ok',seen=(v.today?.coverage||0)+(v.yesterday?.coverage||0)>0,status=b?'ok':seen?'leert_nog':'geen_gegevens',values={};
  const put=(key,x,days,costDays,extra={})=>{
    const ok=b&&num(x?.kwh)!==null,euro=ok&&num(x.costEur)!==null,edge=k=>euro&&x.kwh>0?r2(x.costEur*x[k]/x.kwh):null;
    values['badkamervloer_'+key]={value:ok?r2(x.kwh):null,laag:ok?r2(x.low):null,hoog:ok?r2(x.high):null,gemeten_dagen:days,...extra};
    values['badkamervloer_kosten_'+key]={value:euro?r2(x.costEur):null,laag:edge('low'),hoog:edge('high'),gemeten_dagen:costDays,...extra};
  };
  const one=d=>d&&d.complete?1:0,cover=d=>({dekking_procent:d?Math.round(d.coverage*100):0});
  put('vandaag',v.today?.coverage>=FLOOR.minCoverage?v.today:null,0,0,cover(v.today));
  // Kort na middernacht is gisteren nog niet volledig gelezen: dan onbekend.
  put('gisteren',one(v.yesterday)?v.yesterday:null,one(v.yesterday),v.yesterday?.costEur===null?0:one(v.yesterday),cover(v.yesterday));
  put('gemiddeld',v.average,v.average?.days||0,v.average?.costDays||0);
  put('maand',v.month,v.month.days,v.month.costDays,{verstreken_dagen:v.month.elapsedDays});
  const p=v.today?.practice,w=v.practice.warm;
  values.praktijk_verwarming_vandaag={value:v.practice.separated?r2(p?.heatingKwh):null,praktijk_totaal:p&&p.coverage>=FLOOR.minCoverage?r2(p.kwh):null};
  values.praktijk_warm_verwarmd_24u={value:w?r2(w.minutes/60):null,gemeten_temperatuur:r2(w?.tempC),ingestelde_temperatuur:r2(w?.setC),vanaf_graden_boven_instelling:FLOOR.hotAboveC};
  return {schema:1,asOf:v.asOf,validUntil:new Date(dayStart(now,-1)).toISOString(),status,practiceStatus:v.practice.separated?'ok':p&&p.coverage>0?'leert_nog':'geen_gegevens',values};
}
const writeFloorSnapshot=(view,dest,now=Date.now())=>view.asOf?writeFile(floorSnapshot(view,now),dest):null;
// Cv-ketel: vijf waarden uit boilerView, zonder eigen berekening. Alleen aantallen douches, nooit tijden. status per waarde: ok, leert_nog (verdeling nog niet geleerd) of geen_gegevens.
function boilerSnapshot(v,now=Date.now()){
  const values={},some=d=>(d?.coverage||0)>0;
  const gas=(key,d,use)=>{
    const ok=use&&d.gasCoverage>=BOILER.minCoverage&&num(d.totalM3)!==null,split=ok&&num(d.heatingM3)!==null;
    values['cv_gas_'+key]={value:ok?d.totalM3:null,verwarming:split?d.heatingM3:null,warm_water:split?d.waterM3:null,onduidelijk:split?d.unclearM3:null,dekking_procent:d?Math.round(d.coverage*100):0,status:split?'ok':ok&&d.demandCoverage>0?'leert_nog':'geen_gegevens'};
  };
  const wash=(key,d,use)=>{
    const s=use&&d.coverage>=BOILER.minCoverage?d.showers:null;
    values['douches_'+key]={value:s?s.count:null,mogelijk:s?num(s.possible):null,status:!s?'geen_gegevens':num(s.possible)===null?'leert_nog':'ok'};
  };
  // Kort na middernacht is gisteren nog niet volledig gelezen: dan onbekend.
  for(const f of [gas,wash]){f('vandaag',v.today,Boolean(v.today));f('gisteren',v.yesterday,v.yesterday?.closed===true);}
  const a=v.average,p=a?roundParts(a.totalM3,[a.heatingM3,a.waterM3,a.unclearM3]):[null,null,null];
  values.cv_gas_gemiddeld={value:a?Math.round(a.totalM3*100)/100:null,verwarming:p[0],warm_water:p[1],onduidelijk:p[2],gemeten_dagen:a?a.days:0,status:a?'ok':some(v.today)||some(v.yesterday)?'leert_nog':'geen_gegevens'};
  return {schema:1,asOf:v.asOf,validUntil:new Date(dayStart(now,-1)).toISOString(),values};
}
const writeBoilerSnapshot=(view,dest,now=Date.now())=>view.asOf?writeFile(boilerSnapshot(view,now),dest):null;
// Sluipverbruik: één waarde uit patterns.standby, zonder eigen berekening. Zonder genoeg nachten is de stand onbekend, nooit 0.
const PRACTICE={excluded:'afgetrokken',not_subtracted:'niet_afgetrokken',unknown:'onbekend'};
function standbySnapshot(s,asOf){
  const watt=v=>num(v)===null?null:Math.round(v),value=watt(s.currentW);
  return {schema:1,asOf,value,status:value===null?'geen_gegevens':s.status==='rising'?'gestegen':s.status==='normal'?'normaal':'leert_nog',
    eerder:value===null?null:watt(s.referenceW),nachten:s.recentNights,nachten_eerder:s.referenceNights,praktijk:PRACTICE[s.practice]||'onbekend',
    weken:(s.weeks||[]).slice(-8).map(w=>({van:w.from,tot:w.to,nachten:w.nights,watt:watt(w.watts)}))};
}
// latest = laatste geslaagde analyse. Lukt de analyse niet meer, dan veroudert het bestand vanzelf.
const writeStandbySnapshot=(latest,dest)=>latest?.at&&latest.patterns?.standby?writeFile(standbySnapshot(latest.patterns.standby,latest.at),dest):null;
module.exports={standbySnapshot,writeStandbySnapshot,STANDBY_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-sluipverbruik.json',boilerSnapshot,writeBoilerSnapshot,BOILER_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-cv-ketel.json',floorSnapshot,writeFloorSnapshot,FLOOR_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-vloerverwarming.json',priceSnapshot,writePriceSnapshot,PRICE_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-prijsverwachting.json',yearSnapshot,writeYearSnapshot,writeAdviceSnapshot,ADVICE_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-adviezen.json',YEAR_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-jaarvergelijking.json'};
