'use strict';
// Tweede herstelronde ENERGY-01, 03, 05, 06, 07, 09 en 10 (herreview 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {spawnSync}=require('node:child_process');
const {JsonStore,HomeAssistantReader}=require('../agent/lib.cjs');
const {versionOf}=require('../agent/core/approvals.cjs');
const {History}=require('../agent/energy/history.cjs');
const {priceHealth,priceSlots}=require('../agent/energy/prices.cjs');
const {planSessions}=require('../agent/energy/charging.cjs');
const {trackAccuracy}=require('../agent/energy/forecast.cjs');
const {estimateCosts}=require('../agent/planning.cjs');

const root=path.resolve(__dirname,'..');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h2-energy-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const NOW=Date.parse('2026-12-13T10:00:00Z'),Q=900000,H=3600000,DAY=86400000;
const iso=t=>new Date(t).toISOString();
const sensor=(rows,attributes={})=>({state:'0.20',last_updated:iso(NOW-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:rows,...attributes}});
const rows=(count,step,extra=()=>({}),from=NOW)=>Array.from({length:count},(_,i)=>({start:iso(from+i*step),price:0.2,...extra(i)}));
const settings={enabled:true,departureTime:'07:00',sessionKwh:[30],maxChargeKw:11,efficiency:0.9,exportValueEurKwh:null};

test('ENERGY-01 a freshly updated sensor with demonstrably old forecast attributes is not used',()=>{
  for(const attributes of [{published_at:iso(NOW-3*DAY)},{forecast_published_at:iso(NOW-40*H)},{valid_until:iso(NOW-H)}]){
    const health=priceHealth(sensor(rows(96,Q),attributes),NOW);
    assert.equal(health.ok,false,JSON.stringify(attributes));
    assert.equal(planSessions({priceEntity:sensor(rows(96,Q),attributes),settings,now:NOW}).status,'uncertain_prices');
  }
});
test('ENERGY-01 without publication information the advice is marked as unverified',()=>{
  const unknown=planSessions({priceEntity:sensor(rows(96,Q)),settings,now:NOW});
  assert.equal(unknown.status,'ready');assert.equal(unknown.priceSource.freshness,'unverified');
  assert.match(unknown.assumptions.join(' '),/publicatiemoment .*niet/i);
  const known=planSessions({priceEntity:sensor(rows(96,Q),{published_at:iso(NOW-H)}),settings,now:NOW});
  assert.equal(known.priceSource.freshness,'verified');assert.doesNotMatch(known.assumptions.join(' '),/publicatiemoment/i);
});
test('ENERGY-03 a held P1 value never counts as measured consumption',()=>{
  const history=new History(null,{clock:()=>NOW});
  history.setQuarter('net',NOW,500,{origin:'recorder'});
  for(let i=1;i<8;i++)history.setQuarter('net',NOW+i*Q,500,{origin:'recorder_held'});
  history.setQuarter('price',NOW+Q,0.3,{origin:'recorder_held'});
  assert.deepEqual(history.hourly('net',NOW,NOW+2*H).map(r=>[r.t,r.quarters]),[[NOW,1]]);
  assert.equal(history.hourly('net',NOW,NOW+2*H,{minQuarters:2}).length,0);
  assert.equal(history.hourly('net',NOW,NOW+2*H,{includeHeld:true}).length,2,'vastgehouden waarden blijven opvraagbaar als schatting');
  assert.equal(history.hourly('price',NOW,NOW+2*H).length,1,'een aangehouden prijs is geen verbruiksmeting');
});

const proposal=(id,extra={})=>({id,kind:'budget',createdAt:iso(NOW),expiresAt:iso(NOW+DAY),...extra});
test('ENERGY-09 every review needs the current proposal version',()=>{
  const dir=temp();
  try{
    const store=new JsonStore(path.join(dir,'state.json'));store.load();
    store.addDecision(proposal('a'));
    assert.throws(()=>store.review('a','approved',NOW),/version required/i);
    assert.throws(()=>store.review('a','approved',NOW,{version:'0000000000000000'}),/changed/i);
    const version=versionOf(store.data.decisions[0]);
    assert.equal(store.review('a','approved',NOW,{version}).validity,'current');
    assert.equal(store.review('a','approved',NOW+2*DAY,{version}).validity,'expired','herhaling is geschiedenis, geen actuele goedkeuring');
    assert.throws(()=>store.review('a','approved',NOW+2*DAY),/version required/i);
    store.data.decisions[0].supersededBy='b';store.save();
    assert.equal(store.review('a','approved',NOW,{version}).validity,'superseded');
    assert.equal('validity' in new JsonStore(store.file).load().approvals[0],false,'geldigheid is geen opgeslagen feit');
  }finally{clean(dir);}
});
test('ENERGY-09 the command line cannot approve without the version it shows in status',()=>{
  const dir=temp();
  try{
    const config=path.join(dir,'config.json');
    fs.writeFileSync(config,JSON.stringify({homeAssistantUrl:'http://127.0.0.1:1',entities:{}}));
    const store=new JsonStore(path.join(dir,'agent-state.json'));store.load();store.addDecision(proposal('a',{expiresAt:iso(Date.now()+DAY)}));
    const cli=(...args)=>spawnSync(process.execPath,[path.join(root,'agent/run.cjs'),...args],{encoding:'utf8',timeout:30000});
    const missing=cli('review',config,'a','approved');
    assert.equal(missing.status,1);assert.match(missing.stderr,/version required/i);
    const listed=JSON.parse(cli('status',config).stdout).decisions[0];
    assert.equal(cli('review',config,'a','approved','0000000000000000').status,1);
    const done=cli('review',config,'a','approved',listed.version);
    assert.equal(done.status,0,done.stderr);
  }finally{clean(dir);}
});

