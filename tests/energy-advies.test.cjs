'use strict';
// AI Advies: sluipverbruik, weergavemodel en grenzen. Alleen fictieve testdata (niet gemeten).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {History}=require('../agent/energy/history.cjs');
const {standbyReport}=require('../agent/energy/standby.cjs');
const {analyzePatterns}=require('../agent/energy/patterns.cjs');
const {adviceFrom}=require('../agent/intelligence.cjs');
const {buildView,dataQuality}=require('../agent/advice-view.cjs');
const {statusPayload}=require('../agent/status-server.cjs');

const NOW=Date.parse('2026-12-16T12:00:00Z'),Q=900000,H=3600000;
// Winter: lokale tijd = UTC+1. Vult nachturen (lokaal 00–05) van `nights` dagen met `watts`, optioneel een piek in één uur.
function fill(nights,watts,{price=null,spikeHour=null,skipHours=[]}={}){
  const h=new History(null,{clock:()=>NOW});
  for(let d=1;d<=nights;d++)for(let hour=0;hour<24;hour++){
    if(skipHours.includes(hour))continue;
    const t=Date.UTC(2026,11,16-d,hour-1);
    const w=hour<6?(hour===spikeHour?watts+900:watts):600;
    for(let q=0;q<4;q++){h.setQuarter('house',t+q*Q,w);if(price!==null)h.setQuarter('price',t+q*Q,price);}
  }
  return h;
}
test('sluipverbruik: mediaan van het laagste nachtvermogen, jaarverbruik en alleen met gemeten tarief een bedrag',()=>{
  const r=standbyReport(fill(10,200,{spikeHour:2}),NOW);
  assert.equal(r.quality,'indicative');assert.equal(r.baselineW,200);   // de piek in één uur verhoogt het minimum niet
  assert.ok(Math.abs(r.annualKwh-1752)<0.01);assert.equal(r.annualCostEur,null);assert.equal(r.priceEurKwh,null);
  const p=standbyReport(fill(10,200),NOW,{priceEurKwh:0.3});assert.ok(Math.abs(p.annualCostEur-525.6)<0.01);
});
test('sluipverbruik: te weinig nachten of te weinig gemeten uren geven géén cijfer (nooit nul of raden)',()=>{
  const few=standbyReport(fill(4,200),NOW);assert.equal(few.quality,'insufficient_history');assert.equal(few.baselineW,null);
  const gaps=standbyReport(fill(10,200,{skipHours:[0,1,2,3]}),NOW);   // per nacht maar 2 meetuur: telt niet mee
  assert.equal(gaps.quality,'insufficient_history');
  assert.equal(standbyReport(new History(null,{clock:()=>NOW}),NOW).baselineW,null);
});
test('patronen: standby gebruikt een gemeten gemiddeld tarief, anders blijft het bedrag onbekend',()=>{
  const without=analyzePatterns(fill(10,200),{house:300},NOW);assert.equal(without.standby.annualCostEur,null);
  const withP=analyzePatterns(fill(10,200,{price:0.25}),{house:300},NOW);assert.ok(Math.abs(withP.standby.annualCostEur-438)<0.01);
});
test('advies: hoog sluipverbruik wordt advies zonder verzonnen besparing; laag verbruik niet',()=>{
  const base=at=>({at,costs:{electricityMonth:null,knownMonthly:null,targetEur:200},readings:{},powerW:{},patterns:null});
  const hi=adviceFrom({...base('2026-12-16T12:00:00.000Z'),patterns:{anomalies:[],solar:{},practice:{},standby:{baselineW:210,nights:10,quality:'indicative',annualKwh:1840,annualCostEur:null,basis:'Basis.'}}},{});
  const s=hi.find(x=>x.kind==='standby');assert.ok(s);assert.match(s.reason,/210 W/);assert.match(s.reason,/bedrag onbekend/);
  assert.equal(s.estimatedSavingEur,null);assert.equal(s.savingBasis,'unknown');
  const lo=adviceFrom({...base('2026-12-16T12:00:00.000Z'),patterns:{anomalies:[],solar:{},practice:{},standby:{baselineW:90,nights:10,quality:'indicative',annualKwh:788,annualCostEur:null,basis:'B'}}},{});
  assert.ok(!lo.some(x=>x.kind==='standby'));
  const euro=adviceFrom({...base('2026-12-16T12:00:00.000Z'),patterns:{anomalies:[],solar:{},practice:{},standby:{baselineW:210,nights:10,quality:'limited',annualKwh:1840,annualCostEur:460,basis:'B'}}},{});
  assert.match(euro.find(x=>x.kind==='standby').reason,/€ 460,0/);
});

