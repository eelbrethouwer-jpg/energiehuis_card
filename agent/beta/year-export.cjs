'use strict';
// Opt-in lokale koppeling (alleen bestanden): een klein, begrensd overzicht van de jaarvergelijking en van de adviezen, elk voor een HA-sensor.
// Alleen vooraf gekozen velden verlaten de app; geen token, geen ruwe metingen, geen uurreeksen.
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
        comparedHours:num(p.comparedHours),elapsedHours:num(p.elapsedHours),partial:p.partial===true,weatherAdjustedPct:w});
    }
  }
  const parts=[];
  for(const name of ORDER){
    const it=PICK.map(k=>items.find(i=>i.channel===name&&i.period===k)).find(Boolean);
    if(!it)continue;
    parts.push(`${it.name} ${it.label}: ${pct(it.diffPct)}${it.weatherAdjustedPct!==null?` (${pct(it.weatherAdjustedPct)} na correctie voor de buitentemperatuur)`:''}${it.partial?` (${it.comparedHours} van ${it.elapsedHours} uur vergeleken)`:''}`);
  }
  const line=parts.length?`${parts.join(' · ')} ten opzichte van dezelfde uren vorig jaar.`:'';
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
module.exports={yearSnapshot,writeYearSnapshot,writeAdviceSnapshot,ADVICE_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-adviezen.json',YEAR_SNAPSHOT_PATH:'/share/energiehuis_energy_agent/beta-jaarvergelijking.json'};
