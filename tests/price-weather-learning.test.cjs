'use strict';
// Prijsverwachting met wind, zon en geleerd prijsniveau. Alle gegevens zijn synthetisch.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const W=require('../agent/predictive/weather-drivers.cjs'),L=require('../agent/predictive/price-learning.cjs'),{forecast}=require('../agent/predictive/price-forecast.cjs'),E=require('../agent/predictive/forecast-evaluation.cjs');
const {fetchWeather}=require('../agent/beta/weather-client.cjs'),{BetaPredictive}=require('../agent/beta/beta-predictive.cjs'),{History}=require('../agent/energy/history.cjs');
const H=3600e3,D=24*H,NOW=Date.parse('2026-12-28T12:00:00Z');
let seed=11;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const windAt=(()=>{const day=[];return t=>{const k=Math.floor((t-(NOW-80*D))/D);while(day.length<=k+8)day.push(1+rnd()*8);const f=((t/D)%1+1)%1;return day[k]*(1-f)+day[k+1]*f;};})();
const sunAt=t=>{const h=(t/H)%24;return h>8&&h<16?2*(1+Math.sin(t/D)):0;};
const weather={fetchedAt:NOW-H,hours:{}};for(let t=NOW-65*D;t<NOW+6*D;t+=H)weather.hours[t]={wind:windAt(t),solar:sunAt(t)};
const price=(t,w=-0.02,s=-0.015)=>0.30+0.03*Math.sin((t/H)%24/24*2*Math.PI)+w*weather.hours[t].wind+s*weather.hours[t].solar;
const series=(f,from=NOW-60*D,to=NOW)=>{const o=[];for(let t=from;t<to;t+=H)o.push({t,p:f(t)});return o;};
const mae=(fc,f)=>{const x=fc.hours.filter(h=>h.kind==='forecast');return x.reduce((s,h)=>s+Math.abs(h.price-f(h.start)),0)/x.length;};
const learnedFor=(history,w=weather)=>L.learnedPredictor({evaluation:L.evaluateMethods({history,weather:w,now:NOW}),history,weather:w,now:NOW});

