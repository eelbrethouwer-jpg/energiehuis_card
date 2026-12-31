'use strict';
// Controle van de cv-berekening met echte gegevens. Alleen lezen: GET op de geschiedenis en de bestaande StatsSocket. Schrijft niets weg en toont alleen dagtotalen.
// Gebruik: HA_URL=http://homeassistant.local:8123 HA_TOKEN=… node scripts/boiler-check.cjs [dagen]
const B=require('../agent/predictive/boiler.cjs'),{dayStart}=require('../agent/predictive/floor-heating.cjs');
const {readBoiler}=require('../agent/beta/boiler-source.cjs'),{StatsSocket,wsUrl}=require('../agent/beta/ha-ws-readonly.cjs'),{HomeAssistantReader}=require('../agent/lib.cjs');
async function main(){
  const url=process.env.HA_URL,token=process.env.HA_TOKEN,days=Math.min(10,Math.max(1,Number(process.argv[2])||9)),now=Date.now();if(!url||!token)throw Error('Stel HA_URL en HA_TOKEN in.');
  const socket=await new StatsSocket({url:wsUrl(url),token}).connect();let read;
  try{read=await readBoiler({socket,reader:new HomeAssistantReader(url,token),from:dayStart(now,days)-6*3600e3,now});}finally{socket.close();}
  const v=B.boilerView({stored:B.measureDays({rows:read.rows,meter:read.meter,now,days}),now,asOf:new Date(now).toISOString(),problems:read.problems}),n=(x,d=2)=>typeof x==='number'?x.toFixed(d).replace('.',','):'onbekend';
  console.log(v.status==='ok'?`Cv-ketel (schatting): gewoon tempo ${n(v.rateM3PerHour)} m³ per uur, geleerd uit ${v.turnsSeen} beurten`:`Cv-ketel: leert nog, ${v.turnsSeen} van ${v.turnsNeeded} beurten`);
  for(const d of v.days)console.log(`${d.date}  totaal ${n(d.totalM3)} m³ = verwarming ${n(d.heatingM3)} + warm water ${n(d.waterM3)} + onduidelijk ${n(d.unclearM3)} | ${d.starts??'onbekend'} keer aan, ${n(d.minutes,0)} min, eerste start ${d.firstStart?new Date(d.firstStart).toLocaleTimeString('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'}):'-'}, ${d.shortTurns??'onbekend'} kort, ${d.withoutGas??'onbekend'} zonder gas | ${d.showers?`${d.showers.count} waarschijnlijke douche(s)${d.showers.list.map(x=>` [${new Date(x.t).toLocaleTimeString('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'})}, ${x.minMinutes}-${x.maxMinutes} min, ${n(x.m3)} m³]`).join('')}, ${d.showers.possible??'onbekend'} mogelijk tijdens verwarmen, ${d.showers.short} keer kort warm water`:'douches onbekend'} | ${Math.round(d.coverage*100)}% gemeten`);
  console.log(`Pendelen: op ${v.cycling.days} van ${v.cycling.measuredDays} volledige dagen (grens: ${v.cycling.limit})`);
  for(const p of v.problems)console.log('Let op: '+p);
}
main().catch(e=>{console.error(String(e.message||e));process.exitCode=1;});
