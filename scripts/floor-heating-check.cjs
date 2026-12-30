'use strict';
// Controle van de vloerverwarmingsberekening met echte gegevens, zonder template-helpers. Alleen lezen: GET op de geschiedenis en de bestaande StatsSocket. Schrijft niets weg en toont alleen dagtotalen.
// Gebruik: HA_URL=http://homeassistant.local:8123 HA_TOKEN=… node scripts/floor-heating-check.cjs [dagen]
const F=require('../agent/predictive/floor-heating.cjs');
const {readFloorSeries}=require('../agent/beta/floor-statistics.cjs');
const {StatsSocket}=require('../agent/beta/ha-ws-readonly.cjs');
const S=F.STEP,ENTITIES={net:'sensor.p1_meter_vermogen',solar:'sensor.goodwe_pv_power',charger:'sensor.alfen_actief_vermogen_totaal',practice:'sensor.praktijkruimte_kwh_meter_vermogen'};
const BATH='climate.badkamer_vloerverwarming',PRACTICE='climate.praktijk_vloerverwarming',PRICE='sensor.zonneplan_current_hourly_electricity_tariff';
// Tijdgewogen gemiddelde per 5 minuten uit toestanden; een deel zonder waarde maakt het hele vak onbekend.
function fromHistory(rows,pick,from,to){
  const p=(rows||[]).map(r=>[Date.parse(r.last_updated||r.last_changed),pick(r)]).filter(([t])=>Number.isFinite(t)).sort((a,b)=>a[0]-b[0]),out=new Map();let i=0;
  for(let t=from;t+S<=to;t+=S){
    while(i+1<p.length&&p[i+1][0]<=t)i++;
    if(!p.length||p[i][0]>t)continue;
    let total=0,ok=true;
    for(let j=i;j<p.length&&p[j][0]<t+S;j++){const a=Math.max(t,p[j][0]),b=Math.min(t+S,p[j+1]?.[0]??Infinity),v=p[j][1];if(typeof v!=='number'||!Number.isFinite(v)){if(b>a)ok=false;}else total+=v*(b-a);}
    if(ok)out.set(t,total/S);
  }
  return out;
}
async function main(){
  const base=(process.env.HA_URL||'').replace(/\/+$/,''),token=process.env.HA_TOKEN,days=Math.min(10,Math.max(1,Number(process.argv[2])||9));if(!base||!token)throw Error('Stel HA_URL en HA_TOKEN in.');
  const now=Date.now(),from=F.dayStart(now,days)-6*3600e3,iso=t=>new Date(t).toISOString(),socket=await new StatsSocket({url:base.replace(/^http/,'ws')+'/api/websocket',token}).connect();
  let read;try{read=await readFloorSeries({socket,entities:ENTITIES,from,now,temperatureIds:{}});}finally{socket.close();}
  const history=async id=>{const r=await fetch(`${base}/api/history/period/${encodeURIComponent(iso(from))}?filter_entity_id=${id}&end_time=${encodeURIComponent(iso(now))}&significant_changes_only=0`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(60000)});if(!r.ok)throw Error(`geschiedenis ${id}: HTTP ${r.status}`);return (await r.json())[0]||[];};
  const [bath,practice,price]=await Promise.all([BATH,PRACTICE,PRICE].map(history)),attr=k=>r=>r.attributes?.[k],series={...read.series,
    bathroomTemp:fromHistory(bath,attr('current_temperature'),from,now),bathroomSet:fromHistory(bath,attr('temperature'),from,now),practiceTemp:fromHistory(practice,attr('current_temperature'),from,now),practiceSet:fromHistory(practice,attr('temperature'),from,now)};
  const cost=fromHistory(price,r=>{const v=r.state===''?NaN:Number(r.state);return Math.abs(v)>10?v/1e7:v;},from,now),stored=F.measureDays({series,now,days,priceAt:t=>cost.get(t)??null}),learned=F.learnedFrom(stored,now,F.CFG).practice;
  const v=F.floorView({stored,now,asOf:iso(now),problems:read.problems,warm:F.heatingWhileWarm({series,now,learned})}),n=(x,d=1)=>typeof x==='number'?x.toFixed(d).replace('.',','):'onbekend';
  console.log(`Badkamervloer (schatting): ${v.status==='ok'?'geleerd':'leert nog'}, ${v.cyclesSeen} schone keren`);
  if(v.cycle)console.log(`Per keer: ${n(v.cycle.kwh,3)} kWh (p10-p90 ${n(v.cycle.low,3)}-${n(v.cycle.high,3)}), ${n(v.cycle.w,0)} W, ${n(v.cycle.minutes,0)} min`);
  if(v.average)console.log(`Gemiddeld: ${n(v.average.kwh)} kWh per dag (${n(v.average.low)}-${n(v.average.high)}), € ${n(v.average.costEur,2)}, ${v.average.days} volledige dagen`);
  for(const d of v.days)console.log(`${d.date}  ${n(d.kwh)} kWh (${n(d.low)}-${n(d.high)})  € ${n(d.costEur,2)}  ${d.cycles??'onbekend'} keer, ${d.disturbed} verstoord, ${d.unknown} niet te beoordelen, ${Math.round(d.coverage*100)}% gemeten | praktijk totaal ${n(d.practice.kwh)} kWh, waarvan verwarming ${n(d.practice.heatingKwh)}`);
  console.log(v.practice.separated?`Praktijk: blokken van ${n(v.practice.w,0)} W; ${v.practice.warm?n(v.practice.warm.minutes/60)+' uur':'onbekend'} verwarmd terwijl het minstens ${F.CFG.hotAboveC} °C warmer was dan ingesteld (24 uur)`:`Praktijk: ${v.practice.reason}`);
  for(const p of v.problems)console.log('Let op: '+p);
}
module.exports={fromHistory};
if(require.main===module)main().catch(e=>{console.error(String(e.message||e));process.exitCode=1;});
