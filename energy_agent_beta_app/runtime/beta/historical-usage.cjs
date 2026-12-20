'use strict';
// Historisch verbruik per kalendermaand (referentie, schema 'historical-usage/1'). Pure functies: geen netwerk, geen bestanden, geen koppeling met budget, prijs of advies.
// Regels: onbekend = null (nooit 0); praktijkruimte wordt nooit bij het net opgeteld; geen geldbedragen.
const SCHEMA='historical-usage/1',CHANNELS=Object.freeze({gridImportKwh:'kWh',gridExportKwh:'kWh',practiceImportKwh:'kWh',practiceExportKwh:'kWh',gasM3:'m3'});
const MONTH=/^(\d{4})-(0[1-9]|1[0-2])$/,MAX_MONTHS=24,DAY_KEYS=['knownDays','daysInMonth'];
const daysIn=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const fail=m=>{throw Error('historical_usage_json: '+m);};
const hasEur=o=>Object.keys(o).some(k=>/eur/i.test(k));
function validateUsage(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('moet een JSON-object zijn');
  if(raw.schema!==SCHEMA)fail(`schema moet ${SCHEMA} zijn`);
  if(hasEur(raw))fail('geldbedragen zijn niet toegestaan');
  for(const k of Object.keys(raw))if(!['schema','source','datasetSha256','timezone','months'].includes(k))fail(`onbekende sleutel: ${k}`);
  if(raw.timezone!==undefined&&raw.timezone!=='Europe/Amsterdam')fail('timezone moet Europe/Amsterdam zijn');
  if(raw.source!==undefined&&(typeof raw.source!=='string'||raw.source.length>80))fail('source moet tekst zijn (maximaal 80 tekens)');
  if(raw.datasetSha256!==undefined&&!/^[0-9a-f]{64}$/.test(String(raw.datasetSha256)))fail('datasetSha256 moet 64 hex-tekens zijn');
  if(!raw.months||typeof raw.months!=='object'||Array.isArray(raw.months))fail('months moet een object zijn');
  const keys=Object.keys(raw.months);
  if(!keys.length)fail('months is leeg');if(keys.length>MAX_MONTHS)fail(`maximaal ${MAX_MONTHS} maanden`);
  const months={};
  for(const key of keys.sort()){
    const mm=MONTH.exec(key);if(!mm)fail(`maandsleutel moet JJJJ-MM zijn: ${key}`);
    const v=raw.months[key];if(!v||typeof v!=='object'||Array.isArray(v))fail(`${key}: moet een object zijn`);
    if(hasEur(v))fail(`${key}: geldbedragen zijn niet toegestaan`);
    const out={};
    for(const [k,x] of Object.entries(v)){
      if(k in CHANNELS){if(x!==null&&!(typeof x==='number'&&Number.isFinite(x)&&x>=0))fail(`${key}.${k}: moet een getal ≥ 0 of null zijn`);out[k]=x;}
      else if(DAY_KEYS.includes(k)){if(!Number.isInteger(x)||x<0||x>31)fail(`${key}.${k}: moet een geheel getal 0..31 zijn`);out[k]=x;}
      else fail(`${key}: onbekende sleutel ${k}`);
    }
    if(!DAY_KEYS.every(k=>k in out))fail(`${key}: knownDays en daysInMonth zijn verplicht`);
    if(out.daysInMonth!==daysIn(Number(mm[1]),Number(mm[2])))fail(`${key}: daysInMonth klopt niet met de kalender`);
    if(out.knownDays>out.daysInMonth)fail(`${key}: knownDays is groter dan daysInMonth`);
    if(!Object.keys(CHANNELS).some(k=>k in out))fail(`${key}: geen enkel kanaal`);
    months[key]=out;
  }
  return {schema:SCHEMA,source:raw.source??null,datasetSha256:raw.datasetSha256??null,timezone:'Europe/Amsterdam',months};
}
// Samenvatting voor Beheer. Totalen alleen over maanden waar het kanaal bekend is; geen schatting voor onbekende dagen.
function summarize(usage){
  if(!usage)return null;
  const keys=Object.keys(usage.months).sort(),totals={};
  for(const ch of Object.keys(CHANNELS)){
    const vals=keys.map(k=>usage.months[k][ch]).filter(v=>v!==undefined&&v!==null);
    if(vals.length)totals[ch]={unit:CHANNELS[ch],value:vals.reduce((a,v)=>a+Math.round(v*1000),0)/1000,months:vals.length};
  }
  return {source:usage.source,datasetSha256:usage.datasetSha256,monthCount:keys.length,first:keys[0],last:keys.at(-1),totals,
    rows:keys.map(k=>({month:k,...usage.months[k],complete:usage.months[k].knownDays===usage.months[k].daysInMonth})),
    notes:['Eigen historie uit aangeleverde meterstanden; niet door de agent gemeten.','Referentie: beïnvloedt geen budget, prijs of laadadvies.','Onbekend blijft onbekend; er wordt niets opgevuld of geschat.']};
}
module.exports={validateUsage,summarize,SCHEMA,CHANNELS};
