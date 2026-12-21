'use strict';
// Energiestromen over hetzelfde uur, achter één P1-meter. Alle bronnen zijn cumulatieve AC-energiestatistieken in kWh.
const {gasTemperatureInsight}=require('./gas-temperature.cjs');
function withoutEv({gridImport,gridExport,solar,ev}){
  if(![gridImport,gridExport,solar,ev].every(x=>x instanceof Map))return null;
  const out=new Map();
  for(const [t,i] of gridImport){
    const e=gridExport.get(t),s=solar.get(t),v=ev.get(t);
    if(![i,e,s,v].every(n=>Number.isFinite(n)&&n>=0))continue;
    const value=i-e+s-v;
    if(value>=-0.01)out.set(t,Math.max(0,value));
  }
  return out;
}
function electricityTemperatureInsight({consumption,temperature,now}){
  const r=gasTemperatureInsight({gas:consumption,temperature,now});
  if(r.status!=='ok')return {...r,reason:r.reason.replaceAll('Gas','Stroom').replaceAll('gas','stroom')};
  const {actualM3,expectedM3,differenceM3,validationMaeM3PerDay,...rest}=r;
  return {...rest,actualKwh:actualM3,expectedKwh:expectedM3,differenceKwh:differenceM3,validationMaeKwhPerDay:validationMaeM3PerDay,
    basis:'Historisch stroomverbruik exclusief auto bij gemeten buitentemperatuur. Praktijkruimte en badkamer zijn inbegrepen.',
    limitations:['Indicatie. Gebruik van apparaten, bewoning en thermostaatinstellingen kunnen het verschil beïnvloeden.']};
}
module.exports={withoutEv,electricityTemperatureInsight};