test('veel wind en zon verlagen de verwachting: het effect wordt uit de historie geleerd en de fout daalt',()=>{
  const history=series(t=>price(t)),ev=L.evaluateMethods({history,weather,now:NOW});assert.equal(ev.method,'weer');
  const le=L.learnedPredictor({evaluation:ev,history,weather,now:NOW});
  assert.ok(Math.abs(le.effect.wind+0.02)<0.003,String(le.effect.wind));assert.ok(le.effect.solar<0);
  const oud=forecast({known:[],history,now:NOW}),nieuw=forecast({known:[],history,now:NOW,learned:le});
  assert.ok(mae(nieuw,t=>price(t))<0.5*mae(oud,t=>price(t)));assert.equal(nieuw.method,'weer');assert.equal(nieuw.horizonHours,120);assert.match(nieuw.explanation,/wind en zon/);
  const t=NOW+30*H,meer={...weather,hours:{...weather.hours,[t]:{wind:weather.hours[t].wind+3,solar:weather.hours[t].solar}}};
  assert.ok(L.learnedPredictor({evaluation:ev,history,weather:meer,now:NOW}).predict(t)<le.predict(t)-0.05,'3 GW meer wind is duidelijk goedkoper');
});
test('weer zonder aantoonbare invloed wordt niet gebruikt; ook niet als meer wind duurder lijkt',()=>{
  for(const history of [series(t=>price(t,0,0)),series(t=>price(t,0.02,0))])assert.notEqual(L.evaluateMethods({history,weather,now:NOW}).method,'weer');
});
test('een prijsdaling werkt door: de geleerde verwachting zakt mee en het oude model blijft te hoog',()=>{
  const f=t=>(t<NOW-20*D?0.34-(0.002*(NOW-20*D-t)/D):0.34-0.007*(t-(NOW-20*D))/D)+0.02*Math.sin((t/H)%24),history=series(f),le=learnedFor(history,null);
  assert.equal(le.method,'niveau');assert.ok(le.level<0);
  assert.ok(mae(forecast({known:[],history,now:NOW,learned:le}),f)<mae(forecast({known:[],history,now:NOW}),f));
});
test('geen toekomstkennis: prijzen na een testdag veranderen de uitkomst van die dag niet',()=>{
  const a=series(t=>price(t)),cut=NOW-6*D,b=a.map(r=>r.t>=cut?{t:r.t,p:r.p+1}:r);
  const pick=h=>L.evaluateMethods({history:h,weather,now:NOW}).daily.filter(d=>Date.parse(d.day+'T23:00:00Z')<cut);
  assert.ok(pick(a).length>10);assert.deepEqual(pick(a),pick(b));
});
test('te weinig dagen of oude historie: het bestaande model blijft gelden',()=>{
  const kort=series(t=>price(t),NOW-12*D),ev=L.evaluateMethods({history:kort,weather,now:NOW});assert.equal(ev.method,'profiel');assert.match(ev.comparisons.niveau.reason,/te weinig/);
  const oud=series(t=>price(t),NOW-60*D,NOW-10*D);assert.equal(L.evaluateMethods({history:oud,weather,now:NOW}).method,'profiel');
  assert.equal(L.learnedPredictor({evaluation:null,history:kort,now:NOW}),null);
});
test('verouderd of ontbrekend weer valt terug op een methode zonder weer; voorbij 48 uur blijft het dan leeg',()=>{
  const history=series(t=>price(t)),ev=L.evaluateMethods({history,weather,now:NOW});
  for(const w of [null,{...weather,fetchedAt:NOW-25*H}]){const le=L.learnedPredictor({evaluation:ev,history,weather:w,now:NOW});assert.notEqual(le.method,'weer');assert.equal(forecast({known:[],history,now:NOW,learned:le}).horizonHours,48);}
  const kort={fetchedAt:weather.fetchedAt,hours:Object.fromEntries(Object.entries(weather.hours).filter(([t])=>Number(t)<NOW+60*H))};
  const fc=forecast({known:[],history,now:NOW,learned:L.learnedPredictor({evaluation:ev,history,weather:kort,now:NOW})});
  assert.equal(Math.max(...fc.hours.map(h=>h.start)),NOW+59*H);
});
test('bekende prijzen worden nooit bijgesteld en de bandbreedte volgt de gemeten fout',()=>{
  const history=series(t=>price(t)+0.03*Math.sin(t/7e6)),le=learnedFor(history);
  const fc=forecast({known:[{start:NOW,durationMinutes:60,priceEurKwh:0.99}],history,now:NOW,learned:le});
  assert.equal(fc.hours[0].kind,'known');assert.equal(fc.hours[0].price,0.99);
  for(const h of fc.hours.filter(x=>x.kind==='forecast'))assert.ok(h.high-h.price>=le.halfWidth-1e-12);
});
const body=(n=W.POINTS.length,over={})=>{const time=Array.from({length:96},(_,i)=>(NOW-48*H+i*H)/1000);
  return Array.from({length:n},()=>({hourly:{time,wind_speed_10m:time.map(()=>9),wind_speed_10m_previous_day2:time.map(()=>4),shortwave_radiation:time.map(()=>100),shortwave_radiation_previous_day2:time.map(()=>300),...over}}));};
