'use strict';
// Waargenomen laadvermogen uit de eigen uurhistorie (kanaal `charger`, in W). Deterministisch; geen model.
// Alleen volledige laaduren (alle vier kwartieren ≥ 1 kW) tellen mee: een deels gebruikt uur zou het vermogen onderschatten.
// De load balancing in Home Assistant en de laadpaal blijven leidend; dit is alleen een realistischer uitgangspunt voor het ADVIES.
const {HOUR}=require('./history.cjs');
const DAY=86400000,ACTIVE_W=1000,MIN_HOURS=12;
function quantile(sorted,q){const i=(sorted.length-1)*q,lo=Math.floor(i);return sorted[lo]+(sorted[Math.ceil(i)]-sorted[lo])*(i-lo);}
function observedChargePower(history,now,{days=30,maxKw=null}={}){
  const from=now-days*DAY,to=Math.floor(now/HOUR)*HOUR,hours=[];
  for(const [key,hour] of Object.entries(history.data.hours)){
    const t=Date.parse(key);if(!(t>=from&&t<to))continue;
    const cells=hour.charger,origin=hour.origin?.charger;
    // Alleen echt gemeten kwartieren (geen vastgehouden recorderwaarden), alle vier aanwezig en elk ≥ 1 kW.
    if(!Array.isArray(cells)||cells.length!==4||!cells.every((v,q)=>Number.isFinite(v)&&v>=ACTIVE_W&&origin?.[q]!=='recorder_held'))continue;
    hours.push(cells.reduce((a,b)=>a+b,0)/4/1000);
  }
  if(hours.length<MIN_HOURS)return {quality:'insufficient_history',hours:hours.length,neededHours:MIN_HOURS,effectiveKw:null,medianKw:null,p25Kw:null,p90Kw:null};
  const s=[...hours].sort((a,b)=>a-b),median=quantile(s,0.5),p25=quantile(s,0.25),p90=quantile(s,0.9);
  // Boven de ingestelde bovengrens is de waarneming niet te verklaren (meting of instelling wijkt af): dan telt de bovengrens.
  const capped=Number.isFinite(maxKw)&&median>maxKw;
  return {quality:hours.length>=24?'indicative':'limited',hours:hours.length,effectiveKw:capped?maxKw:median,medianKw:median,p25Kw:p25,p90Kw:p90,exceedsMax:Boolean(capped),
    basis:`Mediaan van ${hours.length} volledige laaduren in de afgelopen ${days} dagen (laagste kwart ${p25.toFixed(1).replace('.',',')} kW, hoogste tiende ${p90.toFixed(1).replace('.',',')} kW).`};
}
module.exports={observedChargePower,MIN_HOURS,ACTIVE_W};
