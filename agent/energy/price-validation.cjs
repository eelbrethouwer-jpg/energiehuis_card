'use strict';
// Validatie van een prijssensor (bijv. Zonneplan): eenheid, plausibiliteit, tijdzone, rasters, dekking, DST en actualiteit.
// Uitkomst: 'valid' | 'uncertain' | 'invalid'. Bij 'invalid' geen laadadvies; bij 'uncertain' wel, met zichtbare onzekerheid. Verzint nooit een prijs.
const {entries,priceHealth}=require('./prices.cjs');
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const QUARTER=900000,HOUR=3600000;
const UNITS=Object.freeze({'eur/kwh':1,'€/kwh':1,'euro/kwh':1,'ct/kwh':0.01,'cent/kwh':0.01,'c/kwh':0.01,'eur/mwh':0.001,'€/mwh':0.001});
const TZ=/(Z|[+-]\d{2}:?\d{2})$/i;
const KEYS=['forecast','prices','data','raw_today','raw_tomorrow'];
const START=['start_date','start','start_time','startsAt','datetime','time','from','date'];
const median=v=>{const s=[...v].sort((a,b)=>a-b),m=s.length>>1;return s.length?(s.length%2?s[m]:(s[m-1]+s[m])/2):null;};
function validatePriceEntity(entity,now,{maxAgeMinutes=120,tomorrowAfterHour=15}={}){
  const findings=[],add=(severity,code,message)=>findings.push({severity,code,message});
  const out=()=>({level:findings.some(f=>f.severity==='error')?'invalid':findings.some(f=>f.severity==='warn')?'uncertain':'valid',findings,unit,coverage,priceRange});
  let unit={raw:null,factor:null,known:false},coverage={slots:0},priceRange=null;
  if(!entity){add('error','missing','De prijssensor ontbreekt.');return out();}
  const health=priceHealth(entity,now,maxAgeMinutes);
  if(!health.ok)add('error','unhealthy',health.reason);
  const raw=String(entity.attributes?.unit_of_measurement??'').trim().toLowerCase();
  unit={raw:raw||null,factor:UNITS[raw]??null,known:raw in UNITS};
  const slots=entries(entity).sort((a,b)=>a.t-b.t);
  if(!slots.length){
    const rawNums=KEYS.flatMap(k=>Array.isArray(entity.attributes?.[k])?entity.attributes[k]:[]).map(x=>{let v=x?.price_tax_included??x?.price_incl_tax??x?.price??x?.value??x?.price_per_kwh??x?.tariff??x?.amount;if(v&&typeof v==='object')v=v.amount??v.value;return Number(String(v).replace(',','.'));}).filter(Number.isFinite);
    if(rawNums.length){add('error','implausible_raw',`Alle ${rawNums.length} prijzen liggen buiten het plausibele bereik (${Math.min(...rawNums)} tot ${Math.max(...rawNums)}): waarschijnlijk een verkeerde eenheid (ct/kWh of €/MWh zonder eenheid). Geen advies.`);return out();}
  }
  if(!slots.length){add('error','no_forecast','Geen bruikbare prijsverwachting in de attributen (geen herkenbare lijst met tijdstip en prijs).');return out();}
  const prices=slots.map(s=>s.p),med=median(prices);
  priceRange={min:Math.min(...prices),max:Math.max(...prices),median:med};
  // Eenheid: een onbekende of ontbrekende eenheid wordt niet stilzwijgend vertrouwd.
  if(!unit.known){
    if(med>=0.005&&med<=1.5)add('warn','unit_assumed',`Eenheid ${raw?`"${raw}" onbekend`:'ontbreekt'}; aangenomen €/kWh omdat de waarden daarbij passen.`);
    else add('error','unit_unknown',`Eenheid ${raw?`"${raw}" onbekend`:'ontbreekt'} en de waarden (mediaan ${med.toFixed(3)}) passen niet bij €/kWh.`);
  }
  if(priceRange.max>2||priceRange.min<-0.5)add('error','implausible',`Onwaarschijnlijke prijzen (${priceRange.min.toFixed(3)} tot ${priceRange.max.toFixed(3)} €/kWh na omrekening): eenheid of bron klopt waarschijnlijk niet.`);
  // Tijdzone: tijdstippen zonder zone worden door JavaScript in de lokale zone van de server gelezen.
  const rawStarts=KEYS.flatMap(k=>Array.isArray(entity.attributes?.[k])?entity.attributes[k]:[]).map(x=>START.map(f=>x?.[f]).find(v=>v!==undefined)).filter(v=>typeof v==='string');
  if(rawStarts.some(s=>!TZ.test(s.trim())))add('warn','no_timezone','Tijdstippen zonder tijdzone: de uitkomst hangt af van de tijdzone van de server.');
  if(slots.some(s=>s.t%QUARTER!==0))add('warn','off_grid','Tijdstippen buiten het kwartierraster.');
  // Dekking vanaf nu.
  const future=slots.filter(s=>s.t+QUARTER>now);
  const diffs=[];for(let i=1;i<slots.length;i++)diffs.push(slots[i].t-slots[i-1].t);
  const step=median(diffs.filter(d=>d>0))||HOUR;
  coverage={slots:slots.length,futureSlots:future.length,stepMinutes:Math.round(step/60000),from:new Date(slots[0].t).toISOString(),to:new Date(slots.at(-1).t+step).toISOString()};
  if(![QUARTER,2*QUARTER,HOUR].includes(step))add('warn','odd_step',`Ongebruikelijke tijdstap van ${coverage.stepMinutes} minuten.`);
  const gaps=[];for(let i=1;i<slots.length;i++)if(slots[i].t-slots[i-1].t>step*1.5)gaps.push({from:new Date(slots[i-1].t+step).toISOString(),to:new Date(slots[i].t).toISOString()});
  if(gaps.length){coverage.gaps=gaps.slice(0,5);add('warn','gaps',`${gaps.length} gat(en) in de prijsreeks.`);}
  const current=slots.find(s=>s.t<=now&&now<s.t+step);
  if(!current)add('error','no_current_slot','Geen prijs voor het huidige tijdvak.');
  else{const state=Number(String(entity.state).replace(',','.'))*(unit.factor??1);
    if(Number.isFinite(state)&&Math.abs(state-current.p)>0.005)add('warn','state_mismatch',`De actuele sensorwaarde (${state.toFixed(3)}) wijkt af van het prijstijdvak nu (${current.p.toFixed(3)} €/kWh).`);}
  // Morgen: dagprijzen verschijnen pas in de middag.
  const lp=localParts(now),tomorrowKey=dateKey(zonedToUtc(lp.year,lp.month,lp.day+1,12,0));
  const haveTomorrow=slots.some(s=>dateKey(s.t)===tomorrowKey);
  coverage.tomorrow=haveTomorrow?'present':'absent';
  if(!haveTomorrow){if(lp.hour>=tomorrowAfterHour)add('warn','tomorrow_missing',`Prijzen voor morgen ontbreken terwijl het na ${tomorrowAfterHour}:00 is.`);else add('info','tomorrow_pending','Prijzen voor morgen zijn nog niet gepubliceerd (normaal vóór de middag).');}
  // Zomer-/wintertijd: een volledig gedekte lokale dag heeft 23, 24 of 25 uur.
  const perDay=new Map();for(const s of slots)perDay.set(dateKey(s.t),(perDay.get(dateKey(s.t))||0)+step/HOUR);
  const days=[...perDay].sort(([a],[b])=>a.localeCompare(b));
  for(const [day,hours] of days.slice(1,-1)||[])if(![23,24,25].includes(Math.round(hours)))add('warn','day_length',`Dag ${day} heeft ${hours} uur aan prijzen (verwacht 23, 24 of 25).`);
  return out();
}
module.exports={validatePriceEntity,UNITS};
