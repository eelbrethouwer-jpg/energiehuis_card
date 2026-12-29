'use strict';
// B1 · Price Forecast Engine. Eenvoudig en uitlegbaar: mediaanprofiel per dagtype (werkdag / weekend of feestdag) en uur uit EIGEN bekende prijshistorie,
// optioneel gecorrigeerd met een landelijke wind-/zonprognose als de gevoeligheid uit de historie is aangetoond. BEKENDE PRIJZEN HEBBEN ALTIJD VOORRANG.
// Geen netwerk, geen opslag, geen servicecalls. Alle tijden in ms (UTC); lokale kalender via ../energy/time.cjs (Europe/Amsterdam, 23/24/25-uursdagen).
const {localParts,dateKey}=require('../energy/time.cjs');
const HOUR=3600e3,DAY=24*HOUR;
const CONFIG=Object.freeze({minHistoryDays:7,profileDays:28,maxHorizonHours:120,bandLeadGrowthPerDay:0.15,minDriverPairs:14*24,minDriverCorrelation:0.3,minBucketSamples:3});
const median=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null;};
const quantile=(a,q)=>{const s=[...a].sort((x,y)=>x-y);if(!s.length)return null;const i=(s.length-1)*q,lo=Math.floor(i),hi=Math.ceil(i);return s[lo]+(s[hi]-s[lo])*(i-lo);};
// ---- Nederlandse feestdagen (Pasen via Meeus/Jones/Butcher). Bevrijdingsdag (5 mei) telt hier niet mee: geen algemene vrije dag.
function easter(year){const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;return Date.UTC(year,month-1,day);}
function holidays(year){
  const e=easter(year),d=n=>new Date(e+n*DAY).toISOString().slice(0,10),king=new Date(Date.UTC(year,3,27)).getUTCDay()===0?26:27;
  return new Set([`${year}-01-01`,d(-2),d(0),d(1),`${year}-04-${king}`,d(39),d(49),d(50),`${year}-12-25`,`${year}-12-26`]);
}
// 'weekday' | 'offday' (weekend of feestdag), op de LOKALE datum.
function dayType(ms){
  const p=localParts(ms),dow=new Date(Date.UTC(p.year,p.month-1,p.day)).getUTCDay();
  return dow===0||dow===6||holidays(p.year).has(dateKey(ms))?'offday':'weekday';
}
// ---- Strikte invoer. null, '', [], true, 'abc' en NaN zijn GEEN getal (Number(null) en Number('') zijn 0: dat zou een gratis prijs of tijdstip 0 verzinnen). Een echte 0 en negatieve prijzen blijven geldig.
const num=v=>typeof v==='number'?(Number.isFinite(v)?v:null):(typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null);
const PRICE_TOLERANCE=0.0005;
// ---- Normalisatie: ongeldige vakken weg, dubbele en overlappende vakken tot ONE prijs per tijdsegment. Bekende (kind 'known') gaan voor verwachte vakken; tegenstrijdige bekende prijzen
// voor hetzelfde tijdsegment zijn geen bevestigde prijs (segment vervalt, `conflicts` telt ze). Resultaat: niet-overlappende segmenten, gesorteerd.
function normalize(slots){
  const items=[];let rejected=0;
  for(const s of slots||[]){
    const start=num(s&&s.start),minutes=num(s&&s.durationMinutes),price=num(s&&s.priceEurKwh);
    if(start===null||minutes===null||price===null||minutes<=0||minutes>24*60){rejected++;continue;}
    items.push({s:start,e:start+minutes*60000,p:price,kind:s.kind==='forecast'?'forecast':'known',src:s});
  }
  const cuts=[...new Set(items.flatMap(i=>[i.s,i.e]))].sort((a,b)=>a-b),segments=[];let conflicts=0;
  for(let k=0;k+1<cuts.length;k++){
    const a=cuts[k],b=cuts[k+1],cover=items.filter(i=>i.s<=a&&i.e>=b);
    if(!cover.length)continue;
    const known=cover.filter(i=>i.kind==='known'),use=known.length?known:cover,prices=use.map(i=>i.p);
    if(Math.max(...prices)-Math.min(...prices)>PRICE_TOLERANCE){conflicts++;continue;}
    segments.push({start:a,durationMinutes:(b-a)/60000,priceEurKwh:prices[0],kind:use[0].kind});
  }
  return {segments,conflicts,rejected};
}
// ---- Aggregatie: tarieven (elke duur) -> volledige uren. Een uur telt als `known` alleen als het volledig gedekt is; gedeeltelijk bekende uren staan in forecast().hours als `partial`.
function hourly(slots){
  const by=new Map();
  for(const s of normalize(slots).segments){
    const start=s.start,end=start+s.durationMinutes*60000;
    for(let h=Math.floor(start/HOUR)*HOUR;h<end;h+=HOUR){
      const a=Math.max(start,h),b=Math.min(end,h+HOUR),w=Math.max(0,b-a);
      if(w<=0)continue;const r=by.get(h)||{w:0,sum:0};r.w+=w;r.sum+=s.priceEurKwh*w;by.set(h,r);
    }
  }
  return [...by].filter(([,r])=>r.w>=HOUR-1000).map(([t,r])=>({t,p:r.sum/r.w})).sort((x,y)=>x.t-y.t);
}
// Per uur: hoeveel minuten bevestigd en tegen welke gemiddelde prijs (voor gedeeltelijk bekende uren).
function coverage(segments){
  const by=new Map();
  for(const s of segments){const end=s.start+s.durationMinutes*60000;for(let h=Math.floor(s.start/HOUR)*HOUR;h<end;h+=HOUR){const w=Math.min(end,h+HOUR)-Math.max(s.start,h);if(w<=0)continue;const r=by.get(h)||{w:0,sum:0};r.w+=w;r.sum+=s.priceEurKwh*w;by.set(h,r);}}
  return by;
}
// ---- Profiel uit historie, UITSLUITEND vóór `asOf` (geen toekomstinformatie in het verleden).
function buildProfile(history,asOf,cfg=CONFIG){
  const cut=asOf-cfg.profileDays*DAY,rows=(history||[]).map(r=>({t:num(r&&r.t),p:num(r&&r.p)})).filter(r=>r.t!==null&&r.p!==null&&r.t+HOUR<=asOf&&r.t>=cut);
  const days=new Set(rows.map(r=>dateKey(r.t)));
  if(days.size<cfg.minHistoryDays)return {ok:false,days:days.size,reason:`minder dan ${cfg.minHistoryDays} dagen prijshistorie`};
  const buckets=new Map();
  for(const r of rows){const k=dayType(r.t)+'|'+localParts(r.t).hour;(buckets.get(k)||buckets.set(k,[]).get(k)).push(r.p);}
  const table={};
  for(const [k,v] of buckets)if(v.length>=cfg.minBucketSamples)table[k]={median:median(v),p25:quantile(v,0.25),p75:quantile(v,0.75),n:v.length};
  return {ok:true,days:days.size,table,asOf};
}
// ---- Gevoeligheid voor een bestuurder (wind/zon): lineair op het residu t.o.v. het profiel, alleen bij voldoende gekoppelde uren en correlatie.
// pairs: [{t,p,driver}] uit het verleden (driver = prognose die toen beschikbaar was). Geeft null als niet aangetoond.
function fitSensitivity(pairs,profile,cfg=CONFIG){
  if(!profile?.ok)return null;
  const xs=[],ys=[];
  for(const r of pairs||[]){if(r.t+HOUR>profile.asOf||![r.p,r.driver].every(Number.isFinite))continue;const b=profile.table[dayType(r.t)+'|'+localParts(r.t).hour];if(b){xs.push(r.driver);ys.push(r.p-b.median);}}
  if(xs.length<cfg.minDriverPairs)return null;
  const mx=xs.reduce((s,v)=>s+v,0)/xs.length,my=ys.reduce((s,v)=>s+v,0)/ys.length;
  let sxx=0,sxy=0,syy=0;for(let i=0;i<xs.length;i++){sxx+=(xs[i]-mx)**2;sxy+=(xs[i]-mx)*(ys[i]-my);syy+=(ys[i]-my)**2;}
  if(sxx<=0||syy<=0)return null;
  const r=sxy/Math.sqrt(sxx*syy);
  return Math.abs(r)>=cfg.minDriverCorrelation?{slope:sxy/sxx,mean:mx,r,n:xs.length}:null;
}
// ---- Horizon: hoe ver voorbij de bekende prijzen mag een verwachting gaan.
function horizonHours(profile,driverUsed,cfg=CONFIG){
  if(!profile?.ok)return 0;
  const byHistory=profile.days>=28?cfg.maxHorizonHours:profile.days>=14?72:48;
  return driverUsed?byHistory:Math.min(byHistory,48);       // zonder aangetoonde weerinvloed nooit verder dan 48 uur
}
// ---- Hoofdfunctie. known: tariefvakken {start,durationMinutes,priceEurKwh} (bevestigd). drivers: {wind:{[hourStartMs]:waarde}, reliable:bool}.
// Uitkomst: `segments` (bevestigde vakken kind 'known' + verwachte vakken kind 'forecast', nooit overlappend), `hours` (weergave) en herkomst `generatedAt`/`asOf`.
function forecast({known,history,now,drivers=null,driverHistory=null,learned=null,config={}}){
  const cfg={...CONFIG,...config};
  if(!Number.isFinite(now))return {status:'uncertain',reason:'huidige tijd onbekend',hours:[],segments:[],generatedAt:null,asOf:null};
  const prov={generatedAt:now,asOf:now};
  const norm=normalize(known),knownSegs=norm.segments.filter(s=>s.start+s.durationMinutes*60000>now);
  const knownHours=hourly(known).filter(h=>h.t+HOUR>now),cov=coverage(knownSegs);
  const profile=buildProfile(history,now,cfg);
  const sens=drivers&&drivers.reliable!==false&&driverHistory?fitSensitivity(driverHistory,profile,cfg):null;
  const notes=[];if(norm.conflicts)notes.push(`${norm.conflicts} tegenstrijdig(e) tariefsegment(en) als onbekend behandeld.`);
  if(drivers&&drivers.reliable===false)notes.push('Weersverwachting niet betrouwbaar: niet meegenomen.');
  else if(drivers&&!sens)notes.push('Invloed van wind/zon niet aangetoond in de historie: niet meegenomen.');
  const knownEnd=knownSegs.length?Math.max(...knownSegs.map(s=>s.start+s.durationMinutes*60000)):Math.ceil(now/HOUR)*HOUR;
  const full=new Set(knownHours.map(h=>h.t));
  const out=knownHours.map(h=>({start:h.t,price:h.p,low:h.p,high:h.p,kind:'known'}));
  for(const [h,r] of cov)if(!full.has(h)&&h+HOUR>now)out.push({start:h,kind:'partial',knownMinutes:r.w/60000,knownPrice:r.sum/r.w,unknownMinutes:60-r.w/60000});
  const segments=knownSegs.map(s=>({...s,kind:'known',price:s.priceEurKwh,low:s.priceEurKwh,high:s.priceEurKwh}));
  const hz=horizonHours(profile,!!sens||learned?.method==='weer',cfg);
  if(!profile.ok)return {status:out.length?'known_only':'uncertain',reason:profile.reason,hours:out.sort((a,b)=>a.start-b.start),segments,notes,horizonHours:0,knownUntil:knownEnd,profile:{ok:false,days:profile.days},...prov};
  const from=knownEnd<now?Math.ceil(now/HOUR)*HOUR:knownEnd;     // een verlopen bekende reeks wordt niet aangevuld met 'bekend'
  for(let t=from;t<now+hz*HOUR;){
    const hourStart=Math.floor(t/HOUR)*HOUR,next=hourStart+HOUR,b=profile.table[dayType(hourStart)+'|'+localParts(hourStart).hour];
    // Geleerde methode (price-learning.cjs). Zonder weer voor dat uur geldt binnen 48 uur het gewone profiel; daarna blijft het een gat.
    const lp=learned?learned.predict(hourStart):null,useLearned=Number.isFinite(lp);
    if(b&&(!learned||useLearned||hourStart<now+48*HOUR)){
      let price=useLearned?lp:b.median,adj=useLearned?lp-b.median:0;
      if(!useLearned&&sens&&Number.isFinite(drivers.wind?.[hourStart])){adj=sens.slope*(drivers.wind[hourStart]-sens.mean);price+=adj;}
      const lead=(hourStart-now)/DAY,widen=1+cfg.bandLeadGrowthPerDay*Math.max(0,lead),spread=Math.max(0.005,(b.p75-b.p25)/2,Number.isFinite(learned?.halfWidth)?learned.halfWidth:0),minutes=(next-t)/60000;
      const row={start:t,durationMinutes:minutes,priceEurKwh:price,price,low:price-spread*widen,high:price+spread*widen,kind:'forecast',driverAdjustment:adj};
      segments.push(row);
      if(t===hourStart)out.push({start:hourStart,price,low:row.low,high:row.high,kind:'forecast',basis:`mediaan ${dayType(hourStart)==='weekday'?'werkdag':'weekend/feestdag'} uur ${localParts(hourStart).hour} (n=${b.n})`,driverAdjustment:adj});
      else{const p=out.find(x=>x.start===hourStart&&x.kind==='partial');if(p){p.forecastRemainderPrice=price;p.forecastRemainderMinutes=minutes;}}
    }
    t=next;                                         // onvoldoende data voor dit uur: gat, nooit invullen
  }
  const fc=segments.filter(s=>s.kind==='forecast').length;
  return {status:fc?'ok':(out.length?'known_only':'uncertain'),hours:out.sort((a,b)=>a.start-b.start),segments:segments.sort((a,b)=>a.start-b.start),notes,horizonHours:hz,knownUntil:knownEnd,profile:{ok:true,days:profile.days},sensitivity:sens?{slope:sens.slope,r:sens.r,n:sens.n}:null,
    explanation:'Verwachting = mediaan van de afgelopen '+cfg.profileDays+' dagen voor hetzelfde dagtype en uur'+(sens?', gecorrigeerd voor de windverwachting':'')+(learned&&learned.method!=='profiel'?', bijgesteld met '+(learned.method==='weer'?'de verwachte wind en zon en ':'')+'het prijsniveau van de laatste twee dagen':'')+'. Bekende prijzen gaan altijd voor.',method:learned?.method||'profiel',...prov};
}
module.exports={CONFIG,HOUR,num,normalize,coverage,hourly,dayType,holidays,easter,buildProfile,fitSensitivity,horizonHours,forecast,median,quantile};
