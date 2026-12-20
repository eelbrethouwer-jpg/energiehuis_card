'use strict';
// A1 · Vehicle Data Validator. Zuivere functie: geen HA-client, geen opslag, geen servicecalls.
// Elke waarde krijgt een eigen status; ontbrekend wordt NOOIT nul. Een actuele portaalverbinding bewijst niet dat de voertuigdata actueel is:
// vier tijdlagen worden afzonderlijk beoordeeld (veldmeting, voertuigrapportage, portaalbestand, ontvangst door Home Assistant).
const STATUS=Object.freeze({CURRENT:'current',STALE:'stale',UNKNOWN:'unknown',UNAVAILABLE:'unavailable',CONFLICTING:'conflicting',UNVERIFIABLE:'unverifiable'});
const DEFAULTS=Object.freeze({
  maxFieldAgeMs:6*3600e3,        // veldmeting (bv. SoC)
  maxVehicleReportAgeMs:6*3600e3, // laatste voertuigcontact
  maxPortalFileAgeMs:6*3600e3,    // aanmaak portaalbestand
  maxReceiptAgeMs:2*3600e3,       // ontvangst door Home Assistant
  futureToleranceMs:5000,         // klokafwijking tussen bronnen; verder in de toekomst = ongeldig
  capacityKwh:{min:20,max:150},
  socPct:{min:0,max:100},
  availableToCapacityTolerancePct:2, // alleen gebruikt als de meetdefinitie bewezen is
  fieldsFromVehicleReport:false,  // alleen true als de velden aantoonbaar uit HETZELFDE voertuigrapport komen als `lastContact`: dan mag geen veldmeting later zijn dan dat rapport en de ontvangst
  definitionsProven:false         // zolang onbewezen: SoC, capaciteit en beschikbare energie worden niet aan elkaar gekoppeld
});
const NOT_AVAILABLE=new Set(['unavailable','unknown','none','null','nan','']);
// Getal uit een HA-state/waarde. null = onbekend of niet beschikbaar; nooit 0 als vervanging.
function numeric(v){
  if(v===null||v===undefined||typeof v==='boolean')return null;
  if(typeof v==='number')return Number.isFinite(v)?v:null;
  if(typeof v==='string'){const t=v.trim().toLowerCase();if(NOT_AVAILABLE.has(t))return null;const n=Number(t.replace(',','.'));return Number.isFinite(n)?n:null;}
  return null;
}
const isMissing=v=>v===null||v===undefined||(typeof v==='string'&&NOT_AVAILABLE.has(v.trim().toLowerCase()));
function timeOf(v){
  if(v===null||v===undefined||v==='')return null;
  const t=typeof v==='number'?v:Date.parse(String(v));
  return Number.isFinite(t)?t:null;
}
// Beoordeelt één tijdlaag.
function layer(value,now,maxAgeMs,tol){
  if(isMissing(value))return {status:STATUS.UNAVAILABLE,reason:'tijdstip ontbreekt'};
  const t=timeOf(value);
  if(t===null)return {status:STATUS.UNKNOWN,reason:'tijdstip onleesbaar'};
  const age=now-t;
  if(age<-tol)return {status:STATUS.CONFLICTING,at:t,reason:'tijdstip ligt in de toekomst'};
  if(age>maxAgeMs)return {status:STATUS.STALE,at:t,ageMs:Math.max(0,age),reason:'ouder dan de toegestane leeftijd'};
  return {status:STATUS.CURRENT,at:t,ageMs:Math.max(0,age)};
}
// input: {socPct,capacityKwh,availableKwh,targetPct,odometerKm,chargingPowerKw,...} elk als ruwe waarde of {value,measuredAt}.
// times: {lastContact,portalFile,receipt}. config: gedeeltelijk DEFAULTS.
function validateVehicle({fields={},times={},now,config={}}={}){
  const cfg={...DEFAULTS,...config};
  if(!Number.isFinite(now))return {quality:STATUS.UNKNOWN,usableForAdvice:false,reasons:['Huidige tijd onbekend'],fields:{},layers:{}};
  const tol=cfg.futureToleranceMs;
  const layers={
    vehicleReport:layer(times.lastContact,now,cfg.maxVehicleReportAgeMs,tol),
    portalFile:layer(times.portalFile,now,cfg.maxPortalFileAgeMs,tol),
    receipt:layer(times.receipt,now,cfg.maxReceiptAgeMs,tol)
  };
  // Volgorde-eis: voertuig -> portaalbestand -> ontvangst. Een latere schakel mag niet ouder zijn dan de eerdere (anders is de keten tegenstrijdig).
  const chain=[layers.vehicleReport,layers.portalFile,layers.receipt].filter(l=>l.at!==undefined);
  const chainBroken=chain.some((l,i)=>i>0&&l.at+tol<chain[i-1].at);
  const fieldsOut={};
  const spec={socPct:cfg.socPct,capacityKwh:cfg.capacityKwh,availableKwh:{min:0,max:cfg.capacityKwh.max},targetPct:{min:1,max:100},odometerKm:{min:0,max:2e6},chargingPowerKw:{min:0,max:350}};
  for(const [name,raw] of Object.entries(fields)){
    const value=raw&&typeof raw==='object'&&!Array.isArray(raw)&&'value' in raw?raw.value:raw;
    const measured=raw&&typeof raw==='object'&&'measuredAt' in raw?raw.measuredAt:undefined;
    if(isMissing(value)){fieldsOut[name]={status:STATUS.UNAVAILABLE,value:null,reason:'sensor ontbreekt of is niet beschikbaar'};continue;}
    const n=numeric(value);
    if(n===null){fieldsOut[name]={status:STATUS.UNKNOWN,value:null,reason:'waarde onleesbaar'};continue;}
    const range=spec[name];
    if(range&&(n<range.min||n>range.max)){fieldsOut[name]={status:STATUS.CONFLICTING,value:null,reason:`buiten het aannemelijke bereik (${range.min}–${range.max})`};continue;}
    // Veldtijd: eigen meettijd als die er is, anders verbetert de voertuigrapportage het veld niet (onbekend ≠ actueel).
    if(measured===undefined){fieldsOut[name]={status:STATUS.UNVERIFIABLE,value:n,reason:'geen eigen meettijd: leeftijd niet vast te stellen'};continue;}
    const l=layer(measured,now,cfg.maxFieldAgeMs,tol);
    let st=l.status,reason=l.reason;
    // Chronologie binnen dezelfde keten: een veld kan niet na het voertuigrapport waarin het zit zijn gemeten, en niet na de ontvangst door Home Assistant.
    if(cfg.fieldsFromVehicleReport&&l.at!==undefined&&st!==STATUS.CONFLICTING){
      const report=layers.vehicleReport.at,receipt=layers.receipt.at;
      if((report!==undefined&&l.at>report+tol)||(receipt!==undefined&&l.at>receipt+tol)){st=STATUS.CONFLICTING;reason='veldmeting is later dan het voertuigrapport of de ontvangst (chronologie van dezelfde keten klopt niet)';}
    }
    fieldsOut[name]={status:st,value:st===STATUS.CONFLICTING?null:n,measuredAt:l.at,ageMs:l.ageMs,reason};
  }
  // Onderlinge samenhang. De meetdefinities (SoC t.o.v. nuttig/bruto) zijn niet bewezen: standaard geen afleiding en geen conflict, maar "niet verifieerbaar".
  const f=fieldsOut,cons=[];
  if(f.socPct?.value!=null&&f.capacityKwh?.value!=null&&f.availableKwh?.value!=null){
    const implied=f.availableKwh.value/f.capacityKwh.value*100,diff=Math.abs(implied-f.socPct.value);
    if(!cfg.definitionsProven)cons.push({check:'soc_capaciteit_energie',status:STATUS.UNVERIFIABLE,impliedPct:Math.round(implied*10)/10,reportedPct:f.socPct.value,reason:'meetdefinities onbewezen; waarden niet aan elkaar gekoppeld'});
    else if(diff>cfg.availableToCapacityTolerancePct)cons.push({check:'soc_capaciteit_energie',status:STATUS.CONFLICTING,impliedPct:Math.round(implied*10)/10,reportedPct:f.socPct.value,reason:'beschikbare energie en SoC sluiten niet op elkaar aan'});
    else cons.push({check:'soc_capaciteit_energie',status:STATUS.CURRENT});
  }
  if(f.targetPct?.value!=null&&f.socPct?.value!=null&&f.targetPct.value<f.socPct.value)cons.push({check:'laaddoel',status:STATUS.UNKNOWN,reason:'laaddoel ligt onder het huidige niveau: geen laadbehoefte'});
  const reasons=[];
  for(const [k,l] of Object.entries(layers))if(l.status!==STATUS.CURRENT)reasons.push(`${k}: ${l.status} (${l.reason})`);
  if(chainBroken)reasons.push('tijdketen tegenstrijdig: ontvangst of portaalbestand is ouder dan de voertuigrapportage');
  for(const [k,v] of Object.entries(f))if(v.status!==STATUS.CURRENT)reasons.push(`${k}: ${v.status}${v.reason?' ('+v.reason+')':''}`);
  for(const c of cons)if(c.status===STATUS.CONFLICTING)reasons.push(c.check+': '+c.reason);
  // Totaalkwaliteit: de zwakste schakel bepaalt. Alleen CURRENT in alle lagen en velden is bruikbaar voor een nieuw advies.
  const order=[STATUS.CONFLICTING,STATUS.UNAVAILABLE,STATUS.UNKNOWN,STATUS.STALE,STATUS.UNVERIFIABLE,STATUS.CURRENT];
  const all=[...Object.values(layers).map(l=>l.status),...Object.values(f).map(v=>v.status),...cons.filter(c=>c.status===STATUS.CONFLICTING).map(c=>c.status),...(chainBroken?[STATUS.CONFLICTING]:[])];
  const quality=order.find(s=>all.includes(s))||STATUS.UNKNOWN;
  return {quality,usableForAdvice:quality===STATUS.CURRENT,layers,fields:fieldsOut,consistency:cons,reasons,checkedAt:now};
}
// Veld bruikbaar voor berekeningen? Alleen als het zelf actueel is, de lagen actueel zijn en (bij afgeleide waarden) de definities bewezen zijn.
function usable(result,name){return !!result&&result.layers.vehicleReport.status===STATUS.CURRENT&&result.layers.portalFile.status===STATUS.CURRENT&&result.layers.receipt.status===STATUS.CURRENT&&result.fields[name]?.status===STATUS.CURRENT&&result.fields[name].value!==null;}
module.exports={STATUS,DEFAULTS,numeric,validateVehicle,usable};
