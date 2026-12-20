'use strict';
// B2 · Predictive Charging Advisor. ALLEEN ADVIES: de uitkomst is data, er wordt niets uitgevoerd of aangestuurd (geen HA, geen servicecalls, geen opslag).
// Uitkomsten: NOW_OR_KNOWN_WINDOW | WAIT_AND_RECHECK | UNCERTAIN | NO_CHARGE_NEEDED.
// Wachten alleen als de verwachte besparing ook in het PESSIMISTISCHE scenario (bovenkant van de bandbreedte) groter is dan de drempel, er nog tijd is voor een herbeoordeling vóór het
// laatste veilige laadstartmoment en het maximale aantal keren wachten niet is bereikt. De vergelijking is altijd met de beste reeds BEKENDE, haalbare sessie, niet met de huidige prijs.
const {normalize,num}=require('./price-forecast.cjs');
const HOUR=3600e3,MIN=60e3,DAY=24*HOUR;
const DEFAULTS=Object.freeze({marginMin:60,minSavingEur:1,maxWaits:6,recheckMin:60,sessionKwh:[30,40]});
const fin=v=>typeof v==='number'&&Number.isFinite(v);
// nextKnownPriceAt telt alleen als het een echt, toekomstig en aannemelijk tijdstip is (binnen 7 dagen); een verstreken of ongeldige waarde is genegeerd.
const validNext=(n,now)=>fin(n)&&n>now&&n<=now+7*DAY?n:null;
// Goedkoopste haalbare sessie binnen [from,to] met `kw` aan netvermogen en `kwh` netenergie. Kosten op de werkelijke tariefvakken (kwartieren of uren).
function cheapest(slots,kwh,kw,from,to){
  // Eerst normaliseren: ongeldige prijzen/tijden weg en dubbele of overlappende vakken tot een prijs per tijdsegment (tegenstrijdig = onbekend). Nooit dubbel vermogen of dubbele kosten.
  const s=normalize(slots).segments.map(x=>{const a=Math.max(x.start,from),b=Math.min(x.start+x.durationMinutes*MIN,to);return {start:a,end:b,price:x.priceEurKwh,kind:x.kind};})
    .filter(x=>x.end-x.start>=MIN);
  const order=[...s].sort((a,b)=>a.price-b.price||a.start-b.start);
  let left=kwh,cost=0;const used=[];
  for(const x of order){
    if(left<=1e-9)break;
    const cap=kw*(x.end-x.start)/HOUR,take=Math.min(left,cap);
    used.push({start:x.start,end:x.start+take/kw*HOUR,kwh:take,price:x.price,kind:x.kind});left-=take;cost+=take*x.price;
  }
  return {feasible:left<=1e-9,shortfallKwh:Math.max(0,left),costEur:cost,blocks:merge(used)};
}
function merge(used){
  const out=[];
  for(const u of used.sort((a,b)=>a.start-b.start)){
    const last=out.at(-1);
    if(last&&Math.abs(last.end-u.start)<1000&&last.kind===u.kind){last.end=u.end;last.kwh+=u.kwh;last.costEur+=u.kwh*u.price;}
    else out.push({start:u.start,end:u.end,kwh:u.kwh,costEur:u.kwh*u.price,kind:u.kind});
  }
  return out.map(b=>({...b,start:new Date(b.start).toISOString(),end:new Date(b.end).toISOString()}));
}
const iso=ms=>new Date(ms).toISOString();
const result=(outcome,reason,extra={})=>({outcome,reason,automaticAction:false,advisoryOnly:true,...extra});

