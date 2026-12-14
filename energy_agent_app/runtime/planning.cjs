'use strict';
const {finite}=require('./lib.cjs');

function estimateCosts({electricityMonth,gasMonth,fixedMonthly=0,target=200,asOf=Date.now(),timeZone='Europe/Amsterdam'}){
  if([electricityMonth,gasMonth,fixedMonthly,target].some(x=>finite(x)===null)||target<=0||fixedMonthly<0)return {quality:'insufficient_data',monthlyForecast:null};
  const date=new Date(asOf);
  if(!Number.isFinite(date.getTime()))return {quality:'insufficient_data',monthlyForecast:null};
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
  const daysInMonth=new Date(Date.UTC(parts.year,parts.month,0)).getUTCDate();
  // Never extrapolate a single early partial day as if it were a stable trend.
  if(parts.day<4)return {quality:'insufficient_history',monthlyForecast:null,daysObserved:parts.day};
  const variable=Number(electricityMonth)+Number(gasMonth);
  // Verstreken tijd, niet het aantal begonnen dagen.
  const elapsed=parts.day-1+(parts.hour*60+parts.minute)/1440;
  const monthlyForecast=variable*daysInMonth/elapsed+Number(fixedMonthly);
  // Een marge is nooit negatief; bij negatieve kosten blijft de ondergrens dus onder de prognose.
  const uncertainty=Math.max(Math.abs(monthlyForecast)*0.2,Math.abs(variable)/daysInMonth*3);
  return {quality:'indicative',basis:'measured_month_to_date_extrapolation',daysObserved:parts.day,monthlyForecast,rangeEur:[monthlyForecast-uncertainty,monthlyForecast+uncertainty],targetEur:target,onTrack:monthlyForecast+uncertainty<target?true:monthlyForecast-uncertainty>target?false:null};
}
function normalizeSlots(raw,departAt,now,opts){
  if(!Array.isArray(raw))throw Error('slots must be an array');
  const seen=new Set();
  const slots=raw.map((slot,i)=>{
    const at=Date.parse(slot.start),minutes=finite(slot.durationMinutes),price=finite(slot.priceEurKwh),availableKw=finite(slot.availableKw),solarKw=finite(slot.solarKw);
    if(!Number.isFinite(at)||minutes===null||minutes<=0||minutes>60||price===null||availableKw===null||availableKw<0||solarKw===null||solarKw<0)throw Error(`Invalid slot ${i}`);
    if(at<now||at+minutes*60000>departAt)throw Error(`Slot ${i} is outside charge window`);
    if(seen.has(at))throw Error('Duplicate slot');seen.add(at);
    const kw=Math.min(availableKw,opts.maxChargeKw);
    return {start:new Date(at).toISOString(),at,durationMinutes:minutes,priceEurKwh:price,solarKw:Math.min(solarKw,kw),availableKw:kw,capacityKwh:kw*minutes/60*opts.efficiency};
  }).sort((a,b)=>a.at-b.at);
  for(let i=1;i<slots.length;i++)if(slots[i].at<slots[i-1].at+slots[i-1].durationMinutes*60000)throw Error('Overlapping slots');
  return slots;
}
function simulate(order,neededKwh,opts){
  let remaining=neededKwh,cost=0,gridKwh=0,solarKwh=0;
  const schedule=[];
  for(const s of order){
    if(remaining<=1e-8)break;
    const delivered=Math.min(remaining,s.capacityKwh);
    if(delivered<=0)continue;
    const input=delivered/opts.efficiency;
    // Werkelijke laadduur: een deels gebruikt slot krijgt alleen de zon van die tijd.
    const chargeMinutes=s.durationMinutes*delivered/s.capacityKwh;
    const solar=Math.min(input,s.solarKw*chargeMinutes/60);
    const grid=input-solar;
    const slotCost=grid*s.priceEurKwh+solar*opts.exportOpportunityEurKwh;
    schedule.push({start:s.start,durationMinutes:s.durationMinutes,chargeMinutes,deliveredKwh:delivered,gridKwh:grid,solarKwh:solar,costEur:slotCost});
    remaining-=delivered;cost+=slotCost;gridKwh+=grid;solarKwh+=solar;
  }
  return {feasible:remaining<=1e-8,deliveredKwh:neededKwh-remaining,shortfallKwh:Math.max(0,remaining),costEur:cost,gridKwh,solarKwh,schedule:schedule.sort((a,b)=>a.start.localeCompare(b.start))};
}
function compareCharging(input){
  const neededKwh=finite(input.neededKwh),departAt=Date.parse(input.departAt),now=Date.parse(input.now),maxChargeKw=finite(input.maxChargeKw),efficiency=finite(input.efficiency),exportOpportunityEurKwh=finite(input.exportOpportunityEurKwh);
  if(neededKwh===null||neededKwh<=0||!Number.isFinite(departAt)||!Number.isFinite(now)||departAt<=now||maxChargeKw===null||maxChargeKw<=0||efficiency===null||efficiency<=0||efficiency>1||exportOpportunityEurKwh===null)throw Error('Invalid charging inputs');
  const opts={maxChargeKw,efficiency,exportOpportunityEurKwh};
  const slots=normalizeSlots(input.slots,departAt,now,opts);
  const effective=s=>{const fraction=s.availableKw?Math.min(1,s.solarKw/s.availableKw):0;return s.priceEurKwh*(1-fraction)+opts.exportOpportunityEurKwh*fraction;};
  const strategies={
    direct:simulate(slots,neededKwh,opts),
    cheapest:simulate([...slots].sort((a,b)=>a.priceEurKwh-b.priceEurKwh||a.at-b.at),neededKwh,opts),
    solar:simulate([...slots].sort((a,b)=>b.solarKw-a.solarKw||a.at-b.at),neededKwh,opts),
    combined:simulate([...slots].sort((a,b)=>effective(a)-effective(b)||a.at-b.at),neededKwh,opts)
  };
  if(Array.isArray(input.existingScheduleStarts)){
    const selected=new Set(input.existingScheduleStarts.map(x=>new Date(x).toISOString()));
    strategies.existing=simulate(slots.filter(x=>selected.has(x.start)),neededKwh,opts);
  }
  const candidates=Object.entries(strategies).filter(([,v])=>v.feasible).sort((a,b)=>a[1].costEur-b[1].costEur);
  const chosen=candidates.length?candidates[0][0]:null;
  return {kind:'simulation',chosen,strategies,expectedSavingEur:chosen&&strategies.direct.feasible?strategies.direct.costEur-strategies[chosen].costEur:null,confidence:'scenario_only',limitations:['Forecast prices, available power and solar input must be verified; load balancing remains authoritative.','No charger control is implemented.']};
}
module.exports={estimateCosts,compareCharging};
