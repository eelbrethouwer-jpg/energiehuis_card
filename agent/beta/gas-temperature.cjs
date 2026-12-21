'use strict';
// Dagmodel: gas (m³) = basisverbruik + factor × graaddagen (basis 18 °C).
// Uurverandering op tijdstip t betreft het voorafgaande uur. Temperatuur is het uurgemiddelde.
const {dateKey,zonedToUtc}=require('../energy/time.cjs');
const H=3600000,DAY=24*H;
function dayBounds(key){
  const [y,m,d]=key.split('-').map(Number),next=new Date(Date.UTC(y,m-1,d+1));
  return [zonedToUtc(y,m,d,0,0),zonedToUtc(next.getUTCFullYear(),next.getUTCMonth()+1,next.getUTCDate(),0,0)];
}
function dailyRows(gas,temperature,now){
  if(!(gas instanceof Map)||!(temperature instanceof Map))return [];
  const keys=new Set();
  for(const t of gas.keys())if(Number.isFinite(t)&&t<=now)keys.add(dateKey(t-H));
  const rows=[];
  for(const key of [...keys].sort()){
    const [start,end]=dayBounds(key);if(end>now)continue;
    let value=0,hdd=0,ok=true;
    for(let t=start;t<end;t+=H){
      const g=gas.get(t+H),temp=temperature.get(t);
      if(!Number.isFinite(g)||g<0||!Number.isFinite(temp)||temp< -40||temp>55){ok=false;break;}
      value+=g;hdd+=Math.max(0,18-temp)/((end-start)/H);
    }
    if(ok)rows.push({key,start,end,gas:value,hdd});
  }
  return rows;
}
function fit(rows){
  const n=rows.length;if(n<2)return null;
  const x=rows.reduce((s,r)=>s+r.hdd,0)/n,y=rows.reduce((s,r)=>s+r.gas,0)/n;
  const xx=rows.reduce((s,r)=>s+(r.hdd-x)**2,0),xy=rows.reduce((s,r)=>s+(r.hdd-x)*(r.gas-y),0);
  if(xx<1e-6||xy<=0)return null;
  let slope=xy/xx,base=y-slope*x;
  if(base<0){base=0;const den=rows.reduce((s,r)=>s+r.hdd**2,0);slope=rows.reduce((s,r)=>s+r.hdd*r.gas,0)/den;}
  if(!Number.isFinite(slope)||slope<=0)return null;
  return {base,slope,min:Math.min(...rows.map(r=>r.hdd)),max:Math.max(...rows.map(r=>r.hdd))};
}
const predict=(model,r)=>model.base+model.slope*r.hdd;
const round=n=>Math.round(n*100)/100;
function gasTemperatureInsight({gas,temperature,now}){
  const unavailable=reason=>({status:'insufficient',reason,automaticAction:false});
  if(!(gas instanceof Map)||!(temperature instanceof Map))return unavailable('Gas- of buitentemperatuurhistorie ontbreekt.');
  const [today]=dayBounds(dateKey(now)),end=today;
  // Zeven volledige lokale dagen, inclusief dagen met zomer- of wintertijd.
  const dayKeys=new Set();for(let t=end-1;t>=end-9*DAY;t-=12*H){dayKeys.add(dateKey(t));}
  const keys=[...dayKeys].sort().slice(-7),first=dayBounds(keys[0])[0];
  const rows=dailyRows(gas,temperature,now),byKey=new Map(rows.map(r=>[r.key,r]));
  const recent=keys.map(k=>byKey.get(k));
  if(recent.length!==7||recent.some(r=>!r))return unavailable('De laatste zeven volledige dagen missen gas- of temperatuurmetingen.');
  const train=rows.filter(r=>r.start>=first-365*DAY&&r.end<=first);
  if(train.length<45)return unavailable('Minimaal 45 volledige historische dagen nodig voor een temperatuurvergelijking.');
  const split=Math.floor(train.length*0.8),model=fit(train.slice(0,split)),validation=train.slice(split);
  if(!model||validation.length<9)return unavailable('Onvoldoende aantoonbaar verband tussen gas en buitentemperatuur.');
  const mean=train.slice(0,split).reduce((s,r)=>s+r.gas,0)/split;
  const mae=validation.reduce((s,r)=>s+Math.abs(predict(model,r)-r.gas),0)/validation.length;
  const naive=validation.reduce((s,r)=>s+Math.abs(mean-r.gas),0)/validation.length;
  const valMean=validation.reduce((s,r)=>s+r.gas,0)/validation.length;
  if(!(valMean>0)||mae>valMean*0.5||mae>=naive*0.95)return unavailable('Temperatuurmodel voorspelt historische controledagen onvoldoende nauwkeurig.');
  const full=fit(train);
  if(!full||recent.some(r=>r.hdd<full.min-1e-6||r.hdd>full.max+1e-6))return unavailable('De recente temperatuur valt buiten het bereik van de historische vergelijking.');
  const actual=recent.reduce((s,r)=>s+r.gas,0),expected=recent.reduce((s,r)=>s+predict(full,r),0);
  if(!(expected>0))return unavailable('Verwacht gasverbruik is te klein voor vergelijking.');
  return {status:'ok',period:'last_7_complete_days',from:keys[0],through:keys.at(-1),actualM3:round(actual),expectedM3:round(expected),
    differenceM3:round(actual-expected),differencePct:round((actual/expected-1)*100),trainingDays:train.length,validationDays:validation.length,
    validationMaeM3PerDay:round(mae),basis:'Historisch gasverbruik bij de gemeten buitentemperatuur, met basisverbruik en graaddagen (18 °C).',
    limitations:['Indicatie. Bewoning, warm water, thermostaatinstellingen en wind kunnen het verschil beïnvloeden.'],automaticAction:false};
}
module.exports={gasTemperatureInsight,dailyRows,fit};
