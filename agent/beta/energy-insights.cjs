'use strict';
// Alleen-lezen samenvatting van bestaande vergelijkingen en tariefvakken.
// Prijsrichting is een indicatie voor twee even lange vensters, geen laadopdracht.
const HOUR=3600000,MIN_HOURS=18,MIN_DELTA=0.02,MAX_AGE=2*HOUR;
const finite=Number.isFinite;
function priceDirection(prices,now){
  const start=Math.ceil(now/HOUR)*HOUR, middle=start+24*HOUR, end=middle+24*HOUR;
  const slots=new Map(),conflicts=new Set();
  for(const [kind,rows] of [['forecast',prices?.forecastHours],['known',prices?.knownHours]]){
    for(const r of rows||[]){
      if(!r||typeof r!=='object')continue;
      const t=Date.parse(r.start),p=r.priceEurKwh,lo=kind==='known'?p:r.low,hi=kind==='known'?p:r.high;
      if(![t,p,lo,hi].every(finite)||t%HOUR!==0||t<start||t>=end||lo>p||hi<p)continue;
      const prev=slots.get(t);
      if(prev&&prev.kind===kind&&Math.abs(prev.p-p)>0.0005){conflicts.add(t);continue;}
      if(!prev||kind==='known')slots.set(t,{kind,p,lo,hi});
    }
  }
  function window(a,b){
    const rows=[...slots].filter(([t])=>t>=a&&t<b&&!conflicts.has(t)).map(([,v])=>v);
    if(rows.length<MIN_HOURS)return null;
    const avg=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
    return {start:new Date(a).toISOString(),end:new Date(b).toISOString(),hours:rows.length,knownHours:rows.filter(r=>r.kind==='known').length,average:avg('p'),low:avg('lo'),high:avg('hi')};
  }
  const first=window(start,middle),second=window(middle,end);
  if(!first||!second||Math.abs(first.hours-second.hours)>2)return {status:'insufficient',reason:'Onvoldoende gelijkmatig gedekte prijsuren voor twee opeenvolgende etmalen.'};
  const delta=second.average-first.average;
  const direction=second.high+MIN_DELTA<=first.low?'lower':second.low-MIN_DELTA>=first.high?'higher':'uncertain';
  return {status:'ok',direction,deltaEurKwh:delta,first,second,automaticAction:false,
    basis:'Twee opeenvolgende vensters van 24 uur. Verwachte tarieven hebben een indicatieve bandbreedte.'};
}
function buildInsights({prices,yearComparison,now}){
  const price=priceDirection(prices,now),usage=[];
  const stamp=Date.parse(yearComparison?.at||'');
  const fresh=!yearComparison?.failed&&finite(stamp)&&stamp<=now&&now-stamp<=MAX_AGE;
  if(fresh&&yearComparison?.comparison?.channels){
    for(const [channel,ch] of Object.entries(yearComparison.comparison.channels)){
      if(!ch.available||channel==='gridImportKwh'||channel==='gridExportKwh'||channel==='practiceImportKwh')continue;
      const p=ch.periods?.find(x=>x.period==='month'&&x.status==='ok');
      if(!p||!finite(p.diffPct)||!finite(p.diffValue)||p.pairHours<24||p.coverage<0.8)continue;
      usage.push({channel,unit:ch.unit,current:p.currentValue,previous:p.previousValue,diffPct:p.diffPct,
        comparedHours:p.comparedHours,elapsedHours:p.elapsedHours,partial:p.partial,weather:p.weather||null});
    }
  }
  const priceAdvice=price.status!=='ok'?price.reason:price.direction==='lower'
    ?'Het tweede etmaal lijkt goedkoper. Overweeg laden uit te stellen als de vertrektijd en laadbehoefte dat toelaten.'
    :price.direction==='higher'?'Het tweede etmaal lijkt duurder. Kijk of een eerder bevestigd goedkoop laadvenster past.'
    :'De prijsrichting is onzeker. Gebruik bevestigde tarieven voor de laadplanning.';
  return {schema:'energy-insights/1',generatedAt:new Date(now).toISOString(),readOnly:true,price:{...price,advice:priceAdvice},
    gasTemperature:fresh?yearComparison?.gasTemperature||null:null,electricityTemperature:fresh?yearComparison?.electricityTemperature||null:null,usage,usageStatus:!fresh?'Vergelijking ontbreekt of is verouderd.':usage.length?'Vergelijking van dezelfde bekende uren.':'Onvoldoende vergelijkbare uren.',
    notes:['Stroomadvies gebruikt verbruik achter de P1-meter, inclusief praktijkruimte en badkamer, zonder de auto. Losse netmetingen bevatten wel autoverbruik.','Water wordt alleen getoond als een geschikte historische bron beschikbaar is.','Een prijsverwachting is onzeker en verandert geen laadopdracht.'],automaticAction:false};
}
module.exports={priceDirection,buildInsights};
