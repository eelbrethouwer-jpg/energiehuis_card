'use strict';
// Haalt de openbare weersverwachting op: uitsluitend GET, vast adres, geen doorverwijzing, geen token of eigen gegevens. Uit te zetten met de app-optie weather_forecast.
const {weatherUrl,parseWeather,climateUrl,parseClimate}=require('../predictive/weather-drivers.cjs');
async function getJson(url,{fetcher,timeoutMs}){
  const response=await fetcher(url,{method:'GET',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw Error(response.status===429?'daglimiet van de weerbron bereikt':`weerbron antwoordt met HTTP ${response.status}`);
  return response.json();
}
async function fetchWeather({fetcher=fetch,now=()=>Date.now(),timeoutMs=20000}={}){return parseWeather(await getJson(weatherUrl(),{fetcher,timeoutMs}),now());}
// Buitentemperatuur van het afgelopen jaar, voor de vergelijking met vorig jaar.
async function fetchClimate({fetcher=fetch,now=()=>Date.now(),timeoutMs=20000}={}){return parseClimate(await getJson(climateUrl(now()),{fetcher,timeoutMs}),now());}
module.exports={fetchWeather,fetchClimate};
