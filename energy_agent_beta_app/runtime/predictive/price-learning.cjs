'use strict';
// Leert van eigen prijsfouten. Drie methoden, van eenvoudig naar uitgebreid:
//   profiel : mediaan van 28 dagen per dagtype en uur (het bestaande model)
//   niveau  : profiel + de helft van de gemiddelde afwijking van de laatste twee dagen
//   weer    : profiel + geleerde invloed van wind en zon + hetzelfde niveau
// Elke dag wordt nagerekend met uitsluitend gegevens van vóór die dag. Een uitgebreidere methode telt alleen als ze in die toets aantoonbaar beter is; anders blijft de eenvoudigere staan.
// Zuivere functies: geen netwerk, geen opslag. Bekende prijzen worden nooit aangepast.
const {dayType,median,quantile,HOUR}=require('./price-forecast.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
const DAY=24*HOUR;
const CFG=Object.freeze({trainDays:28,minTrainDays:7,minBucket:3,levelDays:2,levelShare:0.5,minLevelHours:12,minWeatherHours:14*24,testDays:28,minTest:10,minSkill:0.05,minNotWorse:0.5,bandQuantile:0.8,maxWeatherAgeMs:24*HOUR,maxTestAgeDays:3});
const METHODS=['profiel','niveau','weer'];
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,fin=v=>typeof v==='number'&&Number.isFinite(v);
const memo=new Map();
const bucket=t=>{let b=memo.get(t);if(!b){if(memo.size>5000)memo.clear();b=dayType(t)+'|'+localParts(t).hour;memo.set(t,b);}return b;};
// Kleinste kwadraten op afwijkingen van het uurprofiel. Alleen een prijsverlagende invloed is aannemelijk; is die er niet, dan telt het weer niet mee.
function influence(rows){
  let ww=1,ss=1,ws=0,wy=0,sy=0;
  for(const r of rows){ww+=r.w*r.w;ss+=r.s*r.s;ws+=r.w*r.s;wy+=r.w*r.y;sy+=r.s*r.y;}
  const det=ww*ss-ws*ws;let wind=(wy*ss-sy*ws)/det,solar=(sy*ww-wy*ws)/det;
  if(solar>0){solar=0;wind=wy/ww;}
  return wind<0?{wind,solar}:null;
}
// rows: [{t,p}] gesorteerd, alles vóór `end`. Geeft null als er te weinig gegevens zijn.
function fit(rows,method,weather=null,cfg=CFG){
  if(!rows.length)return null;
  const end=rows.at(-1).t+HOUR,train=rows.filter(r=>r.t>=end-cfg.trainDays*DAY);
  if(new Set(train.map(r=>dateKey(r.t))).size<cfg.minTrainDays)return null;
  const groups={};for(const r of train)(groups[bucket(r.t)]||=[]).push(r);
  const table={};for(const k in groups)if(groups[k].length>=cfg.minBucket)table[k]={p:median(groups[k].map(r=>r.p))};
  const hours=weather&&weather.hours;let effect=null;
  if(method==='weer'){
    if(!hours)return null;
    for(const k in table){const g=groups[k].map(r=>hours[r.t]).filter(Boolean);if(g.length>=cfg.minBucket){table[k].wind=mean(g.map(x=>x.wind));table[k].solar=mean(g.map(x=>x.solar));}}
    const pairs=train.filter(r=>hours[r.t]&&fin(table[bucket(r.t)]?.wind)).map(r=>{const b=table[bucket(r.t)],x=hours[r.t];return {w:x.wind-b.wind,s:x.solar-b.solar,y:r.p-b.p};});
    if(pairs.length<cfg.minWeatherHours)return null;
    effect=influence(pairs);if(!effect)return null;
  }
  const raw=t=>{const b=table[bucket(t)];if(!b)return null;if(!effect)return b.p;const x=hours[t];return x&&fin(b.wind)?b.p+effect.wind*(x.wind-b.wind)+effect.solar*(x.solar-b.solar):null;};
  let level=0;
  if(method!=='profiel'){const e=train.filter(r=>r.t>=end-cfg.levelDays*DAY).map(r=>{const q=raw(r.t);return q===null?null:r.p-q;}).filter(fin);if(e.length>=cfg.minLevelHours)level=cfg.levelShare*mean(e);}
  return {method,level,effect,predict:t=>{const q=raw(t);return q===null?null:q+level;}};
}
const clean=history=>[...new Map((history||[]).filter(r=>r&&fin(r.t)&&fin(r.p)).map(r=>[r.t,{t:r.t,p:r.p}])).values()].sort((a,b)=>a.t-b.t);
// Chronologische toets per volledige lokale dag en keuze van de methode.
function evaluateMethods({history,weather=null,now,config={}}){
  const cfg={...CFG,...config},rows=clean(history).filter(r=>r.t+HOUR<=now),by=new Map(rows.map(r=>[r.t,r.p])),p=localParts(now),daily=[];
  for(let back=cfg.testDays;back>=1;back--){
    const start=zonedToUtc(p.year,p.month,p.day-back,0,0),end=zonedToUtc(p.year,p.month,p.day-back+1,0,0),hrs=[];
    for(let t=start;t<end;t+=HOUR)if(by.has(t))hrs.push(t);
    if(hrs.length<0.8*(end-start)/HOUR)continue;                      // onvolledige dag: niet meten
    const before=rows.filter(r=>r.t<start&&r.t>=start-(cfg.trainDays+1)*DAY);
    if(!before.length||start-before.at(-1).t>DAY)continue;
    const day={day:dateKey(start),start,actualEurKwh:mean(hrs.map(t=>by.get(t))),methods:{}};
    for(const m of METHODS){
      const f=fit(before,m,weather,cfg);if(!f)continue;
      const err=hrs.map(t=>{const q=f.predict(t);return q===null?null:q-by.get(t);}).filter(fin);
      if(err.length<0.8*hrs.length)continue;
      day.methods[m]={maeEurKwh:mean(err.map(Math.abs)),biasEurKwh:mean(err),err};
    }
    if(day.methods.profiel)daily.push(day);
  }
  const compare=(cand,ref)=>{
    const d=daily.filter(x=>x.methods[cand]&&x.methods[ref]);
    if(d.length<cfg.minTest)return {days:d.length,better:false,reason:`nog te weinig meetdagen (${d.length} van ${cfg.minTest})`};
    const a=mean(d.map(x=>x.methods[cand].maeEurKwh)),b=mean(d.map(x=>x.methods[ref].maeEurKwh)),notWorse=d.filter(x=>x.methods[cand].maeEurKwh<=x.methods[ref].maeEurKwh).length/d.length;
    const better=b>0&&1-a/b>=cfg.minSkill&&notWorse>=cfg.minNotWorse;
    return {days:d.length,maeEurKwh:a,referenceMaeEurKwh:b,better,reason:better?'aantoonbaar beter':'niet aantoonbaar beter'};
  };
  const stale=!daily.length||now-daily.at(-1).start>cfg.maxTestAgeDays*DAY;
  const niveau=compare('niveau','profiel'),fallback=!stale&&niveau.better?'niveau':'profiel',weer=compare('weer',fallback),method=!stale&&weer.better?'weer':fallback;
  const stat=m=>{const d=daily.filter(x=>x.methods[m]);if(d.length<cfg.minTest)return null;const err=d.flatMap(x=>x.methods[m].err);return {days:d.length,maeEurKwh:mean(d.map(x=>x.methods[m].maeEurKwh)),biasEurKwh:mean(d.map(x=>x.methods[m].biasEurKwh)),bandEurKwh:quantile(err.map(Math.abs),cfg.bandQuantile)};};
  return {method,fallback,stale,testDays:daily.length,comparisons:{niveau,weer:{...weer,reference:fallback}},stats:Object.fromEntries(METHODS.map(m=>[m,stat(m)])),
    daily:daily.map(d=>({day:d.day,actualEurKwh:d.actualEurKwh,methods:Object.fromEntries(Object.entries(d.methods).map(([m,x])=>[m,{maeEurKwh:x.maeEurKwh,biasEurKwh:x.biasEurKwh}]))}))};
}
// Voorspeller voor nu. history + known (uurprijzen, ook al bekende toekomstige). null = het bestaande model ongewijzigd laten.
function learnedPredictor({evaluation,history,known=[],weather=null,now,config={}}){
  const cfg={...CFG,...config};if(!evaluation)return null;
  const rows=clean([...(history||[]),...known]),fresh=weather&&now-weather.fetchedAt<=cfg.maxWeatherAgeMs&&weather.fetchedAt<=now+60000;
  const tries=evaluation.method==='weer'?(fresh?['weer',evaluation.fallback]:[evaluation.fallback]):[evaluation.method];
  for(const m of tries){
    const f=fit(rows,m,weather,cfg);if(!f)continue;
    return {method:m,predict:f.predict,level:f.level,effect:f.effect,halfWidth:evaluation.stats[m]?.bandEurKwh??null};
  }
  return null;
}
module.exports={CFG,METHODS,fit,evaluateMethods,learnedPredictor};