const iso=ms=>new Date(ms).toISOString();
const latest=(over={})=>({at:iso(NOW-5*60000),readings:{net:{quality:'measured'},charger:{quality:'measured'},price:{quality:'measured'},solar:{quality:'measured'},house:{quality:'measured'},electricityCostMonth:{quality:'measured'},gasCostMonth:{quality:'measured'}},costs:{complete:true,electricityMonth:100,gasMonth:20,targetEur:200},priceValidation:{level:'valid',findings:[]},chargingPlan:{priceSource:{freshness:'verified'}},...over});
const item=(o)=>({id:o.kind+Math.random(),createdAt:iso(NOW-3600000),expiresAt:iso(NOW+3600000),title:o.kind,reason:'r',action:'a',estimatedSavingEur:null,savingBasis:'unknown',...o});
test('weergave: hoogste prioriteit eerst, verlopen en vervangen adviezen niet actief maar wel in de historie',()=>{
  const decisions=[item({kind:'solar'}),item({kind:'charge_plan',savingBasis:'simulation',estimatedSavingEur:1.5,baselineCostEur:4,expectedCostEur:2.5,kwh:30,blocks:[{start:iso(NOW+7200000),end:iso(NOW+10800000),kwh:15,costEur:1.2}]}),
    item({kind:'budget',expiresAt:iso(NOW-1000)}),item({kind:'standby',supersededBy:'x'})];
  const v=buildView({agent:{status:'active',heartbeat:iso(NOW-60000),lastAnalysis:iso(NOW-300000)},latest:latest(),decisions},NOW);
  assert.equal(v.top.kind,'charge_plan');assert.deepEqual(v.active.map(x=>x.kind),['charge_plan','solar']);
  assert.equal(v.history.length,4);assert.equal(v.history.find(x=>x.kind==='budget').expired,true);assert.equal(v.history.find(x=>x.kind==='standby').superseded,true);
  assert.equal(v.top.calculation.differenceEur,1.5);assert.match(v.top.calculation.text,/simulatie/);assert.equal(v.top.savingBasis,'simulation');
  assert.equal(v.agent.state,'live');assert.equal(v.dataQuality.overall,'good');assert.equal(v.top.confidence.level,'matig');   // simulatie = nooit "hoog"
});
test('weergave: een bedrag zonder simulatie wordt nooit getoond (onbekend, geen rekenregel)',()=>{
  const v=buildView({agent:null,latest:latest(),decisions:[item({kind:'goal',estimatedSavingEur:99,savingBasis:'measured'})]},NOW);
  assert.equal(v.top.savingEur,null);assert.equal(v.top.calculation,null);assert.equal(v.top.savingBasis,'unknown');
});
test('weergave: ontbrekende of verouderde bron verlaagt de betrouwbaarheid en staat expliciet vermeld',()=>{
  const l=latest({readings:{net:{quality:'measured'},charger:{quality:'measured'},price:{quality:'stale',lastSeen:iso(NOW-86400000)},solar:{quality:'missing'},electricityCostMonth:{quality:'measured'},gasCostMonth:{quality:'measured'}}});
  const dq=dataQuality(l,NOW);assert.equal(dq.overall,'partial');assert.deepEqual(dq.stale,['Stroomprijs']);assert.deepEqual(dq.missing,['Zonnepanelen']);
  const v=buildView({agent:{status:'active',heartbeat:iso(NOW-60000)},latest:l,decisions:[item({kind:'charge_timing'})]},NOW);
  assert.equal(v.top.confidence.level,'laag');assert.ok(v.top.confidence.why.some(w=>/Stroomprijs: verouderd/.test(w)));
});
test('weergave: zonder gegevens of agent geen verzonnen waarden',()=>{
  const v=buildView({},NOW);assert.equal(v.top,null);assert.deepEqual(v.active,[]);assert.equal(v.dataQuality.overall,'unknown');assert.equal(v.agent.state,'unavailable');
  assert.equal(buildView({agent:{status:'error'}},NOW).agent.state,'error');
  assert.equal(buildView({agent:{status:'active',heartbeat:iso(NOW-10*60000)}},NOW).agent.state,'stale');
  assert.equal(buildView({agent:{status:'active',heartbeat:iso(NOW+10*60000)}},NOW).agent.state,'stale');   // heartbeat uit de toekomst telt niet als live
});
test('status-API bevat het weergavemodel en blijft achterwaarts compatibel',()=>{
  const store={data:{agent:{status:'active',heartbeat:iso(NOW-1000)},latest:latest(),decisions:[item({kind:'budget'})],observations:[],approvals:[],outcomes:[]}};
  const p=statusPayload(store,NOW);assert.equal(p.view.top.kind,'budget');assert.ok(Array.isArray(p.advice)&&p.savings&&p.agent.live===true);
});
test('grenzen: advies- en standby-modules hebben geen netwerk-, proces- of schrijfcode',()=>{
  for(const f of ['agent/advice-view.cjs','agent/energy/standby.cjs']){
    const t=fs.readFileSync(path.join(__dirname,'..',f),'utf8');
    assert.doesNotMatch(t,/require\(['"]node:(http|https|net|child_process|fs|dgram|tls)['"]\)|\bfetch\(|callService|\/api\/services/,f);
  }
});

// --- Gegevenskoppeling: wat de agent daadwerkelijk bij Home Assistant doet (afgedwongen in code, NIET door het token) ---
const http=require('node:http');
const {HomeAssistantReader}=require('../agent/lib.cjs');
test('koppeling: de lezer doet uitsluitend GET op /api/states en /api/history/period en volgt geen doorverwijzing',async()=>{
  const seen=[];
  const server=http.createServer((req,res)=>{
    seen.push({method:req.method,path:req.url.split('?')[0],auth:req.headers.authorization});
    if(req.url.startsWith('/api/states')){res.writeHead(200,{'content-type':'application/json'});return res.end('[]');}
    if(req.url.startsWith('/api/history/period')){res.writeHead(307,{location:'/api/services/switch/turn_off'});return res.end();}   // een doorverwijzing naar een schrijf-eindpunt
    res.writeHead(404);res.end();
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const reader=new HomeAssistantReader(`http://127.0.0.1:${server.address().port}`,'TESTTOKEN-niet-echt-1234567890',null,{retryDelayMs:1});
    await reader.states();
    await assert.rejects(()=>reader.history(['sensor.x'],NOW-3600000,NOW));          // 307 is geen succes en wordt niet gevolgd
    assert.ok(seen.length>=2);
    assert.ok(seen.every(r=>r.method==='GET'),JSON.stringify(seen));
    assert.ok(seen.every(r=>/^\/api\/(states|history\/period\/.+)$/.test(r.path)),JSON.stringify(seen));
    assert.ok(!seen.some(r=>r.path.startsWith('/api/services')),'nooit een service-aanroep');
  }finally{await new Promise(r=>server.close(r));}
});
test('koppeling: in de Energy-runtime staat geen schrijfmethode of service-eindpunt (statische controle)',()=>{
  const root=path.join(__dirname,'..','agent');
  const files=['lib.cjs','run.cjs','planning.cjs','intelligence.cjs','advice-view.cjs',...fs.readdirSync(path.join(root,'core')).map(f=>'core/'+f),...fs.readdirSync(path.join(root,'energy')).map(f=>'energy/'+f)];
  for(const f of files){
    const t=fs.readFileSync(path.join(root,f),'utf8');
    assert.doesNotMatch(t,/\/api\/services|callService|callWS|method\s*:\s*['"](POST|PUT|PATCH|DELETE)['"]/,f);
  }
});

// --- Alfen/Cupra: maximaal 6,7 kW laadvermogen (opgave Eelco 16-12-2026) ---
const {planSessions}=require('../agent/energy/charging.cjs');
test('laadplan met maxChargeKw 6,7: 30 en 40 kWh worden nooit sneller dan het maximum ingepland en blijven haalbaar tot 07:00',()=>{
  const now=Date.parse('2026-12-16T20:00:00Z');   // 21:00 lokaal
  const forecast=[];for(let i=0;i<10;i++)forecast.push({start_date:new Date(now+i*H).toISOString(),end_date:new Date(now+(i+1)*H).toISOString(),price:i<3?0.30:i<8?0.12:0.25});
  const entity={state:'0.30',last_updated:new Date(now-60000).toISOString(),attributes:{unit_of_measurement:'EUR/kWh',forecast}};
  const plan=planSessions({priceEntity:entity,settings:{enabled:true,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:6.7,efficiency:0.9,exportValueEurKwh:null,priceMaxAgeMinutes:180},solar:null,now});
  assert.equal(plan.status,'ready',JSON.stringify(plan).slice(0,300));
  for(const s of plan.sessions){
    assert.equal(s.feasible,true);
    const kwh=s.blocks.reduce((a,b)=>a+b.kwh,0);assert.ok(Math.abs(kwh-s.kwh)<0.05,'geleverde kWh = gevraagd');
    for(const b of s.blocks){const hours=(Date.parse(b.end)-Date.parse(b.start))/H;assert.ok(b.kwh/hours<=6.7+1e-6,`blok boven 6,7 kW: ${b.kwh/hours}`);}
  }
});

// --- Waargenomen laadvermogen (load balancing in HA kan het vermogen verlagen) ---
const {observedChargePower}=require('../agent/energy/charge-power.cjs');
function chargerHistory(values,{partial=0}={}){
  const h=new History(null,{clock:()=>NOW});
  values.forEach((w,i)=>{const t=Date.UTC(2026,11,10,0)+i*H;for(let q=0;q<4;q++)h.setQuarter('charger',t+q*Q,w);});
  for(let i=0;i<partial;i++){const t=Date.UTC(2026,11,12,0)+i*H;h.setQuarter('charger',t,6000);h.setQuarter('charger',t+Q,0);h.setQuarter('charger',t+2*Q,0);h.setQuarter('charger',t+3*Q,0);}
  return h;
}
test('waargenomen laadvermogen: mediaan van volledige laaduren, deels gebruikte uren en stand-by tellen niet mee',()=>{
  const r=observedChargePower(chargerHistory([...Array(10).fill(5000),...Array(10).fill(3000),...Array(10).fill(0)],{partial:6}),NOW,{maxKw:6.7});
  assert.equal(r.hours,20);assert.equal(r.medianKw,4);assert.equal(r.effectiveKw,4);assert.equal(r.quality,'limited');assert.ok(r.p25Kw<=r.medianKw&&r.p90Kw>=r.medianKw);
});
test('waargenomen laadvermogen: te weinig uren = geen cijfer; boven de bovengrens geldt de bovengrens',()=>{
  const few=observedChargePower(chargerHistory(Array(5).fill(5000)),NOW,{maxKw:6.7});assert.equal(few.effectiveKw,null);assert.equal(few.quality,'insufficient_history');
  const high=observedChargePower(chargerHistory(Array(30).fill(9000)),NOW,{maxKw:6.7});assert.equal(high.effectiveKw,6.7);assert.equal(high.exceedsMax,true);assert.equal(high.quality,'indicative');
  assert.equal(observedChargePower(new History(null,{clock:()=>NOW}),NOW).effectiveKw,null);
});
test('laadplan: met waargenomen 4 kW wordt 40 kWh niet meer als haalbaar voorgesteld; zonder waarneming geldt de bovengrens met een duidelijke aanname',()=>{
  const now=Date.parse('2026-12-16T20:00:00Z');
  const forecast=[];for(let i=0;i<10;i++)forecast.push({start_date:new Date(now+i*H).toISOString(),end_date:new Date(now+(i+1)*H).toISOString(),price:0.12});
  const entity={state:'0.12',last_updated:new Date(now-60000).toISOString(),attributes:{unit_of_measurement:'EUR/kWh',forecast}};
  const base={enabled:true,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:6.7,efficiency:0.9,exportValueEurKwh:null,priceMaxAgeMinutes:180,useObservedPower:true};
  const observed=observedChargePower(chargerHistory(Array(30).fill(4000)),NOW,{maxKw:6.7});
  const withObs=planSessions({priceEntity:entity,settings:{...base,observed},solar:null,now});
  assert.equal(withObs.powerBasis.source,'observed');assert.equal(withObs.powerBasis.usedKw,4);
  assert.equal(withObs.sessions.find(s=>s.kwh===30).feasible,true);assert.equal(withObs.sessions.find(s=>s.kwh===40).feasible,false,'40 kWh past niet in 10 uur bij 4 kW');
  assert.match(withObs.assumptions.join(' '),/waargenomen mediaan/);
  const none=planSessions({priceEntity:entity,settings:{...base,observed:observedChargePower(new History(null,{clock:()=>NOW}),NOW,{maxKw:6.7})},solar:null,now});
  assert.equal(none.powerBasis.source,'configured');assert.equal(none.powerBasis.usedKw,6.7);assert.match(none.assumptions.join(' '),/bovengrens.*te weinig laadhistorie/);
  assert.equal(none.sessions.find(s=>s.kwh===40).feasible,true);
  const off=planSessions({priceEntity:entity,settings:{...base,useObservedPower:false,observed},solar:null,now});assert.equal(off.powerBasis.usedKw,6.7);
});
test('advies: laadplan meldt de herkomst van het vermogen in de betrouwbaarheid',()=>{
  const v=buildView({agent:null,latest:latest(),decisions:[item({kind:'charge_plan',powerSource:'configured',powerUsedKw:6.7,savingBasis:'simulation',estimatedSavingEur:1,baselineCostEur:3,expectedCostEur:2})]},NOW);
  assert.ok(v.top.confidence.why.some(w=>/bovengrens, niet waargenomen/.test(w)));assert.equal(v.top.calculation.powerUsedKw,6.7);
});

// --- Betrouwbaarheid bij ontbrekende gaskosten (fixture toonde ten onrechte 'hoog') ---
test('ontbrekende gaskosten: totaalbetrouwbaarheid nooit hoog; maanddoel laag, budget hooguit matig, met uitleg',()=>{
  const l=latest({readings:{net:{quality:'measured'},charger:{quality:'measured'},price:{quality:'measured'},solar:{quality:'measured'},house:{quality:'measured'},electricityCostMonth:{quality:'measured'},gasCostMonth:{quality:'not_configured'}},costs:{complete:false,electricityMonth:150,gasMonth:null,targetEur:200}});
  const v=buildView({agent:{status:'active',heartbeat:iso(NOW-1000)},latest:l,decisions:[item({kind:'goal'}),item({kind:'budget'}),item({kind:'solar'})]},NOW);
  assert.equal(v.dataQuality.overall,'partial');assert.equal(v.reliability.level,'matig');assert.ok(v.reliability.reasons.some(r=>/Gaskosten/.test(r)),v.reliability.reasons.join('|'));
  const by=k=>v.active.find(x=>x.kind===k);
  assert.equal(by('goal').confidence.level,'laag');assert.equal(by('budget').confidence.level,'matig');assert.ok(by('budget').confidence.why.some(w=>/Gaskosten.*ontbreekt.*ondergrens/.test(w)));
  assert.notEqual(by('solar').confidence.level,'hoog','ook zonder eigen kostenafhankelijkheid niet hoog bij onvolledig geheel');
  assert.deepEqual(v.dataQuality.costs.missing,['Gaskosten (maand)']);
});
test('volledig en gemeten: wél hoog voor een niet-gesimuleerd advies',()=>{
  const v=buildView({agent:{status:'active',heartbeat:iso(NOW-1000)},latest:latest(),decisions:[item({kind:'solar'})]},NOW);
  assert.equal(v.reliability.level,'hoog');assert.equal(v.top.confidence.level,'hoog');
});
test('prijscontrole beïnvloedt betrouwbaarheid van laadadvies: onzeker → hooguit matig, ongeldig → laag',()=>{
  const mk=pv=>buildView({agent:null,latest:latest({priceValidation:pv}),decisions:[item({kind:'charge_timing'})]},NOW);
  assert.equal(mk({level:'uncertain',findings:[{severity:'warn',message:'Tijdzone ontbreekt'}]}).top.confidence.level,'matig');
  const bad=mk({level:'invalid',findings:[{severity:'error',message:'Eenheid onbekend'}]});assert.equal(bad.top.confidence.level,'laag');assert.equal(bad.reliability.level,'laag');
});

// --- A3: adviesroute voor de Home Assistant-brug (alleen loopback, alleen GET, alleen het weergavemodel) ---
const {createStatusServer}=require('../agent/status-server.cjs');
test('adviesroute: GET geeft alleen het weergavemodel; POST, vreemde Host en vreemde Origin worden geweigerd',async()=>{
  const store={data:{agent:{status:'active',heartbeat:iso(Date.now()-1000)},latest:latest({powerW:{net:918273},readings:{net:{quality:'measured',entityId:'sensor.geheim_p1'}},costs:{complete:false,electricityMonth:120,gasMonth:null,targetEur:200}}),
    decisions:[item({kind:'budget',createdAt:iso(Date.now()-60000),expiresAt:iso(Date.now()+3600000)})],observations:[{kind:'data_quality',source:'net'}],approvals:[],outcomes:[]}};
  const server=createStatusServer(store,'http://homeassistant.local:8123',0,{host:'127.0.0.1'});
  await new Promise(r=>server.once('listening',r));
  const port=server.address().port,url=`http://127.0.0.1:${port}/api/energiehuis_energy_agent/advice`;
  try{
    const res=await fetch(url);assert.equal(res.status,200);
    assert.match(res.headers.get('cache-control'),/no-store/);assert.equal(res.headers.get('access-control-allow-origin'),null,'geen CORS: de browser gaat via Home Assistant');
    const body=await res.json();
    assert.equal(body.schema,1);assert.equal(body.view.top.kind,'budget');assert.equal(body.costs.complete,false);assert.equal(body.costs.gasMonth,null);
    const text=JSON.stringify(body);for(const verboden of ['sensor.geheim_p1','918273','permissions','observations'])assert.ok(!text.includes(verboden),'ruwe gegevens horen er niet in: '+verboden);
    assert.equal((await fetch(url,{method:'POST'})).status,404);assert.equal((await fetch(url,{method:'PUT'})).status,404);
    assert.equal((await fetch(url,{headers:{Origin:'http://evil.example'}})).status,403);
    const raw=await new Promise(r=>{const q=http.request({host:'127.0.0.1',port,path:'/api/energiehuis_energy_agent/advice',headers:{host:'evil.example'}},x=>r(x.statusCode));q.end();});
    assert.equal(raw,403,'vreemde Host-header (DNS-rebinding)');
  }finally{await new Promise(r=>server.close(r));}
});

// --- Maandbudget en besparing zonder dubbeltelling ---
const {budgetOf,potentialSavings}=require('../agent/advice-view.cjs');
test('budget: bekend en volledig → status op basis van het maanddoel; prognose alleen indicatief bij volledige kosten',()=>{
  const full=budgetOf({costs:{targetEur:200,knownMonthly:120,complete:true},monthForecast:{quality:'indicative',monthlyForecast:190,rangeEur:[170,210]}});
  assert.equal(full.status,'op_koers');assert.equal(full.forecast.kind,'indicatief');assert.equal(full.note,null);
  assert.equal(budgetOf({costs:{targetEur:200,knownMonthly:170,complete:true}}).status,'let_op');
  assert.equal(budgetOf({costs:{targetEur:200,knownMonthly:205,complete:true}}).status,'overschreden');
});
test('budget: zonder gaskosten onvolledig, prognose hooguit ondergrens, zonder historie geen prognose',()=>{
  const lb=budgetOf({costs:{targetEur:200,knownMonthly:150,complete:false},monthForecast:{quality:'lower_bound',monthlyForecast:180,missing:['gas']}});
  assert.equal(lb.status,'onvolledig');assert.equal(lb.forecast.kind,'ondergrens');assert.match(lb.forecast.note,/gas ontbreekt/);assert.match(lb.note,/ondergrens/);
  assert.equal(budgetOf({costs:{targetEur:200,knownMonthly:150,complete:false},monthForecast:{quality:'insufficient_history'}}).forecast,null);
  // een "indicatieve" prognose wordt niet getoond als de kosten volgens de agent onvolledig zijn
  assert.equal(budgetOf({costs:{targetEur:200,knownMonthly:150,complete:false},monthForecast:{quality:'indicative',monthlyForecast:180}}).forecast,null);
  assert.equal(budgetOf({costs:{targetEur:200,knownMonthly:null,complete:false}}).status,'onbekend');assert.equal(budgetOf(null).status,'onbekend');
});
test('besparing: laadplannen voor dezelfde behoefte worden niet opgeteld; alleen het beste telt; gerealiseerd staat apart',()=>{
  const act=[{id:'a',kind:'charge_plan',title:'Persoonlijk',savingEur:1.5,savingBasis:'simulation'},{id:'b',kind:'charge_plan',title:'30 kWh',savingEur:1.2,savingBasis:'simulation'},{id:'c',kind:'charge_advice',title:'Scenario',savingEur:0.9,savingBasis:'simulation'},{id:'d',kind:'standby',title:'x',savingEur:null,savingBasis:'unknown'}];
  const s=potentialSavings(act,{estimatedRealisedEur:3.1,estimatedCount:2});
  assert.equal(s.possibleEur,1.5);assert.equal(s.items.filter(i=>i.counted).length,1);assert.equal(s.items.length,3);assert.ok(s.items.find(i=>i.id==='b').why.startsWith('Telt niet mee'));
  assert.equal(s.realised.eur,3.1);assert.ok(s.possibleEur+s.realised.eur!==s.possibleEur,'apart gehouden');
  assert.equal(potentialSavings([],{}).possibleEur,null);assert.equal(potentialSavings([{id:'x',kind:'charge_plan',title:'t',savingEur:2,savingBasis:'unknown'}],{}).possibleEur,null,'zonder simulatie geen bedrag');
});
test('weergavemodel bevat budget en besparing zonder dubbeltelling',()=>{
  const decisions=[item({kind:'charge_plan',title:'A',savingBasis:'simulation',estimatedSavingEur:1.5,baselineCostEur:4,expectedCostEur:2.5}),item({kind:'charge_plan',title:'B',savingBasis:'simulation',estimatedSavingEur:1.2,baselineCostEur:4,expectedCostEur:2.8})];
  const v=buildView({agent:null,latest:latest({costs:{complete:true,electricityMonth:100,knownMonthly:120,gasMonth:20,targetEur:200}}),decisions},NOW);
  assert.equal(v.budget.status,'op_koers');assert.equal(v.potentialSavings.possibleEur,1.5);
});