const listen=handler=>new Promise(resolve=>{const server=http.createServer(handler);server.listen(0,'127.0.0.1',()=>resolve(server));});
const to=(...addresses)=>(host,options,callback)=>{const all=addresses.map(address=>({address,family:address.includes(':')?6:4}));options?.all?callback(null,all):callback(null,all[0].address,all[0].family);};
test('ENERGY-10 a local-looking name that resolves outside the own network gets no token',async()=>{
  for(const addresses of [['203.0.113.7'],['127.0.0.1','203.0.113.7'],['::ffff:8.8.8.8']]){
    const reader=new HomeAssistantReader('http://homeassistant.local:8123','geheim-token',undefined,{lookup:to(...addresses),retryDelayMs:1,timeoutMs:3000});
    await assert.rejects(reader.states(),/niet in het eigen netwerk/,addresses.join());
  }
  const literal=new HomeAssistantReader('http://203.0.113.7:8123','geheim-token',undefined,{retryDelayMs:1,timeoutMs:3000});
  await assert.rejects(literal.states(),/niet in het eigen netwerk/);
});
test('ENERGY-10 a name that resolves inside the own network works and redirects are not followed',async()=>{
  let seen=[];
  const server=await listen((req,res)=>{seen.push([req.method,req.url,req.headers.authorization]);
    if(req.url.startsWith('/redirect')){res.writeHead(302,{location:'http://203.0.113.7/'});return res.end();}
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify([{entity_id:'sensor.x',state:'1'}]));});
  try{
    const port=server.address().port;
    const ok=new HomeAssistantReader(`http://homeassistant.local:${port}`,'geheim-token',undefined,{lookup:to('127.0.0.1'),retryDelayMs:1});
    assert.equal((await ok.states())['sensor.x'].state,'1');
    assert.deepEqual(seen,[['GET','/api/states','Bearer geheim-token']]);
    const moved=new HomeAssistantReader(`http://homeassistant.local:${port}/redirect`,'geheim-token',undefined,{lookup:to('127.0.0.1'),retryDelayMs:1});
    await assert.rejects(moved.states(),/HTTP 302/);
  }finally{server.close();}
});

test('ENERGY-05 the range contains the forecast for negative, zero and positive months',()=>{
  for(const [electricity,gas] of [[-80,0],[0,0],[-10,10],[120,40]]){
    const r=estimateCosts({electricityMonth:electricity,gasMonth:gas,asOf:NOW,target:200});
    assert.ok(r.rangeEur[0]<=r.monthlyForecast&&r.monthlyForecast<=r.rangeEur[1],`${electricity}+${gas}: ${r.rangeEur} rond ${r.monthlyForecast}`);
  }
});
test('ENERGY-06 a month is only complete with a reading at its end',()=>{
  const forecast={monthlyForecast:100,quality:'indicative',components:['electricity'],fixedEur:0};
  for(const [at,expected] of [['2026-10-31T22:01:00Z','partial'],['2026-10-31T22:55:00Z','estimated_final']]){
    // 31 oktober in Amsterdam loopt tot 23:00 UTC (wintertijd).
    const memory={forecasts:{'2026-10':{madeAt:iso(NOW),forecastEur:100,complete:true,components:['electricity'],fixedEur:0}}};
    const history={data:{months:{'2026-10':{electricityMonth:95,electricityMonthAt:at}}}};
    const [entry]=trackAccuracy(memory,forecast,history,Date.parse('2026-11-02T10:00:00Z'),'2026-11');
    assert.equal(entry.realisation,expected,at);
    if(expected==='partial'){assert.equal(entry.actualEur,undefined);assert.equal(entry.partialActualEur,95);assert.equal(entry.partialAsOf,at);}
    else{assert.equal(entry.estimatedActualEur,95);assert.equal(entry.estimatedAsOf,at);assert.equal(entry.actualEur,undefined);}
  }
});

const minutes=slots=>[...new Set(slots.map(s=>s.durationMinutes))].sort((a,b)=>a-b);
const plan=list=>planSessions({priceEntity:sensor(list,{published_at:iso(NOW-H)}),settings:{...settings,departureTime:'14:00'},now:NOW});
test('ENERGY-07 quarter prices with structural gaps are not turned into half-hour prices',()=>{
  // Vanaf 10:00 steeds één kwartier wel en één niet, met één aaneengesloten paar.
  const list=[0,1,3,5,7,9,11,13].map(i=>({start:iso(NOW+i*Q),price:0.2}));
  assert.deepEqual(minutes(priceSlots(sensor(list),NOW)),[15]);
  // Alleen om de 30 minuten: dan is niet te zeggen of het halfuurprijzen zijn. Geen volledigheid beloven.
  const ambiguous=plan(rows(8,2*Q));
  assert.equal(ambiguous.completeHorizon,false);assert.equal(ambiguous.durationBasis,'inferred');
});
test('ENERGY-07 explicit durations decide, also for real half hours and mixed lengths',()=>{
  const halves=rows(8,2*Q,i=>({end:iso(NOW+(i+1)*2*Q)}));
  assert.deepEqual(minutes(priceSlots(sensor(halves),NOW)),[30]);
  const full=plan(halves);assert.equal(full.completeHorizon,true);assert.equal(full.durationBasis,'source');
  const mixed=[{start:iso(NOW),duration_minutes:60,price:0.2},{start:iso(NOW+H),end:iso(NOW+H+Q),price:0.2},{start:iso(NOW+H+Q),end:iso(NOW+2*H+Q),price:0.2}];
  assert.deepEqual(priceSlots(sensor(mixed),NOW).map(s=>s.durationMinutes),[60,15,60]);
  assert.deepEqual(minutes(priceSlots(sensor(rows(8,Q)),NOW)),[15]);
});
