'use strict';
// Stroomverbruik van de praktijkruimte tegenover wat normaal is bij deze buitentemperatuur. Zuivere functies: geen netwerk, geen opslag, geen bediening.
// Model per volledige lokale dag: vast deel per weekdag (feestdag telt als zondag) + kWh per graaddag. De temperatuur telt alleen mee als ze eerdere dagen aantoonbaar beter verklaart dan de weekdag alleen.
// Er is pas advies bij een verschil dat groot genoeg is in procenten, in kWh én tegenover de gewone schommeling. Een oorzaak wordt nooit genoemd: die is niet gemeten.
const {median,holidays}=require('./price-forecast.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
const HOUR=3600e3,DAY=24*HOUR;
const CFG=Object.freeze({days:120,minHours:22,minTrain:21,minSameWeekday:2,base:18,minGain:0.05,minPct:15,minKwh:{day:1.5,week:5},noise:1.5,rangeMargin:2,weekDays:7,weekMinDays:6,maxAgeDays:2});
const fin=v=>typeof v==='number'&&Number.isFinite(v),mean=a=>a.reduce((s,x)=>s+x,0)/a.length,sum=a=>a.reduce((s,x)=>s+x,0);
const bounds=(now,back)=>{const p=localParts(now);return [zonedToUtc(p.year,p.month,p.day-back,0,0),zonedToUtc(p.year,p.month,p.day-back+1,0,0)];};
// Volledige dagen vóór vandaag met zowel verbruik als temperatuur. Een paar ontbrekende uren (hooguit 2) wordt naar rato aangevuld; anders vervalt de dag.
function days(practice,temperature,now,cfg=CFG){
  const out=[];
  for(let back=cfg.days;back>=1;back--){
    const [a,b]=bounds(now,back),n=Math.round((b-a)/HOUR),use=[],temp=[];
    for(let t=a;t<b;t+=HOUR){const u=practice.get(t),c=temperature.get(t);if(fin(u)&&u>=0)use.push(u);if(fin(c)&&c>-40&&c<50)temp.push(c);}
    if(use.length<n-(24-cfg.minHours)||temp.length<n-(24-cfg.minHours))continue;
    const mid=a+12*HOUR,p=localParts(mid),date=dateKey(mid),dow=holidays(p.year).has(date)?0:new Date(Date.UTC(p.year,p.month-1,p.day)).getUTCDay(),tempC=mean(temp);
    out.push({start:a,date,dow,tempC,hdd:Math.max(0,cfg.base-tempC),kwh:sum(use)*n/use.length});
  }
  return out;
}
// Kleinste kwadraten binnen de weekdaggroepen: eerst het weekdaggemiddelde eraf, dan één helling voor alle dagen samen.
function fit(rows,withTemp){
  const g={};for(const r of rows)(g[r.dow]||=[]).push(r);
  const avg={};for(const k in g)avg[k]={kwh:mean(g[k].map(r=>r.kwh)),hdd:mean(g[k].map(r=>r.hdd)),n:g[k].length};
  let sxy=0,sxx=0;if(withTemp)for(const r of rows){const m=avg[r.dow];sxy+=(r.hdd-m.hdd)*(r.kwh-m.kwh);sxx+=(r.hdd-m.hdd)**2;}
  const slope=sxx>1?Math.max(0,sxy/sxx):0;
  return {slope,avg,predict:d=>avg[d.dow]?Math.max(0,avg[d.dow].kwh+slope*(d.hdd-avg[d.dow].hdd)):null};
}
// Elke dag voorspeld zonder die dag zelf.
const leaveOneOut=(rows,withTemp)=>rows.map((r,i)=>{const p=fit(rows.filter((_,j)=>j!==i),withTemp).predict(r);return p===null?null:r.kwh-p;});
function judge(rows,target,kind,cfg){
  const train=rows.filter(r=>r.start<target[0].start);
  const learning={status:'learning',daysUsed:train.length,daysNeeded:cfg.minTrain,reason:`nog ${Math.max(0,cfg.minTrain-train.length)} vergelijkbare dagen nodig`};
  if(train.length<cfg.minTrain)return learning;
  const count=d=>train.filter(r=>r.dow===d).length;
  if(target.some(d=>count(d.dow)<cfg.minSameWeekday))return {...learning,reason:'te weinig dagen met dezelfde weekdag'};
  const a=leaveOneOut(train,true),b=leaveOneOut(train,false),idx=train.map((_,i)=>i).filter(i=>fin(a[i])&&fin(b[i]));
  if(idx.length<cfg.minTrain/2)return {...learning,reason:'te weinig dagen met dezelfde weekdag'};
  const ma=mean(idx.map(i=>Math.abs(a[i]))),mb=mean(idx.map(i=>Math.abs(b[i]))),model=fit(train,true),base={daysUsed:train.length,errorKwhPerDay:ma,errorWithoutTemperature:mb,kwhPerDegree:model.slope};
  if(!(model.slope>0&&mb>0&&1-ma/mb>=cfg.minGain))return {...base,status:'no_temperature_effect',reason:'de buitentemperatuur verklaart het verbruik nog niet aantoonbaar'};
  const lo=Math.min(...train.map(r=>r.tempC))-cfg.rangeMargin,hi=Math.max(...train.map(r=>r.tempC))+cfg.rangeMargin;
  if(target.some(d=>d.tempC<lo||d.tempC>hi))return {...base,status:'outside_range',reason:'zo koud of warm was het in de vergeleken dagen niet'};
  const actual=sum(target.map(d=>d.kwh)),expected=sum(target.map(d=>model.predict(d))),diff=actual-expected;
  // Gewone schommeling: de grootste van de mediaan-spreiding en de gemiddelde fout, zodat enkele uitschieters niet worden weggepoetst.
  const spread=Math.max(1.4826*median(idx.map(i=>Math.abs(a[i]))),1.2533*ma)*Math.sqrt(target.length),pct=expected>0?100*diff/expected:null;
  const clear=pct!==null&&Math.abs(pct)>=cfg.minPct&&Math.abs(diff)>=cfg.minKwh[kind]&&Math.abs(diff)>=cfg.noise*spread;
  return {...base,status:clear?(diff<0?'lower':'higher'):'normal',from:target[0].date,to:target.at(-1).date,days:target.length,actualKwh:actual,expectedKwh:expected,diffKwh:diff,diffPct:pct,normalSwingKwh:spread,tempC:mean(target.map(d=>d.tempC))};
}
// practice en temperature: Map(uurstart → kWh / °C).
function practiceWeather({practice,temperature,now,source='',config={}}){
  const cfg={...CFG,...config};
  if(!(practice instanceof Map)||!practice.size)return {status:'unavailable',reason:'geen verbruik van de praktijkruimte beschikbaar',source,day:null,week:null};
  if(!(temperature instanceof Map)||!temperature.size)return {status:'unavailable',reason:'geen buitentemperatuur beschikbaar',source,day:null,week:null};
  const rows=days(practice,temperature,now,cfg),last=rows.at(-1);
  if(!last||now-last.start>(cfg.maxAgeDays+1)*DAY)return {status:'unavailable',reason:'geen recente volledige dag met verbruik en buitentemperatuur',source,day:null,week:null};
  const [weekStart]=bounds(now,cfg.weekDays),week=rows.filter(r=>r.start>=weekStart);
  return {status:'ok',source,day:judge(rows,[last],'day',cfg),week:week.length>=cfg.weekMinDays?judge(rows,week,'week',cfg):{status:'learning',daysUsed:rows.length,daysNeeded:cfg.minTrain,reason:'de laatste zeven dagen zijn niet compleet gemeten'}};
}
const RANK={lower:3,higher:3,normal:3,outside_range:2,no_temperature_effect:2,learning:1};
// Eigen sensor gaat voor; de landelijke temperatuur alleen als die méér kan beoordelen (bijvoorbeeld omdat de eigen meting pas kort loopt).
function bestPracticeWeather({practice,own,national,now,config}){
  const a=practiceWeather({practice,temperature:own,now,source:'eigen buitensensor',config}),b=practiceWeather({practice,temperature:national,now,source:'landelijke temperatuur (Open-Meteo)',config});
  const score=r=>r.status==='ok'?Math.max(RANK[r.day.status]||0,RANK[r.week.status]||0):0;
  return score(b)>score(a)?b:a;
}
const n1=v=>v.toFixed(1).replace('.',','),n0=v=>String(Math.round(v)).replace('-','−');
// Hooguit één advies: de week gaat voor, want die is minder gevoelig voor één afwijkende dag.
function practiceAdvice(result,now){
  if(result?.status!=='ok')return [];
  const kind=['week','day'].find(k=>['lower','higher'].includes(result[k]?.status));if(!kind)return [];
  const r=result[kind],less=r.status==='lower',p=localParts(now),yesterday=dateKey(bounds(now,1)[0]+12*HOUR);
  const when=kind==='week'?'De laatste 7 dagen':r.to===yesterday?'Gisteren':`Op ${r.to.slice(8)}-${r.to.slice(5,7)}`;
  return [{id:`practice-weather-${kind}-${r.to}`,channel:'practice',tone:less?'good':'watch',title:`Praktijk gebruikte ${n0(Math.abs(r.diffPct))}% ${less?'minder':'meer'} stroom dan normaal`,
    text:`${when} ${n1(r.actualKwh)} kWh; normaal is ongeveer ${n1(r.expectedKwh)} kWh bij gemiddeld ${n0(r.tempC)} °C.`,
    action:less?null:'Kijk of verwarming of apparaten langer aanstonden dan nodig.',basis:`${r.daysUsed} eerdere dagen vergeleken, ${result.source}`,
    validUntil:new Date(zonedToUtc(p.year,p.month,p.day+1,12,0)).toISOString(),automaticAction:false}];
}
module.exports={CFG,days,practiceWeather,bestPracticeWeather,practiceAdvice};
