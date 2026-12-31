'use strict';
// Cv-ketel: warmtevraag tegenover gasverbruik. Zuivere functies: geen netwerk, geen opslag, geen bediening.
// Warmtevraag is wat de thermostaat vraagt, niet de vlam. Gas is per 5 minuten bekend en loopt tot 5 minuten achter.
// Gas buiten warmtevraag heet waarschijnlijk warm water. Gas tijdens warmtevraag is verwarming, behalve als er veel meer gas doorgaat dan gewoon bij verwarmen: dan is niet te scheiden wat waarvoor was (onduidelijk).
// Elke hoeveelheid gas valt in precies één deel, dus verwarming + warm water + onduidelijk = dagtotaal. Ontbrekende gegevens blijven ontbreken en worden nooit 0.
const {median}=require('./price-forecast.cjs');
const {dayStart}=require('./floor-heating.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
const STEP=300e3,HOUR=3600e3,DAY=24*HOUR;
const CFG=Object.freeze({
  bridgeMs:180e3,lagMs:300e3,                                            // korte uitval telt niet als nieuwe start; de gasmeter loopt tot 5 minuten achter
  minGas:0.005,minTurnMinutes:3,minTurns:5,learnDays:30,high:2.2,near:1.5, // onduidelijk vanaf 2,2 keer het geleerde tempo; aansluitende stappen vanaf 1,5 keer horen erbij
  minCoverage:0.9,detailDays:45,keepDays:400,averageDays:14,
  shortMinutes:10,shortTurns:6,shortShare:0.5,shortDays:3,shortWindow:7,   // pendelen
  maxUnclear:0.2,
  // Douches: aannames, geen metingen. 1 m³ gas verwarmt ongeveer 270 liter van 10 naar 38 °C bij 90% rendement; een douchestraal geeft 8 tot 12 liter per minuut. Vanaf 0,12 m³ (ruim 30 liter) heet een blok warm water een douche.
  showerM3:0.12,showerPeak:0.06,litresPerM3:270,flowLow:8,flowHigh:12,longMinutes:15});
const fin=v=>typeof v==='number'&&Number.isFinite(v),sum=a=>a.reduce((s,x)=>s+x,0),r4=v=>Math.round(v*1e4)/1e4;
// Toestanden → aaneengesloten stukken {a,b,on}, on = true, false of null (onbekend). Een onderbreking van hooguit bridgeMs tussen twee keer aan (uitval, of kort uit) is geen einde van de beurt.
function demandSegments(rows,from,to,config={}){
  const cfg={...CFG,...config},p=(rows||[]).map(r=>[Date.parse(r.last_changed||r.last_updated),r.state==='on'?true:r.state==='off'?false:null]).filter(([t])=>Number.isFinite(t)).sort((x,y)=>x[0]-y[0]);
  const raw=[],push=(list,a,b,on)=>{if(b<=a)return;const l=list.at(-1);if(l&&l.on===on&&l.b===a)l.b=b;else list.push({a,b,on});};
  if(!p.length||p[0][0]>from)push(raw,from,Math.min(to,p[0]?.[0]??to),null);
  p.forEach(([t,on],i)=>push(raw,Math.max(from,t),Math.min(to,p[i+1]?.[0]??to),on));
  const joined=[];
  for(let i=0;i<raw.length;i++){
    if(raw[i].on!==true&&joined.at(-1)?.on===true){let j=i;while(j<raw.length&&raw[j].on!==true)j++;if(j<raw.length&&raw[j].a-raw[i].a<=cfg.bridgeMs){push(joined,raw[i].a,raw[j].a,true);i=j-1;continue;}}
    // Korte uitval naast "uit" of aan het eind van een beurt: de vorige stand geldt.
    const s=raw[i],before=joined.at(-1);push(joined,s.a,s.b,s.on===null&&s.b-s.a<=cfg.bridgeMs&&before&&before.on!==null&&i<raw.length-1?before.on:s.on);
  }
  return joined;
}
// Tellerstanden per 5 minuten → verbruik per stap. Na een gat is alleen het totaal over het gat bekend: gaps {a,b,m3}.
function gasSteps(meter){
  const t=[...(meter||new Map()).keys()].filter(k=>fin(meter.get(k))).sort((a,b)=>a-b),steps=new Map(),gaps=[];
  for(let i=1;i<t.length;i++){const d=meter.get(t[i])-meter.get(t[i-1]);if(d<-1e-6)continue;const v=Math.max(0,d);if(t[i]-t[i-1]===STEP)steps.set(t[i],v);else gaps.push({a:t[i-1]+STEP,b:t[i]+STEP,m3:v});}
  return {steps,gaps};
}
// Ruwe uitkomst per dag. Verdelen in drie delen gebeurt in dayView, zodat later leren ook eerdere dagen verbetert.
function measureDays({rows,meter,now,days,config={}}){
  const cfg={...CFG,...config},from=dayStart(now,days)-6*HOUR,to=Math.floor((now-2*STEP)/STEP)*STEP,seg=demandSegments(rows,from,to,cfg),{steps,gaps}=gasSteps(meter),on=seg.filter(s=>s.on===true);
  const unknown=seg.filter(s=>s.on===null),hits=(list,a,b)=>list.find(s=>s.a<b&&s.b>a),turns=on.map(s=>({a:s.a,b:s.b,gas:0,known:true,cut:s.a<=from||s.b>=to})),kind=new Map();
  for(let t=from;t<to;t+=STEP){
    const g=steps.get(t),turn=turns.find(x=>x.a<t+STEP&&x.b+cfg.lagMs>t);
    kind.set(t,hits(unknown,t,t+STEP)?'unknown':turn?'inside':'outside');
    if(turn){if(fin(g))turn.gas+=g;else turn.known=false;}
  }
  const events=waterEvents(steps,kind,from,to,cfg),out={};
  for(let back=days;back>=0;back--){
    const a=dayStart(now,back),b=Math.min(dayStart(now,back-1),to);if(b<=a)continue;
    const inside=[];let outside=0,open=0,total=0,gasSeen=0,both=0,demandSeen=0,run=null;const n=(b-a)/STEP;
    for(let t=a;t<b;t+=STEP){
      const g=steps.get(t),k=kind.get(t);if(k!=='unknown')demandSeen++;
      if(!fin(g)){run=null;continue;}
      gasSeen++;total+=g;if(k!=='unknown')both++;
      if(k==='inside'){if(!run)inside.push(run={t,g:[]});run.g.push(r4(g));}else{run=null;if(k==='outside')outside+=g;else open+=g;}
    }
    let lost=false;
    for(const x of gaps){if(x.a>=a&&x.b<=b){total+=x.m3;open+=x.m3;}else if(x.a<b&&x.b>a&&x.m3>=cfg.minGas)lost=true;}      // over middernacht: dag onbekend, dus niet volledig
    const own=turns.filter(x=>x.a>=a&&x.a<b&&x.a>from);
    out[dateKey(a+12*HOUR)]={from:a,complete:back>0,lost,measured:both,coverage:r4(both/n),demandCoverage:r4(demandSeen/n),gasCoverage:r4(gasSeen/n),total:r4(total),outside:r4(outside),open:r4(open),inside,water:events.filter(x=>x.t>=a&&x.t<b&&x.t>from),
      minutes:Math.round(sum(on.map(s=>Math.max(0,Math.min(s.b,b)-Math.max(s.a,a))))/6000)/10,
      turns:own.map(x=>({t:x.a,minutes:Math.round((x.b-x.a)/6000)/10,gas:x.known?r4(x.gas):null,cut:x.cut}))};
  }
  return out;
}
// Blokken warm water buiten de warmtevraag: {t,n stappen,gas,peak}. Eén lege stap ertussen hoort erbij, want de meter meldt niet precies elke 5 minuten. Een blok dat nog loopt telt nog niet mee.
function waterEvents(steps,kind,from,to,cfg){
  const out=[],at=t=>kind.get(t)==='outside'?steps.get(t):undefined;let e=null;
  for(let t=from;t<to;t+=STEP){
    const g=at(t);
    if(g>=cfg.minGas){if(!e)out.push(e={t,n:0,gas:0,peak:0});e.n=(t-e.t)/STEP+1;e.gas=r4(e.gas+g);e.peak=Math.max(e.peak,r4(g));}
    else if(e&&!(fin(g)&&at(t+STEP)>=cfg.minGas))e=null;
  }
  return out.filter(x=>x.t+(x.n+1)*STEP<to);
}
// Gewoon gastempo tijdens verwarmen: mediaan over beurten van m³ per 5 minuten. Een enkele beurt met warm water ertussen verschuift dat niet.
function learnRate(stored,now,config={}){
  const cfg={...CFG,...config},r=Object.values(stored).filter(d=>!d.final&&d.from<=now&&d.from>now-cfg.learnDays*DAY).flatMap(d=>d.turns).filter(x=>!x.cut&&fin(x.gas)&&x.gas>=cfg.minGas&&x.minutes>=cfg.minTurnMinutes).map(x=>x.gas/x.minutes*5);
  return {ready:r.length>=cfg.minTurns,seen:r.length,needed:cfg.minTurns,rate:r.length>=cfg.minTurns?median(r):null};
}
// Stukken binnen een aaneengesloten warmtevraag met veel meer gas dan gewoon: {t,n,gas}.
function unclearParts({t,g:run},rate,cfg){
  const out=[],mark=run.map(g=>g>=cfg.high*rate);
  for(let i=1;i<run.length;i++)if(mark[i-1]&&run[i]>=cfg.near*rate)mark[i]=true;
  for(let i=run.length-2;i>=0;i--)if(mark[i+1]&&run[i]>=cfg.near*rate)mark[i]=true;
  run.forEach((g,i)=>{if(!mark[i])return;if(!mark[i-1])out.push({t:t+i*STEP,n:0,gas:0});const l=out.at(-1);l.n++;l.gas+=g;});
  return out;
}
// Waarschijnlijke douches van één dag. Duur: uit de hoeveelheid gas en de aangenomen straal, begrensd door de stappen waarin gas doorging.
// Veel gas tijdens warmtevraag is hooguit mogelijk een douche; sluit het aan op een blok erbuiten, dan is het hetzelfde blok.
function showers(d,parts,cfg){
  const blocks=d.water.map(x=>({...x})),loose=[];
  for(const p of parts){const x=blocks.find(x=>p.t<=x.t+(x.n+1)*STEP&&p.t+(p.n+1)*STEP>=x.t);if(x){x.extra=(x.extra||0)+p.gas;x.first=Math.min(x.first??x.t,p.t);x.last=Math.max(x.last??0,p.t+p.n*STEP);}else loose.push(p);}
  const is=x=>x.gas>=cfg.showerM3&&x.peak>=cfg.showerPeak,list=blocks.filter(is).map(x=>{
    const gas=x.gas+(x.extra||0),litres=gas*cfg.litresPerM3,t=x.first??x.t,n=Math.round((Math.max(x.last??0,x.t+x.n*STEP)-t)/STEP);
    let low=Math.max(litres/cfg.flowHigh,(n-2)*5),high=Math.min(litres/cfg.flowLow,(n+1)*5);if(low>high)[low,high]=[Math.max(0,n-2)*5,(n+1)*5];
    return {t:new Date(t).toISOString(),m3:Math.round(gas*100)/100,litres:Math.round(litres/5)*5,minMinutes:Math.round(low),maxMinutes:Math.round(high),long:low>cfg.longMinutes};});
  const rest=blocks.filter(x=>!is(x));
  return {count:list.length,possible:loose.filter(p=>p.gas>=cfg.showerM3).length+rest.filter(x=>x.extra&&x.gas+x.extra>=cfg.showerM3).length,short:rest.length,list};
}
// Afronden op 2 decimalen zonder dat de som verandert: het grootste deel vangt het afrondingsverschil op.
function roundParts(total,parts){
  const c=v=>Math.round(v*100),out=parts.map(c),i=parts.indexOf(Math.max(...parts));out[i]+=c(total)-sum(out);return out.map(v=>v/100);
}
function dayView(date,d,rate,config={}){
  if(d.final)return d.final;
  const cfg={...CFG,...config},seen=d.demandCoverage>0,gas=d.gasCoverage>0,all=sum(d.inside.flatMap(r=>r.g)),high=rate?d.inside.flatMap(r=>unclearParts(r,rate,cfg)):[],parts=gas&&seen&&(rate||all<cfg.minGas);
  let heating=null,water=null,unclear=null;
  if(parts){const u=d.open+sum(high.map(p=>p.gas));[heating,water,unclear]=roundParts(d.total,[Math.max(0,d.total-d.outside-u),d.outside,u]);}
  const burning=d.turns.filter(x=>x.gas===null||x.gas>=cfg.minGas),short=burning.filter(x=>!x.cut&&x.minutes<cfg.shortMinutes).length;
  return {date,complete:d.complete&&!d.lost&&d.coverage>=cfg.minCoverage,coverage:d.coverage,demandCoverage:d.demandCoverage,gasCoverage:d.gasCoverage,totalM3:gas?Math.round(d.total*100)/100:null,heatingM3:heating,waterM3:water,unclearM3:unclear,
    firstStart:d.turns.length?new Date(d.turns[0].t).toISOString():null,starts:seen?d.turns.length:null,minutes:seen?d.minutes:null,shortTurns:seen?short:null,withoutGas:seen&&gas?d.turns.filter(x=>!x.cut&&x.gas!==null&&x.gas<cfg.minGas).length:null,
    // Zonder geleerd tempo is niet te zien of er tijdens verwarmen gedoucht is: dan onbekend, geen 0.
    showers:gas&&seen?{...showers(d,high,cfg),...(rate||all<cfg.minGas?{}:{possible:null})}:null,closed:d.complete&&!d.lost,
    cycling:seen&&short>=cfg.shortTurns&&short>=cfg.shortShare*d.turns.length};
}
// Nieuwe uitkomsten VERVANGEN een dag, behalve als er intussen minder metingen over zijn. Na detailDays blijft alleen het dagtotaal over.
function mergeDays(stored,fresh,now,rate,config={}){
  const cfg={...CFG,...config},out={...stored},first=dateKey(now-cfg.keepDays*DAY),detail=dateKey(now-cfg.detailDays*DAY);
  for(const [k,d] of Object.entries(fresh))if(!out[k]||!out[k].final&&d.measured>=out[k].measured)out[k]=d;
  const known=learnRate(out,now,cfg).rate||rate;
  for(const k of Object.keys(out)){if(k<first)delete out[k];else if(k<detail&&!out[k].final){
    // Van oude dagen blijven alleen aantallen over, geen douchetijden.
    const v=dayView(k,out[k],known,cfg);out[k]={from:out[k].from,final:{...v,showers:v.showers&&{...v.showers,list:[]}}};}}
  return out;
}
// Verwarmingsgas als uurkaart voor het bestaande weermodel (dat rekent per hele dag, dus gelijk verdeeld over de uren). Dagen met veel onduidelijk gas tellen niet mee.
function heatingUsage(stored,rate,config={}){
  const cfg={...CFG,...config},out=new Map();
  for(const [k,d] of Object.entries(stored)){
    const v=dayView(k,d,rate,cfg);if(!v.complete||v.heatingM3===null||v.unclearM3>cfg.maxUnclear*(v.heatingM3+v.unclearM3)&&v.unclearM3>0.1)continue;
    const p=localParts(d.from+12*HOUR),end=zonedToUtc(p.year,p.month,p.day+1,0,0),n=Math.round((end-d.from)/HOUR);for(let t=d.from;t<end;t+=HOUR)out.set(t,v.heatingM3/n);
  }
  return out;
}
function boilerView({stored,now,rate=null,asOf=null,problems=[],config={}}){
  const cfg={...CFG,...config},today=dateKey(now),yesterday=dateKey(dayStart(now,1)+12*HOUR),learned=learnRate(stored,now,cfg),used=learned.rate||rate,keys=Object.keys(stored).filter(k=>k<=today).sort();
  const all=keys.map(k=>dayView(k,stored[k],used,cfg)),full=all.filter(d=>d.complete),last=full.filter(d=>d.heatingM3!==null).slice(-cfg.averageDays),avg=k=>sum(last.map(d=>d[k]))/last.length;
  const recent=full.filter(d=>stored[d.date].from>=dayStart(now,cfg.shortWindow)),bad=recent.filter(d=>d.cycling);
  return {asOf,problems,status:used?'ok':'learning',turnsSeen:learned.seen,turnsNeeded:learned.needed,rateM3PerHour:used?used*12:null,
    today:all.find(d=>d.date===today)||null,yesterday:all.find(d=>d.date===yesterday)||null,
    average:last.length?{days:last.length,showers:sum(last.map(d=>d.showers?.count||0))/last.length,...Object.fromEntries(['totalM3','heatingM3','waterM3','unclearM3','starts','minutes'].map(k=>[k,avg(k)]))}:null,
    cycling:{days:bad.length,measuredDays:recent.length,needed:cfg.shortDays,active:bad.length>=cfg.shortDays,shortTurns:bad.length?sum(bad.map(d=>d.shortTurns))/bad.length:null,limit:`minstens ${cfg.shortTurns} beurten korter dan ${cfg.shortMinutes} minuten op een dag, en minstens de helft van alle beurten`},
    days:all.slice(-14).reverse()};
}
function boilerAdvice(v,config={}){
  const cfg={...CFG,...config},at=Date.parse(v?.asOf||''),c=v?.cycling;if(!Number.isFinite(at)||!c?.active)return [];
  return [{id:'boiler-cycling',channel:'boiler',tone:'watch',title:`Cv: veel korte verwarmingsbeurten op ${c.days} van de laatste ${c.measuredDays} gemeten dagen`,
    text:`Op die dagen gemiddeld ${Math.round(c.shortTurns)} beurten korter dan ${cfg.shortMinutes} minuten. Gemeten is de warmtevraag van de thermostaat, niet de vlam. De oorzaak is niet gemeten.`,
    action:'Controleer of de aanvoertemperatuur en het ingestelde ketelvermogen passen bij de woning.',basis:`grens: ${cfg.shortTurns} korte beurten per dag en minstens de helft van alle beurten, op ${cfg.shortDays} dagen`,validUntil:new Date(at+3*HOUR).toISOString()}];
}
module.exports={CFG,STEP,demandSegments,gasSteps,measureDays,learnRate,dayView,mergeDays,heatingUsage,roundParts,boilerView,boilerAdvice};
