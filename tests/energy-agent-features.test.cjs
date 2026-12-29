'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {nextLocalTime,zonedToUtc,dateKey}=require('../agent/energy/time.cjs');
const {entries,priceSlots}=require('../agent/energy/prices.cjs');
const {History,historyFile,HOUR}=require('../agent/energy/history.cjs');
const {profile,anomalies,solarSurplus,practiceReport}=require('../agent/energy/patterns.cjs');
const {planSessions}=require('../agent/energy/charging.cjs');
const {historyForecast,trackAccuracy}=require('../agent/energy/forecast.cjs');
const {evaluateDue}=require('../agent/energy/evaluation.cjs');
const {quarterValues}=require('../agent/energy/backfill.cjs');
const {adviceFrom,savingsSummary}=require('../agent/intelligence.cjs');
const {JsonStore,EnergyAgent,validateConfig,finite,HomeAssistantReader}=require('../agent/lib.cjs');

const DAY=86400000,iso=ms=>new Date(ms).toISOString();
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'agent-feat-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true});
const now=Date.parse('2026-12-12T12:00:00Z');
const memory=()=>new History(null);
const hourRange=(from,to,fn)=>{for(let t=from;t<to;t+=HOUR)fn(t);};
const fill=(history,channel,t,value)=>{for(let q=0;q<4;q++)history.setQuarter(channel,t+q*900000,value);};

