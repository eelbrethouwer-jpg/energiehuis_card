'use strict';
// Opt-in lokale koppeling (alleen bestanden): een klein, begrensd overzicht van de jaarvergelijking van de adviezen en van de prijsverwachting, elk voor een HA-sensor.
// Alleen vooraf gekozen velden verlaten de app; geen token, geen ruwe metingen, geen uurreeksen.
const {NOT_CORRECTED,outdoorText}=require('./year-comparison.cjs');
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
module.exports={priceSnapshot,writePriceSnapshot,PRICE_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-prijsverwachting.json',yearSnapshot,writeYearSnapshot,writeAdviceSnapshot,ADVICE_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-adviezen.json',YEAR_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-jaarvergelijking.json'};
