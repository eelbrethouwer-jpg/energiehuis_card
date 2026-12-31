'use strict';
// Leest warmtevraag en gas voor de cv-ketel (alleen lezen). Een binary_sensor heeft geen langetermijnstatistieken; de aan/uit-geschiedenis komt daarom via de bestaande GET-lezer (HomeAssistantReader.history,
// één dag per aanvraag) en gaat zo ver terug als Home Assistant bewaart. Gas komt per 5 minuten via de bestaande StatsSocket-allowlist. Er zijn geen nieuwe websocket-opdrachten.
const BOILER_IDS=Object.freeze({demand:'binary_sensor.ketel_verwarmt_woonkamer',gas:'sensor.gas_meter_gas'});
const DAY=86400e3,ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
async function readBoiler({socket,reader,from,now,ids=BOILER_IDS}){
  const problems=[],rows=[],meter=new Map();
  for(let a=from;a<now;a+=DAY){
    const list=(await reader.history([ids.demand],a,Math.min(now,a+DAY))).find(l=>l[0]?.entity_id===ids.demand)||[];
    // De eerste rij is de stand bij het begin van de aanvraag; die kan een oudere tijd dragen.
    for(const r of list)rows.push({state:r.state,last_changed:r.last_changed||r.last_updated});
  }
  if(!rows.length)problems.push(`warmtevraag: geen geschiedenis van ${ids.demand}`);
  const info=(await socket.request('recorder/list_statistic_ids',{})||[]).find(x=>x.statistic_id===ids.gas),unit=info?.statistics_unit_of_measurement;
  if(!info)problems.push(`gas: geen statistiek ${ids.gas}`);
  else if(!['m³','m3'].includes(unit))problems.push(`gas: eenheid ${unit||'onbekend'} van ${ids.gas} is niet bruikbaar`);
  else{
    const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(from).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[ids.gas],period:'5minute',types:['sum'],units:{volume:'m³'}});
    for(const r of res?.[ids.gas]||[]){const t=ms(r.start);if(t!==null&&typeof r.sum==='number'&&Number.isFinite(r.sum))meter.set(t,r.sum);}
    if(!meter.size)problems.push(`gas: geen recente 5-minutengegevens van ${ids.gas}`);
  }
  return {rows,meter,problems};
}
module.exports={readBoiler,BOILER_IDS};
