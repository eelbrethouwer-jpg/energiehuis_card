'use strict';
// Persoonlijke laadbehoefte van de Cupra Born uit de actuele laadtoestand (SoC). Alleen met een verse meting, een ingestelde accucapaciteit
// en een ingesteld streefniveau; anders blijft de referentie (30/40 kWh) gelden. Nooit een aangenomen accucapaciteit.
function personalNeed({soc,socFresh,batteryKwh,targetSoc,minKwh=0.5}){
  if(!Number.isFinite(batteryKwh)||batteryKwh<=0)return {status:'not_configured',reason:'Stel charging.batteryKwh (bruikbare accucapaciteit) in; die wordt niet geraden.'};
  if(!Number.isFinite(targetSoc)||targetSoc<=0||targetSoc>100)return {status:'not_configured',reason:'Stel charging.targetSoc (streefniveau in %) in.'};
  if(!socFresh||!Number.isFinite(soc)||soc<0||soc>100)return {status:'no_soc',reason:'De laadtoestand van de auto is niet actueel gemeten.'};
  const kwh=Math.max(0,(targetSoc-soc)/100*batteryKwh);
  if(kwh<minKwh)return {status:'no_need',reason:`De auto staat op ${Math.round(soc)}% en het streefniveau is ${targetSoc}%.`,soc,targetSoc,batteryKwh};
  return {status:'ready',neededKwh:kwh,soc,targetSoc,batteryKwh,label:`Persoonlijk: ${Math.round(soc)}% → ${targetSoc}%`};
}
module.exports={personalNeed};