test('next departure is correct across both DST changes and month ends',()=>{
  // Zomertijd eindigt 25-10-2026, begint 28-03-2027.
  assert.equal(iso(nextLocalTime(Date.parse('2026-10-24T20:00:00Z'),'07:00')),'2026-10-25T06:00:00.000Z');
  assert.equal(iso(nextLocalTime(Date.parse('2027-03-27T20:00:00Z'),'07:00')),'2027-03-28T05:00:00.000Z');
  assert.equal(iso(nextLocalTime(Date.parse('2026-12-31T22:30:00Z'),'07:00')),'2027-01-01T06:00:00.000Z');
  // Niet-bestaande 02:30 schuift door, dubbele 02:30 neemt de eerste.
  assert.equal(iso(zonedToUtc(2027,3,28,2,30)),'2027-03-28T01:30:00.000Z');
  assert.equal(iso(zonedToUtc(2026,10,25,2,30)),'2026-10-25T00:30:00.000Z');
  assert.equal(dateKey(Date.parse('2026-12-12T23:30:00Z')),'2026-12-13');
  assert.throws(()=>nextLocalTime(now,'25:00'),/HH:MM/);
});
test('price attribute parsing matches the card exactly',()=>{
  const bundle=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
  const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,Intl,window:{customCards:[],navigator:{onLine:true},addEventListener(){}},customElements:{get(){},define(){}},HTMLElement:class{}};
  vm.runInNewContext(bundle+'\n;globalThis.x=ehQtForecastEntries;',ctx);
  for(const entity of [
    {attributes:{unit_of_measurement:'€/kWh',forecast:[{start_date:'2026-12-12T12:00:00Z',price_tax_included:0.21},{datetime:'2026-12-12T13:00:00Z',price:{value:'0.30'}}]}},
    {attributes:{unit_of_measurement:'€/MWh',raw_today:[{start:'2026-12-12T12:00:00Z',value:210}],raw_tomorrow:[{start:'2026-12-13T12:00:00Z',value:'unavailable'}]}},
    {attributes:{unit_of_measurement:'ct/kWh',prices:[{from:'2026-12-12T12:00:00Z',amount:25},{from:'bad',amount:3},{from:'2026-12-12T13:00:00Z',amount:99999}]}}
  ])assert.deepEqual(entries(entity),JSON.parse(JSON.stringify(ctx.x({states:{p:entity}},'p'))));
});
const priceEntity=(start,prices,step=HOUR)=>({state:String(prices[0]),last_updated:iso(start),attributes:{unit_of_measurement:'€/kWh',forecast:prices.map((p,i)=>({start:iso(start+i*step),price:p}))}});
test('price slots keep gaps, clip the running slot and need at least two points',()=>{
  const slots=priceSlots(priceEntity(now-1800000,[0.2,0.3,0.1]),now);
  assert.equal(slots[0].durationMinutes,30);assert.equal(slots.length,3);
  assert.deepEqual(priceSlots(priceEntity(now,[0.2]),now),[]);
  assert.deepEqual(priceSlots(undefined,now),[]);
});
const settings={enabled:true,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:8,efficiency:0.9,exportValueEurKwh:null};
test('full 30 and 40 kWh sessions choose the cheapest known hours before departure',()=>{
  const prices=Array.from({length:30},(_,i)=>i>=12&&i<20?0.10:0.35);
  const plan=planSessions({priceEntity:priceEntity(now,prices),settings,now});
  assert.equal(plan.status,'ready');assert.equal(plan.completeHorizon,true);
  const [small,large]=plan.sessions;
  assert.ok(Math.abs(small.blocks.reduce((s,b)=>s+b.kwh,0)-30)<1e-6);
  assert.ok(Math.abs(small.costEur-30/0.9*0.10)<1e-6);
  assert.ok(Math.abs(small.savingEur-(small.directCostEur-small.costEur))<1e-9&&small.savingEur>0);
  assert.ok(large.costEur>small.costEur);
  for(const b of large.blocks)assert.ok(Date.parse(b.end)<=Date.parse(plan.departAt));
});
test('planning refuses to guess: disabled, no power limit, no prices, short horizon',()=>{
  assert.equal(planSessions({settings:{...settings,enabled:false},now}).status,'disabled');
  assert.equal(planSessions({settings:{...settings,maxChargeKw:null},now}).status,'not_configured');
  assert.equal(planSessions({priceEntity:{attributes:{}},settings,now}).status,'no_prices');
  const short=planSessions({priceEntity:priceEntity(now,[0.2,0.2,0.2]),settings,now});
  assert.equal(short.completeHorizon,false);assert.equal(short.sessions[0].feasible,false);assert.ok(short.sessions[0].shortfallKwh>0);
});
test('solar is only counted when an export value is configured',()=>{
  const solar={hours:Array.from({length:24},()=>({surplusW:4000}))},entity=priceEntity(now,Array(30).fill(0.3));
  assert.equal(planSessions({priceEntity:entity,settings,solar,now}).sessions[0].solarKwh,0);
  const withValue=planSessions({priceEntity:entity,settings:{...settings,exportValueEurKwh:0.05},solar,now}).sessions[0];
  assert.ok(withValue.solarKwh>0&&withValue.costEur<30/0.9*0.3);
});
test('charge plans are compared on departure, cheap hours and solar surplus',()=>{
  const prices=Array.from({length:30},(_,i)=>i>=12&&i<20?0.10:0.35),entity=priceEntity(now,prices);
  // Zon alleen in de twee uren na de start (lokale uren verschillen per tijdzone niet van het aantal).
  const {localParts}=require('../agent/energy/time.cjs');
  const sunny=[localParts(now+HOUR).hour,localParts(now+2*HOUR).hour];
  const solar={hours:Array.from({length:24},(_,h)=>({surplusW:sunny.includes(h)?4000:0}))};
  const session=planSessions({priceEntity:entity,settings:{...settings,exportValueEurKwh:0.05},solar,now}).sessions[0];
  const by=Object.fromEntries(session.comparison.map(p=>[p.key,p]));
  assert.deepEqual(Object.keys(by),['direct','cheapest','solar','combined']);
  assert.equal(by.direct.savingEur,0);
  assert.ok(by.cheapest.costEur<by.direct.costEur&&by.direct.marginMinutes>by.cheapest.marginMinutes);
  assert.ok(by.solar.solarKwh>by.direct.solarKwh-1e-9&&by.solar.solarKwh>0);
  const chosen=session.comparison.filter(p=>p.chosen);
  assert.equal(chosen.length,1);assert.equal(chosen[0].key,session.strategy);assert.equal(chosen[0].costEur,session.costEur);
  for(const p of session.comparison)assert.ok(p.marginMinutes>=0&&p.blocks.at(-1).end===p.readyAt);
  // Zonder terugleverwaarde of zonder zonoverschot wordt het zonplan niet als vergelijking voorgedaan.
  for(const [value,hours,reason] of [[null,solar.hours,/terugleverwaarde/],[0.05,[],/geen zonneoverschot/]]){
    const list=planSessions({priceEntity:entity,settings:{...settings,exportValueEurKwh:value},solar:{hours},now}).sessions[0].comparison;
    assert.deepEqual(list.map(p=>p.key),['direct','cheapest','solar']);
    assert.equal(list[2].available,false);assert.match(list[2].reason,reason);
  }
});
test('the price slot containing departure counts until departure',()=>{
  const {nextLocalTime}=require('../agent/energy/time.cjs');
  // Start om 04.00 uur lokale tijd, vertrek om 07.30 uur: 3,5 uur laden op uurprijzen.
  const at=nextLocalTime(now,'04:00'),entity=priceEntity(at,Array.from({length:10},()=>0.2));
  const plan=planSessions({priceEntity:entity,settings:{...settings,departureTime:'07:30',maxChargeKw:11},now:at});
  assert.equal(plan.completeHorizon,true);
  const [session]=plan.sessions;
  assert.equal(session.feasible,true);
  assert.ok(Math.abs(session.gridKwh-30/0.9)<1e-6);
  for(const p of session.comparison)if(p.available){assert.ok(p.marginMinutes>=0);assert.ok(Date.parse(p.readyAt)<=Date.parse(plan.departAt));}
});
test('history persists across restart and never turns missing data into zero',()=>{
  const dir=temp();
  try{
    const file=historyFile(path.join(dir,'state.json')),history=new History(file);
    history.record({at:iso(now),powerW:{net:null,solar:0,charger:undefined,house:500},readings:{price:{value:null}},costs:{electricityMonth:null}});
    history.save();
    const again=new History(file);
    assert.deepEqual(again.hourly('net',now-DAY,now+DAY),[]);
    assert.deepEqual(again.hourly('price',now-DAY,now+DAY),[]);
    assert.equal(again.hourly('solar',now-DAY,now+DAY)[0].value,0);
    assert.equal(again.hourly('house',now-DAY,now+DAY)[0].value,500);
    again.prune(now+200*DAY);assert.deepEqual(again.data.hours,{});
  }finally{clean(dir);}
});
test('house history keeps one definition and writes are throttled',()=>{
  const {houseValue}=require('../agent/energy/history.cjs');
  assert.equal(houseValue({readings:{house:{quality:'measured'}},powerW:{house:-250,houseTemplate:600}}),600);
  assert.equal(houseValue({readings:{house:{quality:'stale'}},powerW:{house:900,houseTemplate:null}}),null);
  assert.equal(houseValue({readings:{},powerW:{house:900}}),900);
  const dir=temp();
  try{
    let clock=now;const file=path.join(dir,'h.json'),history=new History(file,{clock:()=>clock});
    history.setQuarter('net',now,1);history.save({minIntervalMs:600000});
    history.setQuarter('net',now,2);clock+=60000;history.save({minIntervalMs:600000});
    assert.equal(new History(file).hourly('net',now,now+HOUR)[0].value,1);
    history.save();assert.equal(new History(file).hourly('net',now,now+HOUR)[0].value,2);
  }finally{clean(dir);}
});
test('no new charge plans while the car is charging',()=>{
  const chargingPlan={status:'ready',departDate:'d',departAt:iso(now+HOUR),sessions:[{kwh:30,feasible:true,blocks:[],costEur:1,directCostEur:2,savingEur:1}]};
  const base={at:iso(now),costs:{electricityMonth:null},chargingPlan};
  assert.equal(adviceFrom({...base,powerW:{charger:7000}},{}).length,0);
  assert.equal(adviceFrom({...base,powerW:{charger:0}},{}).length,1);
});
test('anomaly, solar and practice patterns need enough history',()=>{
  const few=memory();hourRange(now-3*DAY,now,t=>fill(few,'house',t,500));
  assert.deepEqual(anomalies(few,{house:9000},now),[]);
  const alone=memory();hourRange(now-15*DAY,now,t=>fill(alone,'house',t,500));
  assert.equal(anomalies(alone,{house:9000},now)[0].practice,'unknown','praktijk nooit gemeten: melden als totaal');
  const history=memory();
  hourRange(now-15*DAY,now,t=>{fill(history,'house',t,900);fill(history,'net',t,new Date(t).getUTCHours()>=10&&new Date(t).getUTCHours()<14?-2500:400);fill(history,'practice',t,t>=now-7*DAY?600:400);});
  assert.ok(anomalies(history,{house:9000,practice:500},now)[0].usualWatts<=500);
  assert.deepEqual(anomalies(history,{house:9000},now),[],'praktijk nu onbekend: geen oordeel');
  assert.deepEqual(anomalies(history,{house:900,practice:500},now),[]);
  assert.equal(profile(history,'house',now)[13].median,900);
  const solar=solarSurplus(history,now);
  assert.equal(solar.surplusHours.length,4);assert.ok(Math.abs(solar.typicalKwhPerDay-10)<1e-9);
  const practice=practiceReport(history,now);
  assert.ok(practice.changeFraction>0.4);assert.equal(practice.nightStandbyW,500);
});
test('praktijkverbruik wordt nooit als ongewoon huisverbruik gemeld',()=>{
  const {practiceInHouse}=require('../agent/energy/patterns.cjs'),build=(included,days=15)=>{const h=memory();hourRange(now-days*DAY,now,t=>{const p=(t/HOUR)%5===0?1500:0;fill(h,'practice',t,p);fill(h,'house',t,425+(included?p:0));fill(h,'net',t,425+p);fill(h,'solar',t,0);fill(h,'charger',t,0);});return h;};
  const mee=build(true),los=build(false);assert.equal(practiceInHouse(mee,now),true);assert.equal(practiceInHouse(los,now),false);assert.equal(practiceInHouse(memory(),now),null);
  assert.deepEqual(anomalies(mee,{house:2581,practice:2129},now).filter(a=>a.channel==='house'),[]);
  const echt=anomalies(mee,{house:4500,practice:1500},now).find(a=>a.channel==='house');assert.equal(echt.watts,3000);assert.equal(echt.usualWatts,425);assert.equal(echt.practice,'excluded');
  assert.equal(anomalies(los,{house:2581,practice:0},now)[0].watts,2581,'sensor zonder praktijk: niets aftrekken');
  // Net begonnen met de praktijkmeter: wel dagen van het huis, nog geen dagen van de praktijk.
  const nieuw=memory();hourRange(now-15*DAY,now,t=>fill(nieuw,'house',t,425));fill(nieuw,'practice',now-HOUR,2100);
  assert.deepEqual(anomalies(nieuw,{house:2581,practice:2129},now),[]);
});
function costHistory(value){
  const history=memory();
  for(let i=1;i<=10;i++)history.data.days[dateKey(now-i*DAY)]={electricityCostToday:value,electricityCostTodayHour:23};
  return history;
}
test('month forecast adds typical days to the measured month and is honest about gas',()=>{
  const base={history:costHistory(4),now,target:200};
  const full=historyForecast({...base,costs:{electricityMonth:48,gasMonth:12}});
  // ENERGY-05: de rest van vandaag telt mee en gas schaalt met de verstreken tijd (13:00 lokaal op de 12e).
  assert.ok(Math.abs(full.monthlyForecast-(48+(19+11/24)*4+12*31/(11+13/24)))<1e-9);
  assert.equal(full.status,'on_track');
  const noGas=historyForecast({...base,costs:{electricityMonth:48,gasMonth:null}});
  assert.equal(noGas.quality,'lower_bound');assert.equal(noGas.status,'unknown');
  assert.equal(historyForecast({...base,target:100,costs:{electricityMonth:48,gasMonth:null}}).status,'over_target');
  assert.equal(historyForecast({...base,costs:{electricityMonth:null}}).status,'unknown');
  assert.equal(historyForecast({...base,history:memory(),costs:{electricityMonth:48}}).quality,'insufficient_history');
});
test('forecast accuracy is recorded once and compared after the month',()=>{
  const state={},history=memory();
  // ENERGY-06: een voorspelling legt haar kostendelen vast; de realisatie moet tot het einde van de maand lopen.
  trackAccuracy(state,{monthlyForecast:150,quality:'indicative',components:['electricity','gas'],fixedEur:0},history,now,'2026-12');
  trackAccuracy(state,{monthlyForecast:999,quality:'indicative'},history,now+DAY,'2026-12');
  const monthEnd='2026-12-31T22:45:00Z';
  history.data.months['2026-12']={electricityMonth:120,gasMonth:40,electricityMonthAt:monthEnd,gasMonthAt:monthEnd};
  const [entry]=trackAccuracy(state,{},history,now+31*DAY,'2027-01');
  assert.equal(entry.forecastEur,150);assert.equal(entry.actualEur,160);
});
const plan=(id,created,extra={})=>({id,kind:'charge_plan',createdAt:iso(created),departAt:iso(now),kwh:30,blocks:[{start:iso(now-4*HOUR),end:iso(now-2*HOUR)}],...extra});
test('one outcome per departure, judged on measured charger power and price',()=>{
  const history=memory();
  hourRange(now-8*HOUR,now,t=>{const cheap=t>=now-4*HOUR&&t<now-2*HOUR;fill(history,'charger',t,cheap?7000:0);fill(history,'price',t,cheap?0.10:0.40);});
  const decisions=[plan('a',now-8*HOUR),plan('b',now-7*HOUR,{kwh:40})];
  const out=evaluateDue(decisions,[],history,now+HOUR);
  assert.equal(out.length,1);assert.equal(out[0].id,'a');assert.equal(out[0].followed,'yes');
  assert.ok(Math.abs(out[0].actualCostEur-1.4)<1e-9);assert.ok(Math.abs(out[0].directCostEur-5.6)<1e-9);
  assert.equal(evaluateDue(decisions,out,history,now+HOUR).length,0);
  assert.equal(evaluateDue(decisions,[],history,now+HOUR,[{id:'b',choice:'approved'}])[0].id,'b');
  assert.equal(evaluateDue(decisions,[],memory(),now+HOUR)[0].followed,'unknown');
  assert.equal(evaluateDue(decisions,[],history,now-HOUR).length,0);
  const summary=savingsSummary(decisions,out);
  assert.equal(summary.verifiedSavingEur,null);assert.ok(Math.abs(summary.estimatedRealisedEur-4.2)<1e-9);
});
test('a new plan supersedes the previous one; tiny price moves do not',()=>{
  const dir=temp();
  try{
    const store=new JsonStore(path.join(dir,'s.json'));store.load();
    const item=(id,cost)=>({id,slotKey:'plan-d-30',expectedCostEur:cost});
    assert.equal(store.addDecisionOnce(item('a',5)),true);
    assert.equal(store.addDecisionOnce(item('b',5.05)),false);
    assert.equal(store.addDecisionOnce(item('c',4)),true);
    assert.equal(store.data.decisions[0].supersededBy,'c');
    assert.equal(store.addDecisionOnce(item('c',4)),false);
  }finally{clean(dir);}
});
test('proposals cover anomaly, solar, practice and goal without inventing savings',()=>{
  const items=adviceFrom({at:iso(now),costs:{electricityMonth:null,knownMonthly:null,targetEur:200},
    patterns:{anomalies:[{channel:'house',watts:5000,usualWatts:500,daysCompared:10}],solar:{typicalKwhPerDay:8,surplusHours:[11,12]},practice:{changeFraction:0.5,averageKwhPerDay:9,previousAverageKwhPerDay:6}},
    monthForecast:{status:'over_target',rangeEur:[220,260],targetEur:200}},{});
  assert.deepEqual(items.map(x=>x.kind),['anomaly','solar','practice','goal']);
  assert.ok(items.every(x=>x.estimatedSavingEur===null&&x.savingBasis==='unknown'));
});
test('backfill holds the last state, skips unavailable and never overwrites measurements',()=>{
  const from=now-HOUR;
  const rows=[{state:'1.5',last_changed:iso(from-60000)},{state:'unavailable',last_changed:iso(from+1800000)},{state:'3',last_changed:iso(from+2700000)}];
  const values=quarterValues(rows,from,now,s=>{const n=finite(s);return n===null?null:n*1000;});
  assert.deepEqual(values.map(v=>v.value),[1500,1500,3000]);
  const history=memory();history.setQuarter('net',from,7);history.setQuarter('net',from,9,{overwrite:false});
  assert.equal(history.hourly('net',from,now)[0].value,7);
});
test('history endpoint is read with GET only',async()=>{
  let seen;
  const reader=new HomeAssistantReader('http://ha','t',async(url,options)=>{seen={url,options};return {ok:true,json:async()=>[[{entity_id:'sensor.net',state:'1'}]]};});
  assert.equal((await reader.history(['sensor.net'],now-DAY,now)).length,1);
  assert.equal(seen.options.method,'GET');assert.match(seen.url,/\/api\/history\/period\/.*filter_entity_id=sensor\.net.*minimal_response/);
});
test('agent builds history, plan and proposals end to end and survives restart and outage',async()=>{
  const dir=temp();
  try{
    let clock=now,fail=false,historyCalls=0;
    const entities={net:'sensor.net',charger:'sensor.charger',price:'sensor.price',electricityCostMonth:'sensor.month'};
    const config=validateConfig({homeAssistantUrl:'http://ha',entities,charging:{enabled:true,maxChargeKw:8},historyBackfillDays:2});
    const states=()=>Object.fromEntries(Object.entries({'sensor.net':['1200','W'],'sensor.charger':['0','W'],'sensor.price':['0.31','€/kWh'],'sensor.month':['90','€']}).map(([id,[state,unit]])=>[id,{state,last_updated:iso(clock),attributes:{unit_of_measurement:unit,...(id==='sensor.price'?priceEntity(clock,Array.from({length:30},(_,i)=>i%5?0.3:0.1)).attributes:{})}}]));
    const reader={states:async()=>{if(fail)throw Error('offline');return states();},// ENERGY-03: een P1-meter meldt voortdurend; één meting per dag zou een gat zijn.
      history:async(ids,start,end)=>{historyCalls++;return [Array.from({length:Math.floor((end-start)/900000)},(_,i)=>({entity_id:'sensor.net',state:String(800+i%3),last_changed:iso(start+i*900000+1000)}))];}};
    const make=()=>{const store=new JsonStore(path.join(dir,'state.json'));store.load();return new EnergyAgent({config,reader,store,clock:()=>clock,logger:{error(){}}});};
    let agent=make();
    const result=await agent.run();
    assert.equal(result.chargingPlan.status,'ready');
    assert.equal(agent.store.data.decisions.filter(d=>d.kind==='charge_plan').length,2);
    assert.equal((await agent.backfill()).status,'done');assert.equal(historyCalls,2);
    agent=make();
    assert.equal((await agent.backfill()).status,'skipped');
    await agent.run();
    assert.equal(agent.store.data.decisions.filter(d=>d.kind==='charge_plan').length,2,'no duplicates after restart');
    fail=true;await assert.rejects(agent.run(),/offline/);
    assert.equal(agent.store.data.latest.chargingPlan.status,'ready','last good analysis is kept');
    assert.ok(Object.keys(new History(path.join(dir,'state.history.json')).data.hours).length>=40);
    assert.equal(agent.audit.verify().ok,true);
    assert.throws(()=>agent.tools.invoke('charger.control'),/blocked_effect/);
  }finally{clean(dir);}
});
