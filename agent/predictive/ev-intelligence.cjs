'use strict';
// A2 · EV Intelligence Engine. Zuivere rekenfuncties op gevalideerde voertuigdata (zie vehicle-validator.cjs). Geen opslag, geen HA, geen servicecalls.
// Onbewezen meetdefinities of niet-actuele data leveren `null` met reden, nooit een gok en nooit nul.
const {usable,STATUS}=require('./vehicle-validator.cjs');
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const no=reason=>({value:null,reason});
const MAX_SESSION_MS=72*3600e3;   // een laadsessie langer dan drie etmalen is geen sessie maar een samenvoeging van metingen

// Benodigde laadenergie. Rekent alleen met SoC en gerapporteerde capaciteit als de definities bewezen zijn (config.definitionsProven)
// en alles actueel is. De bekende voorbeeldwaarden (58,95 kWh, 50,8 kWh, 92%) sluiten niet rechtstreeks aan: daarom nooit stilzwijgend gebruiken.
function neededEnergy({validation,targetPct,efficiency=0.9,definitionsProven=false}){
  if(!definitionsProven)return no('meetdefinities (SoC t.o.v. nuttige of bruto capaciteit) zijn niet bewezen');
  if(!validation||!validation.usableForAdvice)return no('voertuigdata niet actueel of betrouwbaar genoeg');
  if(!usable(validation,'socPct')||!usable(validation,'capacityKwh'))return no('SoC of capaciteit ontbreekt of is niet actueel');
  const target=num(targetPct)??validation.fields.targetPct?.value;
  if(!Number.isFinite(target)||target<=0||target>100)return no('laaddoel onbekend');
  if(!(efficiency>0.5&&efficiency<=1))return no('rendement buiten het aannemelijke bereik');
  const soc=validation.fields.socPct.value,cap=validation.fields.capacityKwh.value;
  const toBattery=Math.max(0,(target-soc)/100*cap);
  return {value:toBattery/efficiency,batteryKwh:toBattery,gridKwh:toBattery/efficiency,basis:'(laaddoel-SoC) x gerapporteerde capaciteit / rendement',kind:'estimate'};
}

// Laadrendement van EEN laadsessie. Vergelijkbaar alleen bij dezelfde sessie-id en bij begin- en eindmeting binnen een tolerantie;
// Alfen-input en Cupra-energie moeten bovendien over dezelfde periode lopen.
function sessionEfficiency({session,toleranceMs=10*60000,minKwh=2}){
  const s=session||{};
  if(!s.id||!s.alfen||!s.car)return no('geen sessie-id of een van de bronnen ontbreekt');
  if(s.alfen.sessionId!==s.id||s.car.sessionId!==s.id)return no('bronnen horen niet aantoonbaar bij dezelfde laadsessie');
  const a=[s.alfen.startAt,s.alfen.endAt,s.car.startAt,s.car.endAt].map(Date.parse);
  if(a.some(x=>!Number.isFinite(x)))return no('meetmomenten ontbreken of zijn onleesbaar');
  // Elk interval moet vooruit lopen en realistisch kort zijn; omgekeerde of lege intervallen zijn nooit vergelijkbaar.
  for(const [name,from,to] of [['Alfen',a[0],a[1]],['Cupra',a[2],a[3]]]){
    if(!(to>from))return no(`${name}-interval is omgekeerd of heeft geen duur`);
    if(to-from>MAX_SESSION_MS)return no(`${name}-interval is onrealistisch lang`);
  }
  if(Math.abs(a[0]-a[2])>toleranceMs||Math.abs(a[1]-a[3])>toleranceMs)return no('meetmomenten van Alfen en Cupra liggen te ver uiteen');
  const input=num(s.alfen.kwh),car=num(s.car.kwh);
  if(input===null||car===null||input<minKwh||car<=0)return no('te weinig of ongeldige energie voor een rendementsberekening');
  if(car>input*1.02)return {value:null,reason:'Cupra-energie hoger dan Alfen-input: meetdefinitie of sessie klopt niet (niet verifieerbaar)',status:STATUS.CONFLICTING};
  return {value:car/input,lossKwh:input-car,lossPct:(1-car/input)*100,inputKwh:input,carKwh:car,kind:'measurement'};
}

// Verbruik en kosten per 100 km tussen twee momentopnamen. Alleen bij voldoende afstand en een verbruiksmeting over dezelfde periode.
function consumptionPer100km({from,to,avgPriceEurKwh=null,minKm=20}){
  if(!from||!to)return no('momentopname ontbreekt');
  // Elke teller moet in BEIDE momentopnamen een echt getal zijn: een ontbrekende teller telt nooit als nul (null-null en 10100-null waren numeriek geldig).
  const c=[from.odometerKm,to.odometerKm,from.consumedKwh,to.consumedKwh].map(num);
  if(c.some(x=>x===null))return no('kilometerstand of verbruikteller ontbreekt in een van de momentopnamen');
  const [o1,o2,e1,e2]=c,t1=Date.parse(from.at),t2=Date.parse(to.at);
  if(!Number.isFinite(t1)||!Number.isFinite(t2)||!(t2>t1))return no('momentopnamen ontbreken of zijn niet chronologisch');
  const km=o2-o1,kwh=e2-e1;
  if(km<minKm)return no(`minder dan ${minKm} km: te weinig voor een betrouwbaar verbruik`);
  if(kwh<0)return no('verbruikteller liep terug');
  const per100=kwh/km*100;
  return {value:per100,km,kwh,costPer100Eur:Number.isFinite(avgPriceEurKwh)?per100*avgPriceEurKwh:null,kind:'measurement'};
}

// Historische capaciteitsontwikkeling van de GERAPPORTEERDE capaciteit. Geen uitspraak over batterijgezondheid of degradatie.
function capacityTrend(points,{minPoints=8,minSpanDays=60}={}){
  const p=(points||[]).map(x=>({t:Date.parse(x.at),v:num(x.capacityKwh)})).filter(x=>Number.isFinite(x.t)&&x.v!==null&&x.v>0).sort((a,b)=>a.t-b.t);
  if(p.length<minPoints)return {status:'insufficient_data',points:p.length,reason:`minder dan ${minPoints} metingen`};
  const span=(p.at(-1).t-p[0].t)/86400000;
  if(span<minSpanDays)return {status:'insufficient_data',points:p.length,reason:`periode korter dan ${minSpanDays} dagen`};
  const vals=p.map(x=>x.v).sort((a,b)=>a-b),median=vals[Math.floor(vals.length/2)];
  return {status:'reported_only',points:p.length,spanDays:Math.round(span),minKwh:vals[0],maxKwh:vals.at(-1),medianKwh:median,note:'Gerapporteerde waarde; geen bewijs voor batterijgezondheid of degradatie zolang de meetdefinitie onbewezen is.'};
}
module.exports={neededEnergy,sessionEfficiency,consumptionPer100km,capacityTrend};
