'use strict';
// Leest de 5-minutenstatistieken voor de vloerverwarming (alleen lezen, via de bestaande StatsSocket-allowlist). Ontbreekt een sensor, dan staat dat in problems; er wordt niets ingevuld.
// De temperaturen komen uit vier template-helpers, want Home Assistant bewaart geen statistieken van climate-entiteiten. Zie docs/predictive-intelligence/VLOERVERWARMING.md.
const TEMPERATURE_IDS=Object.freeze({bathroomTemp:'sensor.badkamer_vloer_temperatuur',bathroomSet:'sensor.badkamer_vloer_insteltemperatuur',practiceTemp:'sensor.praktijk_vloer_temperatuur',practiceSet:'sensor.praktijk_vloer_insteltemperatuur'});
const POWER=['net','solar','charger','practice'],LABEL={net:'P1-vermogen',solar:'zonnepanelen',charger:'laadpaal',practice:'praktijkmeter',bathroomTemp:'temperatuur badkamer',bathroomSet:'instelling badkamer',practiceTemp:'temperatuur praktijk',practiceSet:'instelling praktijk'};
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
async function readFloorSeries({socket,entities={},from,now,temperatureIds=TEMPERATURE_IDS}){
  const known=new Map((await socket.request('recorder/list_statistic_ids',{})||[]).map(x=>[x.statistic_id,x.statistics_unit_of_measurement])),series={},problems=[],ids={};
  for(const k of [...POWER,...Object.keys(temperatureIds)]){
    const power=POWER.includes(k),id=power?entities[k]:temperatureIds[k],unit=known.get(id);
    if(!id)problems.push(`${LABEL[k]}: niet ingesteld`);
    else if(!known.has(id))problems.push(`${LABEL[k]}: geen statistiek ${id}`);
    else if(!(power?['W','kW']:['°C']).includes(unit))problems.push(`${LABEL[k]}: eenheid ${unit||'onbekend'} van ${id} is niet bruikbaar`);
    else ids[k]=id;
  }
  if(Object.keys(ids).length){
    // Vaste eenheden vragen: anders volgt Home Assistant de weergave-eenheid van de sensor.
    const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(from).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:Object.values(ids),period:'5minute',types:['mean'],units:{power:'W',temperature:'°C'}});
    for(const [k,id] of Object.entries(ids)){
      const rows=(res?.[id]||[]).map(r=>[ms(r.start),r.mean]).filter(([t,v])=>t!==null&&typeof v==='number'&&Number.isFinite(v));
      if(rows.length)series[k]=new Map(rows);else problems.push(`${LABEL[k]}: geen recente 5-minutengegevens van ${id}`);
    }
  }
  return {series,problems};
}
module.exports={readFloorSeries,TEMPERATURE_IDS};