test('weerantwoord: verleden gebruikt de verwachting van twee dagen eerder, toekomst de nieuwste; straling hoort bij het voorafgaande uur',()=>{
  const w=W.parseWeather(body(),NOW);
  assert.ok(w.hours[NOW-5*H].wind<w.hours[NOW+5*H].wind);assert.ok(Math.abs(w.hours[NOW+5*H].solar-2.5)<1e-9);assert.ok(Math.abs(w.hours[NOW-5*H].solar-7.5)<1e-9);
  const time=body()[0].hourly.time,sun=time.map(t=>t*1000===NOW+10*H?800:0),x=W.parseWeather(body(6,{shortwave_radiation:sun}),NOW);
  assert.ok(x.hours[NOW+9*H].solar>0);assert.equal(x.hours[NOW+10*H].solar,0);
});
test('weerantwoord: ontbrekende waarden worden geen nul en een onbekende vorm wordt geweigerd',()=>{
  const b=body();b[2].hourly.wind_speed_10m=b[2].hourly.wind_speed_10m.map((v,i)=>i===60?null:v);
  assert.equal(W.parseWeather(b,NOW).hours[NOW+12*H],undefined);
  for(const bad of [{error:true},[],body(3),body(6,{wind_speed_10m_previous_day2:undefined})])assert.throws(()=>W.parseWeather(bad,NOW),/weerantwoord/);
});
test('ophalen: alleen GET naar het vaste adres, zonder token, locatie of eigen gegevens; fouten zijn duidelijk',async()=>{
  let seen;const w=await fetchWeather({now:()=>NOW,fetcher:async(url,o)=>{seen={url:new URL(url),o};return {ok:true,json:async()=>body()};}});
  assert.ok(w.hours[NOW]);assert.equal(seen.url.origin,'https://previous-runs-api.open-meteo.com');assert.equal(seen.o.method,'GET');assert.equal(seen.o.redirect,'error');
  assert.deepEqual(Object.keys(seen.o.headers),['Accept']);assert.deepEqual([...seen.url.searchParams.keys()].sort(),['forecast_days','hourly','latitude','longitude','past_days','timeformat','timezone','wind_speed_unit']);
  await assert.rejects(fetchWeather({fetcher:async()=>({ok:false,status:429})}),/daglimiet/);
});
test('een advies is pas beoordeeld als alle verwachte uren voorbij zijn',()=>{
  const hours=[0,1,2].map(i=>({kind:'forecast',start:NOW+i*H,price:.2,low:.1,high:.3})),actual=hours.map(h=>({t:h.start,p:.2}));
  const rec=E.snapshotDecision({id:'a',decidedAt:NOW,forecast:{generatedAt:NOW,hours},knownSlots:[]});
  assert.equal(E.evaluateDecision(rec,actual,NOW+H).status,'pending');assert.equal(E.evaluateDecision(rec,actual,NOW+3*H).status,'evaluated');
});
test('Beta: gemengde eenheden, oude beoordelingen en werking met en zonder weer',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-weer-'));
  try{
    fs.writeFileSync(path.join(dir,'beta-predictive.json'),JSON.stringify({schema:1,decisions:[{id:'x',decidedAt:NOW-D,evaluated:true,forecastHours:[],advisedBlocks:[]}],outcomes:[{status:'evaluated',maeEurKwh:9}]}));
    const history=new History(null);for(const r of series(t=>price(t)))for(let q=0;q<4;q++)history.setQuarter('price',r.t+q*9e5,q<2?r.p*1e7:r.p);
    const beta=new BetaPredictive({dir,config:{entities:{},charging:{},predictive:{}},history,clock:()=>NOW});
    assert.equal(beta.state.outcomes.length,0);assert.equal(beta.state.decisions[0].evaluated,false);
    const h=beta.priceHistory(NOW);assert.ok(Math.abs(h[5].p-price(h[5].t))<1e-4,'per kwartier omgerekend');
    const zonder=beta.tick({});assert.equal(zonder.weather.available,false);assert.notEqual(zonder.snapshot.prices.forecastMethod,'weer');
    beta.setWeather(weather);const met=beta.tick({});
    assert.equal(met.snapshot.prices.forecastMethod,'weer');assert.equal(met.learning.prices.usedNow,'weer');assert.ok(met.learning.prices.effect.windEurPerGw<0);assert.ok(met.weather.days.length>=5);assert.ok(met.learning.prices.daily.length<=14);
    const again=new BetaPredictive({dir,config:{entities:{},charging:{},predictive:{}},history,clock:()=>NOW});assert.equal(again.state.evaluationRule,2);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('app-optie weather_forecast staat standaard aan en is uit te zetten',()=>{
  const root=path.join(__dirname,'../energy_agent_beta_app'),yml=fs.readFileSync(path.join(root,'config.yaml'),'utf8');
  assert.match(yml,/^  weather_forecast: true$/m);assert.match(yml,/^  weather_forecast: bool\?$/m);assert.match(fs.readFileSync(path.join(root,'start.cjs'),'utf8'),/weatherForecast:options\.weather_forecast!==false/);
  assert.match(fs.readFileSync(path.join(__dirname,'../agent/beta/beta-run.cjs'),'utf8'),/config\.weatherForecast===false\)return/);
});
