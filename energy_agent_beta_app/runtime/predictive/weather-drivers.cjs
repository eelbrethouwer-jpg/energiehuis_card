'use strict';
// Landelijke wind- en zonindicatie uit de openbare weersverwachting van Open-Meteo (CC BY 4.0). Zuivere functies: adres opbouwen en antwoord lezen; het ophalen gebeurt in beta/weather-client.cjs.
// De punten zijn vaste, openbare plekken bij windparken en in het midden van het land. Er gaat geen adres, entiteit, verbruik of token mee.
// Voor het verleden wordt de verwachting van TWEE DAGEN EERDER gebruikt (_previous_day2), niet de achteraf gemeten waarde: anders lijkt het weer beter te voorspellen dan het is.
const HOUR=3600e3;
const HOST='previous-runs-api.open-meteo.com';
// gw: globaal opgesteld windvermogen rond dat punt; shear: omrekening van 10 m naar ashoogte (zee vlakker dan land). Alleen de verhouding telt; de prijsinvloed wordt uit de eigen historie geleerd.
const POINTS=Object.freeze([
  {name:'Borssele',lat:51.7,lon:3.0,gw:1.5,shear:1.29},{name:'Hollandse Kust',lat:52.4,lon:4.1,gw:2.6,shear:1.29},{name:'Gemini',lat:54.0,lon:6.0,gw:0.6,shear:1.29},
  {name:'Flevoland',lat:52.6,lon:5.6,gw:3.0,shear:1.5,sun:true},{name:'Groningen',lat:53.3,lon:6.8,gw:2.0,shear:1.5,sun:true},{name:'Zuidwest',lat:51.7,lon:4.3,gw:2.0,shear:1.5,sun:true}]);
const SOLAR_GW=25;                                  // globaal; 1000 W/m² = vol vermogen
const VARS=['wind_speed_10m','wind_speed_10m_previous_day2','shortwave_radiation','shortwave_radiation_previous_day2'];
function weatherUrl({pastDays=60,forecastDays=7}={}){
  const q=new URLSearchParams({latitude:POINTS.map(p=>p.lat).join(','),longitude:POINTS.map(p=>p.lon).join(','),hourly:[...VARS,'temperature_2m'].join(','),past_days:String(pastDays),forecast_days:String(forecastDays),wind_speed_unit:'ms',timeformat:'unixtime',timezone:'UTC'});
  return `https://${HOST}/v1/forecast?${q}`;
}
// Vereenvoudigde vermogenscurve (aandeel van vol vermogen) bij windsnelheid op ashoogte.
const powerShare=v=>v<3||v>=28?0:v>=12?1:(v**3-27)/(12**3-27);
const fin=v=>typeof v==='number'&&Number.isFinite(v);
// Resultaat: {fetchedAt, hours:{[uurstart]:{wind,solar}}} in (globale) GW. Een uur telt alleen als ALLE punten een waarde hebben; ontbrekend blijft ontbrekend.
function parseWeather(body,fetchedAt){
  if(!Array.isArray(body)||body.length!==POINTS.length)throw Error('onverwacht weerantwoord: aantal punten klopt niet');
  const acc=new Map();
  const add=(t,kind,value)=>{const r=acc.get(t)||{wind:0,windN:0,solar:0,solarN:0};r[kind]+=value;r[kind+'N']++;acc.set(t,r);};
  const suns=POINTS.filter(p=>p.sun).length;
  body.forEach((site,i)=>{
    const h=site&&site.hourly,times=h&&h.time,p=POINTS[i];
    if(!Array.isArray(times)||VARS.some(v=>!Array.isArray(h[v])||h[v].length!==times.length))throw Error('onverwacht weerantwoord: uurreeks ontbreekt');
    times.forEach((sec,k)=>{
      if(!fin(sec))return;const t=sec*1000;
      const pick=(name,at)=>h[at<=fetchedAt?name+'_previous_day2':name][k];
      const w=pick('wind_speed_10m',t);if(fin(w)&&w>=0&&w<80)add(t,'wind',p.gw*powerShare(w*p.shear));
      // Straling is het gemiddelde over het VOORAFGAANDE uur en hoort dus bij het uur dat een uur eerder begon.
      if(p.sun){const s=pick('shortwave_radiation',t-HOUR);if(fin(s)&&s>=0&&s<1500)add(t-HOUR,'solar',SOLAR_GW/suns*s/1000);}
    });
  });
  const hours={};
  for(const [t,r] of [...acc].sort((a,b)=>a[0]-b[0]))if(r.windN===POINTS.length&&r.solarN===suns)hours[t]={wind:r.wind,solar:r.solar};
  if(!Object.keys(hours).length)throw Error('weerantwoord bevat geen bruikbare uren');
  // Landelijke buitentemperatuur (gemiddelde van de punten op land), alleen verstreken uren. Optioneel: ontbreekt ze, dan blijven wind en zon bruikbaar.
  const temperature={},land=body.filter((_,i)=>POINTS[i].sun);
  body[0].hourly.time.forEach((sec,k)=>{
    const t=sec*1000;if(!fin(sec)||t>fetchedAt)return;
    const v=land.map(s=>s.hourly.time[k]===sec?s.hourly.temperature_2m?.[k]:null);
    if(v.every(x=>fin(x)&&x>-40&&x<50))temperature[t]=v.reduce((a,b)=>a+b,0)/v.length;
  });
  return {fetchedAt,hours,temperature};
}
// Gemeten/berekende buitentemperatuur van de afgelopen 400 dagen (zelfde punten op land), alleen voor de vergelijking met vorig jaar. Ook hier alleen vaste, openbare punten.
const CLIMATE_HOST='archive-api.open-meteo.com',CLIMATE_DAYS=400,LAND=POINTS.filter(p=>p.sun);
function climateUrl(now){
  const day=t=>new Date(t).toISOString().slice(0,10);
  const q=new URLSearchParams({latitude:LAND.map(p=>p.lat).join(','),longitude:LAND.map(p=>p.lon).join(','),start_date:day(now-CLIMATE_DAYS*24*HOUR),end_date:day(now),hourly:'temperature_2m',timeformat:'unixtime',timezone:'UTC'});
  return `https://${CLIMATE_HOST}/v1/archive?${q}`;
}
// Resultaat: Map(uurstart → °C). Een uur telt alleen als alle punten een geldige waarde hebben en het voorbij is.
function parseClimate(body,now){
  if(!Array.isArray(body)||body.length!==LAND.length)throw Error('onverwacht temperatuurantwoord: aantal punten klopt niet');
  const times=body[0]?.hourly?.time;
  if(!Array.isArray(times)||body.some(s=>!Array.isArray(s?.hourly?.time)||!Array.isArray(s.hourly.temperature_2m)||s.hourly.time.length!==times.length||s.hourly.temperature_2m.length!==times.length))throw Error('onverwacht temperatuurantwoord: uurreeks ontbreekt');
  const out=new Map();
  times.forEach((sec,k)=>{
    if(!fin(sec)||sec*1000>now)return;
    const v=body.map(s=>s.hourly.time[k]===sec?s.hourly.temperature_2m[k]:null);
    if(v.every(x=>fin(x)&&x>-40&&x<50))out.set(sec*1000,v.reduce((a,b)=>a+b,0)/v.length);
  });
  if(!out.size)throw Error('temperatuurantwoord bevat geen bruikbare uren');
  return out;
}
module.exports={CLIMATE_HOST,climateUrl,parseClimate,HOST,POINTS,VARS,weatherUrl,parseWeather,powerShare};
