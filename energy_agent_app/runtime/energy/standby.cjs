'use strict';
// Sluipverbruik: het laagste huisverbruik in de nachturen (00:00–05:59 lokale tijd), per nacht de laagste waarde, daarna de mediaan over de nachten.
// Deterministisch, geen model. Ontbrekende uren tellen nooit als nul. Zonder voldoende nachten: geen cijfer.
const {localParts,dateKey}=require('./time.cjs');
const {HOUR}=require('./history.cjs');
const DAY=86400000,NIGHT_HOURS=[0,1,2,3,4,5];
function median(v){if(!v.length)return null;const s=[...v].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
// priceEurKwh: alleen een gemeten gemiddelde of ingestelde prijs; anders blijft het eurobedrag onbekend (nooit geraden).
function standbyReport(history,now,{days=14,minNights=7,priceEurKwh=null}={}){
  const byNight=new Map();
  const end=Math.floor(now/HOUR)*HOUR;
  for(const row of history.hourly('house',now-days*DAY,end)){
    const hour=localParts(row.t).hour;
    if(!NIGHT_HOURS.includes(hour)||!Number.isFinite(row.value)||row.value<0)continue;
    const key=dateKey(row.t);
    if(key===dateKey(now)&&hour>=localParts(now).hour)continue;   // lopend uur telt niet
    const cell=byNight.get(key)||{min:Infinity,hours:0};
    cell.hours++;cell.min=Math.min(cell.min,row.value);byNight.set(key,cell);
  }
  // Een nacht telt alleen mee met minstens 3 gemeten nachturen (anders is het minimum niet representatief).
  const nights=[...byNight.values()].filter(n=>n.hours>=3);
  if(nights.length<minNights)return {quality:'insufficient_history',nights:nights.length,neededNights:minNights,baselineW:null};
  const baselineW=median(nights.map(n=>n.min));
  const annualKwh=baselineW*8.76;
  const price=Number.isFinite(priceEurKwh)&&priceEurKwh>0?priceEurKwh:null;
  return {quality:nights.length>=10?'indicative':'limited',nights:nights.length,baselineW,annualKwh,annualCostEur:price===null?null:annualKwh*price,priceEurKwh:price,
    basis:'Mediaan van het laagste nachtvermogen (00:00–06:00) over de afgelopen '+days+' dagen. Dit is een bovengrens van het echte sluipverbruik: een apparaat dat ’s nachts toevallig draait verhoogt het.'};
}
module.exports={standbyReport,NIGHT_HOURS};
