'use strict';
// Haalt de openbare weersverwachting op: uitsluitend GET, vast adres, geen doorverwijzing, geen token of eigen gegevens. Uit te zetten met de app-optie weather_forecast.
const {weatherUrl,parseWeather}=require('../predictive/weather-drivers.cjs');
async function fetchWeather({fetcher=fetch,now=()=>Date.now(),timeoutMs=20000}={}){
  const response=await fetcher(weatherUrl(),{method:'GET',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw Error(response.status===429?'daglimiet van de weerbron bereikt':`weerbron antwoordt met HTTP ${response.status}`);
  return parseWeather(await response.json(),now());
}
module.exports={fetchWeather};
