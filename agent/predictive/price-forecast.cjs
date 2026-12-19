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
// ---- Aggregatie: tarieven (elke duur) -> volledige uren. Een uur telt alleen als het volledig gedekt is (anders ontbreekt het).
function hourly(slots){
  const by=new Map();
  for(const s of slots||[]){
    const start=Number(s.start),end=start+Number(s.durationMinutes)*60000,p=Number(s.priceEurKwh);
    if(![start,end,p].every(Number.isFinite)||end<=start)continue;
    for(let h=Math.floor(start/HOUR)*HOUR;h<end;h+=HOUR){
      const a=Math.max(start,h),b=Math.min(end,h+HOUR),w=Math.max(0,b-a);
      if(w<=0)continue;const r=by.get(h)||{w:0,sum:0};r.w+=w;r.sum+=p*w;by.set(h,r);
    }
  }
  return [...by].filter(([,r])=>r.w>=HOUR-1000).map(([t,r])=>({t,p:r.sum/r.w})).sort((x,y)=>x.t-y.t);
}
// ---- Profiel uit historie, UITSLUITEND vóór `asOf` (geen toekomstinformatie in het verleden).
function buildProfile(history,asOf,cfg=CONFIG){
  const cut=asOf-cfg.profileDays*DAY,rows=(history||[]).filter(r=>Number.isFinite(r.t)&&Number.isFinite(r.p)&&r.t+HOUR<=asOf&&r.t>=cut);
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
function forecast({known,history,now,drivers=null,driverHistory=null,config={}}){
  const cfg={...CONFIG,...config};
  if(!Number.isFinite(now))return {status:'uncertain',reason:'huidige tijd onbekend',hours:[]};
  const knownHours=hourly(known).filter(h=>h.t+HOUR>now);
  const profile=buildProfile(history,now,cfg);
  const sens=drivers&&drivers.reliable!==false&&driverHistory?fitSensitivity(driverHistory,profile,cfg):null;
  const notes=[];
  if(drivers&&drivers.reliable===false)notes.push('Weersverwachting niet betrouwbaar: niet meegenomen.');
  else if(drivers&&!sens)notes.push('Invloed van wind/zon niet aangetoond in de historie: niet meegenomen.');
  const lastKnown=knownHours.length?knownHours.at(-1).t+HOUR:Math.ceil(now/HOUR)*HOUR;
  const out=knownHours.map(h=>({start:h.t,price:h.p,low:h.p,high:h.p,kind:'known'}));
  const hz=horizonHours(profile,!!sens,cfg);
  if(!profile.ok)return {status:out.length?'known_only':'uncertain',reason:profile.reason,hours:out,notes,horizonHours:0,profile:{ok:false,days:profile.days}};
  const known0=new Set(knownHours.map(h=>h.t));
  for(let t=Math.max(lastKnown,Math.ceil(now/HOUR)*HOUR);t<now+hz*HOUR;t+=HOUR){
    if(known0.has(t))continue;
    const b=profile.table[dayType(t)+'|'+localParts(t).hour];
    if(!b)continue;                                  // onvoldoende data voor dit uur: gat, nooit invullen
    let price=b.median,adj=0;
    if(sens&&Number.isFinite(drivers.wind?.[t])){adj=sens.slope*(drivers.wind[t]-sens.mean);price+=adj;}
    const lead=(t-now)/DAY,widen=1+cfg.bandLeadGrowthPerDay*lead,spread=Math.max(0.005,(b.p75-b.p25)/2);
    out.push({start:t,price,low:price-spread*widen,high:price+spread*widen,kind:'forecast',basis:`mediaan ${dayType(t)==='weekday'?'werkdag':'weekend/feestdag'} uur ${localParts(t).hour} (n=${b.n})`,driverAdjustment:adj});
  }
  const fc=out.filter(h=>h.kind==='forecast').length;
  return {status:fc?'ok':(out.length?'known_only':'uncertain'),hours:out.sort((a,b)=>a.start-b.start),notes,horizonHours:hz,knownUntil:lastKnown,profile:{ok:true,days:profile.days},sensitivity:sens?{slope:sens.slope,r:sens.r,n:sens.n}:null,
    explanation:'Verwachting = mediaan van de afgelopen '+cfg.profileDays+' dagen voor hetzelfde dagtype en uur'+(sens?', gecorrigeerd voor de windverwachting':'')+'. Bekende prijzen gaan altijd voor.'};
}
module.exports={CONFIG,HOUR,hourly,dayType,holidays,easter,buildProfile,fitSensitivity,horizonHours,forecast,median,quantile};
