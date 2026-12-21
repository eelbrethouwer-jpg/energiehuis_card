'use strict';
// Leest de uurstatistieken voor de vergelijking met vorig jaar (alleen lezen via de StatsSocket-allowlist) en bouwt per kanaal één uurkaart uit:
// de geïmporteerde historie energiehuis:* (tot en met 1 dec 2026) en de live sensoren (vanaf 16 dec 2026). Elke bron wordt apart verschild; ze worden pas daarna samengevoegd.
const {hourlyChanges,merge,compareYears,yearAdvice}=require('./year-comparison.cjs');
const HOUR=3600e3,DAY=24*HOUR;
const DEFAULT_SOURCES=Object.freeze({
  gridImportKwh:{history:['energiehuis:p1_import_t1','energiehuis:p1_import_t2'],live:['sensor.p1_meter_energie_import']},
  gridExportKwh:{history:['energiehuis:p1_export_t1','energiehuis:p1_export_t2'],live:['sensor.p1_meter_energie_export']},
  practiceImportKwh:{history:['energiehuis:practice_import'],live:['sensor.praktijkruimte_kwh_meter_energie_import']},
  gasM3:{history:['energiehuis:gas'],live:['sensor.gas_meter_gas']}});
const DEFAULT_TEMPERATURE='sensor.home_cloud_outdoor_temperature';
const EXPECTED_UNIT=Object.freeze({gridImportKwh:'kWh',gridExportKwh:'kWh',practiceImportKwh:'kWh',gasM3:'m³',waterM3:'m³',solarKwh:'kWh',evKwh:'kWh'});
const normUnit=u=>typeof u==='string'?(u.trim()==='m3'?'m³':u.trim()):null;       // alleen m3 en m³ zijn gelijk; geen omrekening van Wh, MWh, ft³ enzovoort
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
async function rows(socket,id,now,lookbackDays,type){
  const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(now-lookbackDays*DAY).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[id],period:'hour',types:[type]});
  return (res?.[id]||[]).map(r=>({t:ms(r.start),v:r[type]})).filter(r=>r.t!==null&&typeof r.v==='number'&&Number.isFinite(r.v)).sort((a,b)=>a.t-b.t);
}
async function readYearComparison({socket,now,sources=DEFAULT_SOURCES,temperatureId=DEFAULT_TEMPERATURE,lookbackDays=400,waterSources=null,electricitySources=null}){
  const out={at:new Date(now).toISOString(),comparison:null,advice:[],inventory:[],errors:[]};
  let known=new Set(),units=new Map(),listOk=false;
  try{const list=await socket.request('recorder/list_statistic_ids',{});known=new Set((list||[]).map(x=>x.statistic_id));units=new Map((list||[]).map(x=>[x.statistic_id,normUnit(x.statistics_unit_of_measurement)]));listOk=true;}
  catch(e){out.errors.push('statistiekenlijst: '+e.message);}
  const channels={};
  // Water heeft geen standaard-ID. Alleen expliciet opgegeven statistieken worden gelezen.
  const selected={...sources};
  if(waterSources&&typeof waterSources==='object'){
    const clean=kind=>Array.isArray(waterSources[kind])?waterSources[kind].filter(id=>typeof id==='string'&&/^[a-z_]+[.:][a-z0-9_]+$/.test(id)):[];
    const water={history:clean('history'),live:clean('live')};
    if(water.history.length||water.live.length)selected.waterM3=water;
  }
  // De eigenaar bevestigt dat PV en laadpaal achter dezelfde P1 zitten en AC-kWh meten.
  if(electricitySources?.behindP1===true){
    for(const [key,name] of [['solar','solarKwh'],['ev','evKwh']]){
      const spec=electricitySources[key]||{};
      const clean=kind=>Array.isArray(spec[kind])?spec[kind].filter(id=>typeof id==='string'&&/^[a-z_]+[.:][a-z0-9_]+$/.test(id)):[];
      selected[name]={history:clean('history'),live:clean('live')};
    }
  }
  for(const [name,spec] of Object.entries(selected)){
    const inv={channel:name,history:false,live:false,reason:null};out.inventory.push(inv);
    const parts=[],want=EXPECTED_UNIT[name]||null;
    for(const kind of ['history','live']){
      const ids=spec[kind]||[],missing=ids.filter(id=>!known.has(id));
      if(!ids.length)continue;
      if(!listOk){inv[kind]=false;inv.reason=(inv.reason?inv.reason+'; ':'')+kind+': eenheden niet te controleren (statistiekenlijst niet beschikbaar)';continue;}
      if(missing.length){inv[kind]=false;inv.reason=(inv.reason?inv.reason+'; ':'')+kind+': geen statistiek '+missing.join(', ');continue;}
      // Eenheden vóór de berekening valideren: onbekend of afwijkend (ook Wh of MWh) wordt geblokkeerd, nooit stilzwijgend omgerekend.
      const bad=ids.filter(id=>want===null||units.get(id)!==want);
      if(bad.length){inv[kind]=false;inv.reason=(inv.reason?inv.reason+'; ':'')+kind+': eenheid onbekend of afwijkend van '+want+': '+bad.map(id=>id+' ('+(units.get(id)||'onbekend')+')').join(', ');continue;}
      try{const lists=[];for(const id of ids)lists.push((await rows(socket,id,now,lookbackDays,'sum')).map(r=>({t:r.t,sum:r.v})));
        if(lists.every(l=>l.length)){parts.push(hourlyChanges(lists));inv[kind]=true;}}
      catch(e){out.errors.push(`${name}/${kind}: ${e.message}`);}
    }
    if(parts.length)channels[name]=merge(...parts);        // live is de laatste kaart en wint bij overlap
  }
  let withoutEv=null;
  if(electricitySources?.behindP1===true){
    withoutEv=require('./electricity-temperature.cjs').withoutEv({gridImport:channels.gridImportKwh,gridExport:channels.gridExportKwh,solar:channels.solarKwh,ev:channels.evKwh});
    if(withoutEv?.size)channels.householdNoEvKwh=withoutEv;
  }
  let temperature=null;
  try{
    if(!listOk||!known.has(temperatureId))out.errors.push('buitentemperatuur: geen statistiek '+temperatureId);
    else if(units.get(temperatureId)!=='°C')out.errors.push(`buitentemperatuur: eenheid onbekend of afwijkend van °C (${units.get(temperatureId)||'onbekend'}); niet gebruikt`);
    else{const r=await rows(socket,temperatureId,now,lookbackDays,'mean');if(r.length)temperature=new Map(r.map(x=>[x.t,x.v]));}
  }catch(e){out.errors.push('buitentemperatuur: '+e.message);}
  out.comparison=compareYears({now,channels,temperature});out.advice=yearAdvice(out.comparison);
  out.gasTemperature=require('./gas-temperature.cjs').gasTemperatureInsight({gas:channels.gasM3,temperature,now});
  out.electricityTemperature=electricitySources?.behindP1===true
    ?require('./electricity-temperature.cjs').electricityTemperatureInsight({consumption:withoutEv,temperature,now})
    :{status:'insufficient',reason:'Net-, PV- en laadstatistieken zijn nog niet bevestigd gekoppeld.',automaticAction:false};
  return out;
}
module.exports={EXPECTED_UNIT,readYearComparison,DEFAULT_SOURCES,DEFAULT_TEMPERATURE};
