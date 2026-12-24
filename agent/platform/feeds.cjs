'use strict';
// Invoer uit de bestaande apps, zonder overtikken. Alleen omzetten: geen netwerk en niets verzinnen.
const {Blocked}=require('./runtime.cjs');
// Datatak van de Ideeënradar: state.json bevat de items, meta.json wanneer er voor het laatst is verzameld.
// Verouderde gegevens worden niet als actueel gebruikt.
function radarItems(state,meta,{now,maxAgeHours=72}){
  if(state?.state_schema!==1||!state.items)throw new Blocked('Onbekend formaat van de Ideeënradar');
  const at=meta?.state_schema===1?Date.parse(meta.last_success_at||''):NaN;
  if(!Number.isFinite(at)||now-at>maxAgeHours*3600000||at-now>3600000)throw new Blocked('Gegevens van de Ideeënradar zijn verouderd of zonder datum');
  return Object.values(state.items);
}
// pitmaster-state.json: de Pitmaster Agent legt per bereiding de afwijking van zijn eerste schatting al vast.
function pitmasterOutcomes(state){
  if(!Array.isArray(state?.history))throw new Blocked('Geen historie van de Pitmaster Agent');
  return state.history.filter(h=>typeof h?.dish==='string'&&Number.isFinite(h.at)&&Number.isFinite(h.errorMin))
    .map(h=>({id:`${h.dish}@${h.at}`,name:h.dish,diffMin:h.errorMin}));
}
// Onderdelenlijst (CSV) van Douglas Designer.
function csvRows(text){
  const rows=[[]];let cell='',quoted=false;
  const s=String(text).replace(/^\uFEFF/,'');
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quoted){if(c==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}
    else if(c==='"')quoted=true;
    else if(c===';'){rows.at(-1).push(cell);cell='';}
    else if(c==='\n'){rows.at(-1).push(cell);cell='';rows.push([]);}
    else if(c!=='\r')cell+=c;
  }
  if(quoted)throw new Blocked('CSV is afgebroken');
  rows.at(-1).push(cell);
  return rows.filter(r=>r.length>1||r[0]!=='');
}
function douglasParts(text){
  if(typeof text!=='string'||text.length>500000)throw new Blocked('Geen onderdelenlijst');
  const [head,...rows]=csvRows(text);
  const column=name=>{const i=head?.indexOf(name)??-1;if(i<0)throw new Blocked('Kolom ontbreekt: '+name);return i;};
  const name=column('Onderdeel'),profile=column('Profiel'),length=column('Lengte (mm)');
  return rows.map((r,n)=>{
    const mm=Number(r[length]);
    if(r.length!==head.length||!Number.isInteger(mm)||mm<=0||!r[profile])throw new Blocked(`Regel ${n+2} van de onderdelenlijst is onvolledig`);
    return {name:r[name],profile:r[profile],length:mm,count:1};
  });
}
// Knelpunten uit de uitvoer van andere agents: daar mag de Innovation Agent gericht op letten.
function bottlenecks({quality=null,qualityProject=null,energy=null,pitmaster=null}){
  const out=[];
  if(quality&&quality.verdict!=='GO'&&qualityProject)out.push({project:qualityProject,why:'tests niet geslaagd',terms:['test','testing','ci']});
  if(energy&&(energy.stale||energy.health!=='healthy'))out.push({project:'energiehuis',why:'Energy Agent-gegevens verouderd of ongezond',terms:['sensor','data quality','reliability']});
  if(pitmaster?.attention?.some(a=>a.level==='no_data'))out.push({project:'bbq',why:'thermometer levert geen metingen',terms:['meater','bluetooth','thermometer']});
  return out;
}
module.exports={radarItems,pitmasterOutcomes,douglasParts,bottlenecks};
