'use strict';
// Deterministische patroonherkenning: mediaan en MAD per lokaal uur. Geen getraind model.
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const {sunIsDown}=require('./sun.cjs');
const {HOUR,QUARTER}=require('./history.cjs');
const DAY=86400000;
function median(values){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function quantile(values,q){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),i=(s.length-1)*q,lo=Math.floor(i);return s[lo]+(s[Math.ceil(i)]-s[lo])*(i-lo);}
function profile(history,channel,now,{days=28,map=v=>v}={}){
  const buckets=Array.from({length:24},()=>[]);
  const currentHour=Math.floor(now/HOUR)*HOUR;
  for(const row of history.hourly(channel,now-days*DAY,currentHour))buckets[localParts(row.t).hour].push(map(row.value));
  return buckets.map((values,hour)=>{const med=median(values);return {hour,n:values.length,median:med,mad:med===null?null:median(values.map(v=>Math.abs(v-med)))};});
}
// Telt de ingestelde huissensor de praktijkruimte mee? Vergelijkt de huissensor met de som van net, zon en laadpaal, met en zonder praktijk.
// null = niet vast te stellen (te weinig uren met alle metingen en een merkbaar praktijkverbruik).
function practiceInHouse(history,now,{days=28}={}){
  const at=channel=>new Map(history.hourly(channel,now-days*DAY,now).map(r=>[r.t,r.value])),[house,net,solar,charger,practice]=['house','net','solar','charger','practice'].map(at),with_=[],without=[];
  for(const [t,p] of practice){
    if(p<200||![house,net,solar,charger].every(m=>m.has(t)))continue;
    const total=net.get(t)+solar.get(t)-charger.get(t);with_.push(Math.abs(house.get(t)-total));without.push(Math.abs(house.get(t)-(total-p)));
  }
  return with_.length<6?null:median(with_)<=median(without);
}
// Huidig vermogen tegenover hetzelfde uur op eerdere dagen. Vraagt minstens 7 dagen.
// De praktijkruimte wordt van het huis afgetrokken, tenzij vaststaat dat de huissensor haar niet meetelt. Zo krijgt het huis nooit de schuld van de praktijk.
function anomalies(history,powerW,now){
  const found=[],hour=localParts(now).hour;
  const judge=(channel,value,rows,extra={})=>{
    const values=rows.filter(r=>localParts(r.t).hour===hour).map(r=>r.value);if(values.length<7)return false;
    const usual=median(values),threshold=usual+Math.max(3*1.4826*median(values.map(v=>Math.abs(v-usual))),500);
    if(value>threshold)found.push({channel,hour,watts:value,usualWatts:usual,thresholdWatts:threshold,daysCompared:values.length,...extra});
    return true;
  };
  const past=channel=>history.hourly(channel,now-28*DAY,Math.floor(now/HOUR)*HOUR),house=powerW?.house,practice=powerW?.practice;
  if(Number.isFinite(house)){
    const houseRows=past('house'),practiceRows=new Map(past('practice').map(r=>[r.t,r.value]));
    if(practiceInHouse(history,now)===false)judge('house',house,houseRows);
    else if(Number.isFinite(practice)){
      const own=houseRows.filter(r=>practiceRows.has(r.t)).map(r=>({t:r.t,value:Math.max(0,r.value-practiceRows.get(r.t))}));
      // Nog te weinig uren met beide metingen: vergelijken met huis plus praktijk. Dat kan een melding missen, maar geeft geen onterechte.
      if(!judge('house',house-practice,own,{practice:'excluded'}))judge('house',house-practice,houseRows,{practice:'excluded'});
    }
    // Praktijk wel ingesteld maar nu onbekend: niet te zeggen wie het verbruikt, dus geen melding. Nooit gemeten: melden als totaal.
    else if(!practiceRows.size)judge('house',house,houseRows,{practice:'unknown'});
  }
  if(Number.isFinite(practice))judge('practice',practice,past('practice'));
  return found;
}
function solarSurplus(history,now,{days=14}={}){
  const hours=profile(history,'net',now,{days,map:v=>Math.max(0,-v)});
  const usable=hours.filter(h=>h.n>=5&&h.median>=1000);
  const kwh=usable.reduce((sum,h)=>sum+h.median/1000,0);
  return {hours:hours.map(h=>({hour:h.hour,n:h.n,surplusW:h.n>=5?h.median:null})),surplusHours:usable.map(h=>h.hour),typicalKwhPerDay:usable.length?kwh:null,daysWindow:days};
}
// Verbruik per lokale dag; alleen dagen met minstens 20 gemeten uren tellen mee.
const dayHours=key=>{const [y,m,d]=key.split('-').map(Number);return (zonedToUtc(y,m,d+1,0,0)-zonedToUtc(y,m,d,0,0))/HOUR;};
function dailyEnergy(history,channel,now,{days=28}={}){
  const byDay=new Map();
  for(const row of history.hourly(channel,now-days*DAY,now,{minQuarters:2})){
    const key=dateKey(row.t),entry=byDay.get(key)||{hours:0,kwh:0};
    entry.hours++;entry.kwh+=Math.max(0,row.value)/1000;byDay.set(key,entry);
  }
  const today=dateKey(now);
  return [...byDay].filter(([key,d])=>key<today&&d.hours>=20).sort(([a],[b])=>a.localeCompare(b)).map(([date,d])=>({date,kwh:d.kwh*Math.max(1,dayHours(date)/d.hours),measuredHours:d.hours}));
}
function practiceReport(history,now){
  const daily=dailyEnergy(history,'practice',now);
  if(!daily.length)return {quality:'insufficient_history',daily:[]};
  const avg=rows=>rows.length?rows.reduce((s,r)=>s+r.kwh,0)/rows.length:null;
  const recent=daily.slice(-7),previous=daily.slice(-14,-7);
  const night=profile(history,'practice',now,{days:14}).filter(h=>h.hour<6&&h.n>=3).map(h=>h.median);
  const recentAvg=avg(recent),previousAvg=previous.length===7?avg(previous):null;
  return {quality:daily.length>=7?'indicative':'limited',daily:daily.slice(-14),averageKwhPerDay:recentAvg,previousAverageKwhPerDay:previousAvg,changeFraction:previousAvg>0?(recentAvg-previousAvg)/previousAvg:null,nightStandbyW:night.length?median(night):null};
}
// Sluipverbruik: het laagste huisverbruik per nacht (00:00-06:00) in de langste periode waarvan vaststaat dat de auto niet laadt.
// Kwartieren met laden of onbekend laden vervallen, met een kwartier ervoor en erna: meters melden niet gelijk.
// Een korte rest van de nacht heeft een hoger laagste punt dan een hele nacht. Daarom wordt elke nacht vergeleken over
// dezelfde kwartieren van eerdere nachten, bij voorkeur op dezelfde weekdag; dat voorkomt een valse stijging.
// Een stijging telt pas als bijna de hele laatste week hoger ligt dan de vier weken ervoor.
// Drie bruikbare nachten zijn genoeg voor wie vaak 's nachts laadt, maar dan moeten ze alle drie hoger liggen.
const STANDBY=Object.freeze({minQuarters:8,minShare:2/3,chargingW:100,recentDays:7,recentMin:3,referenceDays:28,referenceMin:10,sameMin:3,riseW:35,weeks:8,shownNights:14,missingNights:5});
// De op een na laagste kwartierwaarde, zodat één meetfout niet telt.
const secondLow=values=>[...values].sort((a,b)=>a-b)[1];
// Langste aaneengesloten reeks kwartieren die aan de voorwaarde voldoet: [begin, einde).
function longestRun(n,free){
  let best=[0,0],start=0;
  for(let i=0;i<=n;i++)if(i===n||!free(i)){if(i-start>best[1]-best[0])best=[start,i];start=i+1;}
  return best;
}
// Per nacht: watts (null = telt niet mee, met reden) en slots = watt per kloktijd. subtract = praktijkruimte van het huis aftrekken.
// Ontbreekt de huismeting terwijl de zon onder is, dan is het huis net min laadpaal (zon is dan 0). Daar zit de praktijk altijd in,
// dus die gaat er bij een berekend kwartier altijd af. Berekende waarden worden niet als meting bewaard; `calculated` telt ze.
// calcOnly = alleen berekende kwartieren, zodat huis met en zonder praktijk nooit door elkaar loopt.
function standbyNights(history,now,{subtract,hasPractice,chargerConfigured,calcOnly=false}){
  const p=localParts(now),out=[],days=STANDBY.weeks*7,first=now-(days+1)*DAY;
  // Is de laadpaal ingesteld of ooit gemeten, dan is een ontbrekend kwartier onbekend laden, nooit 'niet laden'.
  const hasCharger=chargerConfigured||history.hourly('charger',first,now).length>0;
  for(let back=days-1;back>=0;back--){
    const from=zonedToUtc(p.year,p.month,p.day-back,0,0),to=zonedToUtc(p.year,p.month,p.day-back,6,0),n=(to-from)/QUARTER;
    if(to>now)continue;
    const house=history.quarters('house',from,to),charger=history.quarters('charger',from-QUARTER,to+QUARTER),practice=history.quarters('practice',from,to),net=history.quarters('net',from,to),solar=history.quarters('solar',from,to);
    // Ook het kwartier vlak voor en vlak na de nacht telt voor de marge; ligt dat nog in de toekomst, dan niet.
    const state=Array.from({length:n+2},(_,i)=>{const t=from+(i-1)*QUARTER;return charger.get(t)?.value>STANDBY.chargingW||history.chargerPeak(t,t+QUARTER)>STANDBY.chargingW?'charging':hasCharger&&!charger.has(t)&&t+QUARTER<=now?'unknown':'free';});
    const near=(i,test)=>test(state[i])||test(state[i+1])||test(state[i+2]);
    const [begin,end]=longestRun(n,i=>!near(i,s=>s!=='free')),notCharging=longestRun(n,i=>!near(i,s=>s==='charging'));
    const slots=new Map(),values=[];let noPractice=0,calculated=0,measured=0,noNet=0;
    for(let i=begin;i<end;i++){
      const t=from+i*QUARTER,h=house.get(t),own=h&&!calcOnly;
      if(h)measured++;
      if(!own){
        if(!net.has(t)||!charger.has(t)){noNet++;continue;}
        if(!sunIsDown(t)||!sunIsDown(t+QUARTER)||solar.get(t)?.value>0)continue;
      }
      const minus=own?subtract:hasPractice;
      if(minus&&!practice.has(t)){noPractice++;continue;}
      const watts=(own?h.value:net.get(t).value-charger.get(t).value)-(minus?practice.get(t).value:0);
      if(watts<0)continue;
      if(!own)calculated++;
      values.push(watts);
      // Nachten met een uur meer of minder (zomer- en wintertijd): vergelijken op kloktijd.
      const clock=n===24?i:(local=>local.hour*4+Math.floor(local.minute/15))(localParts(t));
      if(!slots.has(clock))slots.set(clock,watts);
    }
    const need=Math.max(STANDBY.minQuarters,Math.ceil((end-begin)*STANDBY.minShare));
    // 'Geen metingen' van de huissensor: minder dan een kwart van de tijd.
    const silent=(count,total)=>count<total/4;
    const reason=end-begin<STANDBY.minQuarters?(notCharging[1]-notCharging[0]<STANDBY.minQuarters?'charging':silent(house.size,n)?'house_net_missing':'charger_unknown')
      :values.length>=need?null:noPractice&&values.length+noPractice>=need?'practice_unknown':!silent(measured,end-begin)?'few_measurements':noNet>=(end-begin)/4?'house_net_missing':'house_missing';
    // Alleen een gat in de huissensor als een andere meter die nacht wel werkte; anders lag alles stil.
    const houseMissing=house.size<n/2&&Math.max(net.size,charger.size)>=n/2;
    out.push({back,date:dateKey(from),watts:reason?null:secondLow(values),reason,hours:(end-begin)/4,calculated:reason?0:calculated,houseMissing,slots});
  }
  return out;
}
const weekday=night=>new Date(night.date+'T12:00:00Z').getUTCDay(),weekend=day=>day===0||day===6;
// Verschil met één eerdere nacht over dezelfde kwartieren; te weinig gedeelde kwartieren is niet vergelijkbaar.
function sameSlotsRise(night,other){
  const shared=[...night.slots.keys()].filter(k=>other.slots.has(k));
  return shared.length<STANDBY.minQuarters?null:secondLow(shared.map(k=>night.slots.get(k)))-secondLow(shared.map(k=>other.slots.get(k)));
}
// Stijging van deze nacht tegenover dezelfde weekdag; zijn dat er te weinig, dan doordeweeks of weekend. Anders onbekend.
function nightRise(night,reference){
  const day=weekday(night),rows=reference.map(n=>({day:weekday(n),rise:sameSlotsRise(night,n)})).filter(r=>r.rise!==null);
  const same=rows.filter(r=>r.day===day),use=same.length>=STANDBY.sameMin?same:rows.filter(r=>weekend(r.day)===weekend(day));
  return use.length>=STANDBY.sameMin?Math.min(night.watts,median(use.map(r=>r.rise))):null;
}
// referenceW = wat voor deze zelfde nachten en kwartieren normaal is, dus niet het gemiddelde van alle nachten.
function standbyJudge(nights){
  const recent=nights.filter(n=>n.back<STANDBY.recentDays),reference=nights.filter(n=>n.back>=STANDBY.recentDays&&n.back<STANDBY.recentDays+STANDBY.referenceDays);
  const known=reference.length>=STANDBY.referenceMin,compared=known?recent.map(n=>({watts:n.watts,rise:nightRise(n,reference)})).filter(n=>n.rise!==null):[];
  const enough=compared.length>=STANDBY.recentMin,riseW=enough?median(compared.map(n=>n.rise)):null;
  const currentW=enough?median(compared.map(n=>n.watts)):recent.length>=STANDBY.recentMin?median(recent.map(n=>n.watts)):null;
  const base={currentW,referenceW:enough?currentW-riseW:null,recentNights:recent.length,referenceNights:reference.length};
  if(!known)return {status:'learning',...base};
  if(!enough)return {status:'insufficient',...base};
  const higher=compared.filter(n=>n.rise>=STANDBY.riseW/2).length;
  return {status:riseW>=STANDBY.riseW&&higher>=Math.max(STANDBY.recentMin,compared.length-1)?'rising':'normal',...base};
}
// houseDerived = er is geen huissensor: de huiswaarde is berekend en de praktijkruimte is er al vanaf.
// De praktijk gaat er alleen af als vaststaat dat de huissensor haar meetelt. Is dat onbekend ('unknown'), dan wordt de
// gemeten huiswaarde beoordeeld en zegt de melding dat de stijging ook in de praktijk kan zitten.
// Is dat onbekend en is er een kwartier berekend, dan telt voor alle nachten de berekening, zonder praktijk.
function standbyReport(history,now,{houseDerived=false,chargerConfigured=false,practiceConfigured=false}={}){
  const included=!houseDerived&&history.hourly('practice',now-28*DAY,now).length?practiceInHouse(history,now):false;
  const hasPractice=history.hourly('practice',now-(STANDBY.weeks*7+1)*DAY,now).length>0,options={subtract:included===true,hasPractice,chargerConfigured};
  let all=standbyNights(history,now,options);
  const filled=all.some(n=>n.calculated>0),calcOnly=included===null&&filled;
  if(calcOnly)all=standbyNights(history,now,{...options,calcOnly});
  // Net min laadpaal zonder enige praktijkmeting, terwijl er wel een praktijkmeter is ingesteld: dan kan de praktijk erin zitten.
  const nights=all.filter(n=>n.reason===null),result=standbyJudge(nights),practice=filled&&!hasPractice&&practiceConfigured?'unknown':houseDerived||included===true||calcOnly?'excluded':included===false?'not_subtracted':'unknown';
  const missing=houseDerived?0:all.filter(n=>n.back<STANDBY.recentDays&&n.houseMissing).length;
  const weeks=[];
  for(let w=STANDBY.weeks-1;w>=0;w--){
    const rows=nights.filter(n=>n.back>=w*7&&n.back<(w+1)*7);
    if(rows.length)weeks.push({from:rows[0].date,to:rows.at(-1).date,nights:rows.length,watts:median(rows.map(n=>n.watts))});
  }
  return {...result,practice,weeks,houseMissingNights:missing,houseSensorSilent:missing>=STANDBY.missingNights,nights:all.slice(-STANDBY.shownNights).map(({date,watts,reason,hours,calculated})=>({date,watts,reason,hours,calculated}))};
}
function analyzePatterns(history,powerW,now,options){
  return {anomalies:anomalies(history,powerW,now),solar:solarSurplus(history,now),practice:practiceReport(history,now),standby:standbyReport(history,now,options),houseProfile:profile(history,'house',now).map(h=>h.n>=3?h.median:null)};
}
module.exports={median,quantile,profile,practiceInHouse,anomalies,solarSurplus,dailyEnergy,practiceReport,standbyReport,analyzePatterns};
