'use strict';
// B4 · Forecast Evaluation Engine. Zuivere functies; de aanroeper bewaart de records (geen eigen opslag, geen netwerk, geen servicecalls).
// De evaluatie MAG verbeteringen voorstellen, maar wijzigt nooit zelf code, parameters, bevoegdheden of beleid. Zonder voldoende historie komt er geen leerresultaat.
const {forecast,hourly,buildProfile,HOUR,CONFIG}=require('./price-forecast.cjs');
const {cheapest}=require('./charging-advisor.cjs');
const DAY=24*HOUR;
const fin=v=>typeof v==='number'&&Number.isFinite(v);

const MAX_FORECAST_AGE_MS=7*DAY;
function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);for(const k of Object.keys(o))deepFreeze(o[k]);}return o;}
const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
// Legt vast wat OP HET BESLISMOMENT bekend was. Tijdsprovenance is verplicht: een verwachting moet generatedAt (en indien aanwezig asOf) hebben die niet na het beslismoment liggen en niet te oud zijn;
// een advies mag niet van na het beslismoment zijn. Het record is een diep bevroren, van de invoer geïsoleerde kopie.
function snapshotDecision({id,decidedAt,advice,forecast:fc,knownSlots,alternative=null}){
  if(!id||!fin(decidedAt))throw new Error('id en decidedAt zijn verplicht');
  if(fc){
    if(!fin(fc.generatedAt))throw new Error('forecast.generatedAt ontbreekt of is ongeldig (tijdsprovenance verplicht)');
    if(fc.generatedAt>decidedAt)throw new Error('verwachting is na het beslismoment gemaakt');
    if(fc.asOf!==undefined&&fc.asOf!==null){if(!fin(fc.asOf))throw new Error('forecast.asOf is ongeldig (tijdsprovenance)');if(fc.asOf>decidedAt)throw new Error('verwachting (asOf) is na het beslismoment gemaakt');}
    if(decidedAt-fc.generatedAt>MAX_FORECAST_AGE_MS)throw new Error('verwachting is te oud (verouderd) voor dit beslismoment');
  }
  if(advice&&advice.asOf!==undefined&&advice.asOf!==null){if(!fin(advice.asOf))throw new Error('advice.asOf is ongeldig (tijdsprovenance)');if(advice.asOf>decidedAt)throw new Error('advies is na het beslismoment gemaakt');}
  return deepFreeze({id:String(id),decidedAt,outcome:advice?.outcome,expectedSavingEur:advice?.predicted?.expectedSavingEur??null,pessimisticSavingEur:advice?.predicted?.pessimisticSavingEur??null,
    advisedBlocks:clone(advice?.predicted?.blocks||advice?.bestKnown?.blocks||[]),alternative:clone(alternative),
    forecastHours:clone((fc?.hours||[]).filter(h=>h.kind==='forecast')),forecastGeneratedAt:fc?.generatedAt??null,forecastAsOf:fc?.asOf??null,adviceAsOf:advice?.asOf??null,knownAtDecision:(knownSlots||[]).length,schema:'forecast-decision/1'});
}
// Vergelijkt de verwachting met de werkelijke uurprijzen (actual: [{t,p}]). Pas aanroepen als de uren verstreken zijn.
function evaluateDecision(rec,actual,now){
  const by=new Map((actual||[]).filter(r=>fin(r.t)&&fin(r.p)).map(r=>[r.t,r.p]));
  const rows=rec.forecastHours.filter(h=>h.start+HOUR<=now);
  if(!rows.length||rows.length<rec.forecastHours.length)return {id:rec.id,status:'pending',reason:'verwachte uren zijn nog niet (allemaal) verstreken'};
  const matched=rows.filter(h=>by.has(h.start)).map(h=>({start:h.start,expected:h.price,actual:by.get(h.start),inBand:by.get(h.start)>=h.low&&by.get(h.start)<=h.high}));
  if(matched.length<0.8*rows.length)return {id:rec.id,status:'insufficient_actuals',reason:'werkelijke prijzen ontbreken voor te veel uren',matched:matched.length,expectedHours:rows.length};
  const err=matched.map(m=>m.actual-m.expected),mae=err.reduce((s,e)=>s+Math.abs(e),0)/err.length,bias=err.reduce((s,e)=>s+e,0)/err.length;
  const reasons=[];
  if(Math.abs(bias)>0.02)reasons.push(bias>0?'prijzen vielen gemiddeld hoger uit dan verwacht':'prijzen vielen gemiddeld lager uit dan verwacht');
  if(matched.filter(m=>m.inBand).length/matched.length<0.5)reasons.push('minder dan de helft van de uren viel binnen de bandbreedte');
  const blocks=rec.advisedBlocks.filter(b=>Date.parse(b.end)<=now);
  let actualCost=null;
  if(blocks.length===rec.advisedBlocks.length&&blocks.length){
    let c=0,ok=true;for(const b of blocks){const hrs=[];for(let t=Math.floor(Date.parse(b.start)/HOUR)*HOUR;t<Date.parse(b.end);t+=HOUR)hrs.push(by.get(t));if(hrs.some(p=>!fin(p))){ok=false;break;}c+=b.kwh*hrs.reduce((s,p)=>s+p,0)/hrs.length;}
    if(ok)actualCost=c;
  }
  return {id:rec.id,status:'evaluated',hours:matched.length,maeEurKwh:mae,biasEurKwh:bias,withinBandShare:matched.filter(m=>m.inBand).length/matched.length,actualAdvisedCostEur:actualCost,
    expectedSavingEur:rec.expectedSavingEur,reasons,kind:'estimate'};
}
// Chronologische backtest: per beslisdag wordt het model ALLEEN getraind op uren vóór die dag. Vergelijkt met een baseline die alleen bekende prijzen gebruikt
// (de laatst bekende dag herhaald). history: [{t,p}] uurprijzen. horizonHours: hoe ver vooruit per beslissing (standaard 24).
function backtest({history,startAt,endAt,horizonHours=24,minFolds=10,minSkill=0.05,minWinShare=0.6,config={}}){
  const h=(history||[]).filter(r=>fin(r.t)&&fin(r.p)).sort((a,b)=>a.t-b.t),by=new Map(h.map(r=>[r.t,r.p]));
  const folds=[];
  for(let d=Math.ceil(startAt/DAY)*DAY;d+horizonHours*HOUR<=endAt;d+=DAY){
    const train=h.filter(r=>r.t+HOUR<=d);
    const fc=forecast({known:[],history:train,now:d,config});
    if(fc.status!=='ok')continue;
    const rows=fc.hours.filter(x=>x.kind==='forecast'&&x.start<d+horizonHours*HOUR&&by.has(x.start));
    if(rows.length<horizonHours*0.8)continue;
    const base=rows.map(x=>by.get(x.start-Math.ceil((x.start-d+1)/DAY)*DAY)).map(p=>fin(p)?p:null);   // laatste BEKENDE dag op hetzelfde uur: nooit een uur vanaf het beslismoment
    if(base.some(p=>p===null))continue;                       // baseline vereist een bekende vorige dag (ook die komt niet uit de toekomst)
    const mae=rows.reduce((s,x)=>s+Math.abs(by.get(x.start)-x.price),0)/rows.length,maeBase=rows.reduce((s,x,i)=>s+Math.abs(by.get(x.start)-base[i]),0)/rows.length;
    folds.push({day:new Date(d).toISOString().slice(0,10),mae,maeBase,model_wins:mae<maeBase,model_worse:mae>maeBase*(1+1e-9)});
  }
  if(folds.length<minFolds)return {status:'insufficient_data',folds:folds.length,minFolds,verdict:'geen leerresultaat: te weinig chronologische testdagen',noLookAhead:true};
  const m=folds.reduce((s,f)=>s+f.mae,0)/folds.length,b=folds.reduce((s,f)=>s+f.maeBase,0)/folds.length,skill=b>0?1-m/b:0,wins=folds.filter(f=>f.model_wins).length/folds.length,notWorse=folds.filter(f=>!f.model_worse).length/folds.length;
  const better=skill>=minSkill&&notWorse>=minWinShare;      // een gelijke dag is geen verlies; wel moet het model gemiddeld aantoonbaar beter zijn
  return {status:'ok',folds:folds.length,maeModel:m,maeBaseline:b,skill,winShare:wins,notWorseShare:notWorse,verdict:better?'model_better_than_baseline':'no_proven_improvement',noLookAhead:true,
    proposal:better?'Voorstel (niet automatisch toegepast): het model verdient beoordeling door de eigenaar.':'Geen voorstel: het model is niet aantoonbaar beter dan de baseline.'};
}
module.exports={snapshotDecision,evaluateDecision,backtest};
