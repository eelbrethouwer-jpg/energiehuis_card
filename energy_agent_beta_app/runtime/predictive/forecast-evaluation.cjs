'use strict';
// B4 · Forecast Evaluation Engine. Zuivere functies; de aanroeper bewaart de records (geen eigen opslag, geen netwerk, geen servicecalls).
// De evaluatie MAG verbeteringen voorstellen, maar wijzigt nooit zelf code, parameters, bevoegdheden of beleid. Zonder voldoende historie komt er geen leerresultaat.
// Enige uitzondering (cockpitopdracht 13): de begrensde niveaucorrectie uit learnFromHistory, die alleen de prijsverwachting verschuift en alleen bij aangetoonde verbetering.
const {forecast,hourly,buildProfile,median,HOUR,CONFIG}=require('./price-forecast.cjs');
const {cheapest}=require('./charging-advisor.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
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
  if(!rows.length)return {id:rec.id,status:'pending',reason:'verwachte uren zijn nog niet verstreken'};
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
// Meet per lokale kalenderdag de fout van de verwachting zoals die om middernacht zou zijn gemaakt (alleen uren van vóór die dag) en leert daaruit een niveaucorrectie:
// de mediaan van de dagbias over de laatste `window` gemeten dagen. Elke testdag gebruikt uitsluitend eerdere dagen. De correctie geldt alleen als ze in die
// chronologische toets de fout aantoonbaar verlaagt. Gemeten wordt steeds het ongecorrigeerde model, zodat de correctie niet op zichzelf voortbouwt.
function learnFromHistory({history,now,days=60,window=14,minTrain=7,minTest=10,minSkill=0.05,minNotWorse=0.6,maxCorrection=0.05,maxAgeDays=7,config={}}){
  const h=(history||[]).filter(r=>fin(r.t)&&fin(r.p)&&r.t+HOUR<=now).sort((a,b)=>a.t-b.t),by=new Map(h.map(r=>[r.t,r.p]));
  const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,p=localParts(now),daily=[];
  const learned=()=>{const last=daily.slice(-window);if(last.length<minTrain)return null;return Math.max(-maxCorrection,Math.min(maxCorrection,median(last.map(d=>d.biasEurKwh))));};
  for(let back=days;back>=1;back--){
    const start=zonedToUtc(p.year,p.month,p.day-back,0,0),end=zonedToUtc(p.year,p.month,p.day-back+1,0,0);
    const fc=forecast({known:[],history:h.filter(r=>r.t+HOUR<=start),now:start,config});
    if(fc.status!=='ok')continue;
    const rows=fc.hours.filter(x=>x.kind==='forecast'&&x.start>=start&&x.start<end&&by.has(x.start));
    if(rows.length<0.8*(end-start)/HOUR)continue;              // onvolledige dag: niet meten, niet invullen
    const err=rows.map(x=>by.get(x.start)-x.price),c=learned();
    daily.push({day:dateKey(start),start,hours:rows.length,maeEurKwh:mean(err.map(Math.abs)),biasEurKwh:mean(err),correctionEurKwh:c,correctedMaeEurKwh:c===null?null:mean(err.map(e=>Math.abs(e-c)))});
  }
  const tested=daily.filter(d=>d.correctionEurKwh!==null),base={daily,testDays:tested.length,applied:false,correctionEurKwh:0};
  if(tested.length<minTest)return {...base,status:'insufficient_data',reason:`nog te weinig gemeten dagen om een correctie te toetsen (${tested.length} van ${minTest})`};
  if(now-daily.at(-1).start>maxAgeDays*DAY)return {...base,status:'stale',reason:'de laatst gemeten dag is te oud; geen correctie'};
  const raw=mean(tested.map(d=>d.maeEurKwh)),corrected=mean(tested.map(d=>d.correctedMaeEurKwh)),skill=raw>0?1-corrected/raw:0;
  const notWorse=tested.filter(d=>d.correctedMaeEurKwh<=d.maeEurKwh*(1+1e-9)).length/tested.length,applied=skill>=minSkill&&notWorse>=minNotWorse;
  return {...base,status:'ok',applied,correctionEurKwh:applied?learned():0,maeEurKwh:raw,correctedMaeEurKwh:corrected,skill,notWorseShare:notWorse,
    reason:applied?'correctie toegepast: in eerdere dagen verlaagde ze de fout aantoonbaar':'geen correctie: in eerdere dagen verlaagde ze de fout niet aantoonbaar'};
}
module.exports={snapshotDecision,evaluateDecision,backtest,learnFromHistory};