// vehicle: {usable:boolean, neededGridKwh:number|null, reason?}. known: tariefvakken {start,durationMinutes,priceEurKwh}.
// forecast: uitkomst van price-forecast.forecast() (alleen kind==='forecast' wordt gebruikt). nextKnownPriceAt: wanneer nieuwe bevestigde prijzen worden verwacht (optioneel).
function adviseInner({now,departAt,vehicle,maxChargeKw,known,forecast=null,nextKnownPriceAt=null,settings={}}){
  const nextAt=validNext(nextKnownPriceAt,now),cfg={...DEFAULTS,...settings},waitCount=Number(settings.waitCount)||0;
  if(!fin(now))return result('UNCERTAIN','Huidige tijd onbekend.',{reasonCode:'time_unknown'});
  if(!vehicle||!vehicle.usable||!fin(vehicle.neededGridKwh)||vehicle.neededGridKwh<0)return result('UNCERTAIN','Laadbehoefte onbekend: voertuiggegevens niet actueel of betrouwbaar genoeg en geen handmatige waarde. '+(vehicle?.reason||''),{reasonCode:'need_unknown'});
  if(!fin(maxChargeKw)||maxChargeKw<=0)return result('UNCERTAIN','Beschikbaar laadvermogen onbekend; wordt niet geraden.',{reasonCode:'power_unknown'});
  if(!fin(departAt)||departAt<=now)return result('UNCERTAIN','Vertrektijd onbekend of verstreken.',{reasonCode:'departure_unknown'});
  const need=vehicle.neededGridKwh;
  if(need<=0.05)return result('NO_CHARGE_NEEDED','Het laaddoel is al bereikt.',{neededGridKwh:need});
  const windowEnd=departAt-cfg.marginMin*MIN,chargeMs=need/maxChargeKw*HOUR,latestStart=windowEnd-chargeMs;
  const base={neededGridKwh:need,chargeHours:chargeMs/HOUR,latestSafeStart:iso(latestStart),departAt:iso(departAt),marginMin:cfg.marginMin};
  const best=cheapest(known,need,maxChargeKw,now,windowEnd);
  const perSession=Object.fromEntries((cfg.sessionKwh||[]).map(k=>{const r=cheapest(known,k,maxChargeKw,now,windowEnd);return [String(k),r.feasible?{costEur:r.costEur,avgEurKwh:r.costEur/k}:null];}));
  const knownUntil=normalize(known).segments.reduce((m,s)=>Math.max(m,s.start+s.durationMinutes*MIN),0);
  // Te weinig tijd: nooit wachten. Direct laden (bestaand gedrag); kosten alleen als bekend.
  if(latestStart<=now)return result('NOW_OR_KNOWN_WINDOW',now+chargeMs>departAt?'Te weinig tijd om het doel te halen: laad nu zo snel mogelijk.':'Laatste veilige laadstart is bereikt: nu laden.',
    {...base,timeCritical:true,shortfall:now+chargeMs>departAt,bestKnown:best.feasible?best:null,perSession});
  const recheckMs=cfg.recheckMin*MIN;
  const recheckAt=Math.max(now+MIN,Math.min(now+recheckMs,latestStart-MIN,...(nextAt!==null?[nextAt]:[])));
  const canWait=waitCount<cfg.maxWaits&&latestStart-now>=recheckMs;
  if(!known||!known.length||knownUntil<=now)return result('UNCERTAIN','Geen bekende prijzen: geen uitsteladvies.',{...base,perSession,reasonCode:'prices_missing'});
  // Bekende prijzen dekken de laadduur nog niet (bv. morgen nog niet gepubliceerd): wachten op bevestigde prijzen, niet op een voorspelling.
  if(!best.feasible){
    if(canWait&&nextAt!==null&&nextAt<=latestStart-MIN)return result('WAIT_AND_RECHECK','Bekende prijzen dekken de laadduur niet; wacht op nieuwe bevestigde prijzen.',{...base,recheckAt:iso(recheckAt),basis:'known_prices_pending',perSession});
    return result('NOW_OR_KNOWN_WINDOW','Bekende prijzen dekken de laadduur niet en er is geen tijd om te wachten: laad op de beste bekende momenten.',{...base,bestKnown:null,perSession});
  }
  const knownCover=knownUntil>=windowEnd;
  const noWait=(why)=>result('NOW_OR_KNOWN_WINDOW',why,{...base,bestKnown:best,perSession,waitCount});
  if(knownCover)return noWait('Alle prijzen tot het vertrek zijn bekend: laad in het beste bekende venster.');
  if(!canWait)return noWait(waitCount>=cfg.maxWaits?'Maximaal aantal keren wachten bereikt: laad in het beste bekende venster.':'Te weinig tijd voor een herbeoordeling: laad in het beste bekende venster.');
  if(!forecast||forecast.status!=='ok')return noWait('Geen betrouwbare prijsverwachting: laad in het beste bekende venster (bestaand gedrag).');
  // Scenario "wachten": uren vóór de herbeoordeling vervallen; verwachte uren komen erbij (alleen voorbij de bekende prijzen).
  // Verwachte vakken: bij voorkeur `segments` (ook het resterende deel van een gedeeltelijk bekend uur), anders de uren. Alleen voorbij de bekende prijzen.
  const fcRows=Array.isArray(forecast.segments)&&forecast.segments.length?forecast.segments.filter(s=>s.kind==='forecast').map(s=>({start:s.start,durationMinutes:s.durationMinutes,price:s.price,high:s.high})):(forecast.hours||[]).filter(h=>h.kind==='forecast').map(h=>({start:h.start,durationMinutes:60,price:h.price,high:h.high}));
  const fc=fcRows.filter(h=>h.start>=knownUntil-1000&&fin(h.price)&&fin(h.high));
  const mk=(field)=>[...normalize(known).segments.filter(s=>s.start+s.durationMinutes*MIN>recheckAt),...fc.map(h=>({start:h.start,durationMinutes:h.durationMinutes,priceEurKwh:h[field],kind:'forecast'}))];
  const exp=cheapest(mk('price'),need,maxChargeKw,recheckAt,windowEnd),pess=cheapest(mk('high'),need,maxChargeKw,recheckAt,windowEnd);
  if(!exp.feasible||!pess.feasible)return noWait('De verwachting dekt de laadduur niet: laad in het beste bekende venster.');
  const savingExpected=best.costEur-exp.costEur,savingPessimistic=best.costEur-pess.costEur;
  const detail={...base,bestKnown:best,perSession,predicted:{expectedCostEur:exp.costEur,pessimisticCostEur:pess.costEur,expectedSavingEur:savingExpected,pessimisticSavingEur:savingPessimistic,blocks:exp.blocks,uncertain:true,
    explanation:forecast.explanation,horizonHours:forecast.horizonHours},waitCount};
  if(savingPessimistic>=cfg.minSavingEur)return result('WAIT_AND_RECHECK',`Wachten kan voordeliger zijn: verwachte besparing € ${savingExpected.toFixed(2)} (minimaal € ${savingPessimistic.toFixed(2)}). Beoordeel opnieuw om ${iso(recheckAt)}.`,{...detail,recheckAt:iso(recheckAt),basis:'forecast'});
  return noWait(`Verwachte besparing te onzeker of te klein (verwacht € ${savingExpected.toFixed(2)}, pessimistisch € ${savingPessimistic.toFixed(2)}, drempel € ${cfg.minSavingEur.toFixed(2)}): laad in het beste bekende venster.`);
}
// Sessies van vaste omvang (bv. 30 en 40 kWh) op de bekende prijzen, ONAFHANKELIJK van de voertuiggegevens. Drie uitkomsten:
//  feasible = haalbaar met kosten; infeasible = aantoonbaar niet haalbaar (te weinig tijd of vermogen); not_assessable = er ontbreekt informatie (prijzen, vermogen, vertrektijd): GEEN oordeel.
function planSessions({now,departAt,maxChargeKw,known,sessionKwh=[30,40],marginMin=DEFAULTS.marginMin,priceProblems=[]}){
  const out={},na=(kwh,reason,code)=>({kwh,status:'not_assessable',reason,reasonCode:code});
  for(const kwh of sessionKwh){
    if(!fin(now)||!fin(departAt)||departAt<=now){out[kwh]=na(kwh,'Vertrektijd onbekend of verstreken.','departure_unknown');continue;}
    if(!fin(maxChargeKw)||maxChargeKw<=0){out[kwh]=na(kwh,'Beschikbaar laadvermogen onbekend; wordt niet geraden.','power_unknown');continue;}
    const end=departAt-marginMin*MIN,chargeMs=kwh/maxChargeKw*HOUR;
    if(end-now<chargeMs){out[kwh]={kwh,status:'infeasible',reasonCode:'too_little_time',reason:`Onhaalbaar: laden duurt ${(chargeMs/HOUR).toFixed(1).replace('.',',')} uur, beschikbaar zijn ${Math.max(0,(end-now)/HOUR).toFixed(1).replace('.',',')} uur (tot vertrek minus ${marginMin} min marge).`,chargeHours:chargeMs/HOUR};continue;}
    const segs=normalize(known).segments.filter(s=>s.start+s.durationMinutes*MIN>now);
    const until=segs.reduce((m,s)=>Math.max(m,s.start+s.durationMinutes*MIN),0);
    if(!segs.length){const why=priceProblems.length?priceProblems[0].uitleg:'Geen bekende toekomstige prijzen.';out[kwh]=na(kwh,'Niet te beoordelen: '+why,'prices_missing');continue;}
    const best=cheapest(known,kwh,maxChargeKw,now,end);
    if(best.feasible){out[kwh]={kwh,status:'feasible',costEur:best.costEur,avgEurKwh:best.costEur/kwh,blocks:best.blocks,chargeHours:chargeMs/HOUR,latestStart:iso(end-chargeMs),pricesKnownUntil:iso(until),
      complete:until>=end,note:until>=end?null:'Bekende prijzen lopen tot '+iso(until)+'; later kan het nog goedkoper worden.'};continue;}
    out[kwh]=until<end?na(kwh,'Niet te beoordelen: bekende prijzen lopen maar tot '+iso(until)+'; voor de volledige laadduur tot vertrek ontbreken prijzen.','prices_incomplete'):{kwh,status:'infeasible',reasonCode:'insufficient_capacity',reason:'Onhaalbaar: binnen de bekende prijzen en het laadvermogen is deze sessie niet te laden.',shortfallKwh:best.shortfallKwh};
  }
  return out;
}
// Herkomst: elk advies draagt het beslismoment (`asOf`), zodat een beslisrecord de tijdsprovenance kan controleren.
function advise(input){const i=input||{},r=adviseInner(i),sk=i.settings&&i.settings.sessionKwh||DEFAULTS.sessionKwh;
  const sessions=planSessions({now:i.now,departAt:i.departAt,maxChargeKw:i.maxChargeKw,known:i.known,sessionKwh:sk,marginMin:(i.settings&&i.settings.marginMin)??DEFAULTS.marginMin,priceProblems:i.priceProblems||[]});
  return {...r,sessions,asOf:fin(i.now)?i.now:null};}
module.exports={DEFAULTS,cheapest,planSessions,advise};
