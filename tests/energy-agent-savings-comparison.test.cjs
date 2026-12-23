'use strict';
// Voorspelde besparing naast gemeten uitkomst en referentie (direct laden).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {History,HOUR}=require('../agent/energy/history.cjs');
const {evaluateDue,compareSavings,notCounted}=require('../agent/energy/evaluation.cjs');
const {statusPayload}=require('../agent/status-server.cjs');
const {adviceFrom,savingsSummary}=require('../agent/intelligence.cjs');

const now=Date.parse('2026-12-12T06:00:00Z'),iso=t=>new Date(t).toISOString();
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const outcome=(extra={})=>({followed:'yes',method:'quarter_power_x_quarter_price',chargedKwh:33,actualCostEur:4,directCostEur:7,estimatedDifferenceEur:3,predictedSavingEur:3.5,predictedInputKwh:33,predictedSolarKwh:0,...extra});
const five=values=>values.map(v=>outcome({estimatedDifferenceEur:v}));
// Acht uur historie: vier dure uren, twee goedkope uren met 7 kW, twee dure uren. Gemeten 14 kWh, direct 5,60, werkelijk 1,40.
function measured(){
  const h=new History(null);
  for(let t=now-8*HOUR;t<now;t+=HOUR){const cheap=t>=now-4*HOUR&&t<now-2*HOUR;for(let q=0;q<4;q++){h.setQuarter('charger',t+q*900000,cheap?7000:0);h.setQuarter('price',t+q*900000,cheap?0.10:0.40);}}
  return h;
}
const plan=(id,kwh,inputKwh,saving,extra={})=>({id,kind:'charge_plan',createdAt:iso(now-8*HOUR),departAt:iso(now),kwh,inputKwh,solarKwh:0,estimatedSavingEur:saving,savingBasis:'simulation',blocks:[{start:iso(now-4*HOUR),end:iso(now-2*HOUR)}],...extra});

test('laadplan legt laadenergie en zonnedeel vooraf vast',()=>{
  const [p]=adviceFrom({at:iso(now),costs:{electricityMonth:null,knownMonthly:null},powerW:{charger:0},chargingPlan:{status:'ready',departAt:iso(now+HOUR),departDate:'2026-12-12',completeHorizon:true,
    sessions:[{kwh:30,feasible:true,costEur:4,directCostEur:7,savingEur:3,gridKwh:30,solarKwh:3,blocks:[{start:iso(now),end:iso(now+HOUR)}]}]}},{});
  assert.equal(p.kind,'charge_plan');assert.equal(p.inputKwh,33);assert.equal(p.solarKwh,3);
});
test('uitkomst bewaart de voorspelling van de best passende sessie en de gemeten referentie',()=>{
  const decisions=[plan('groot',40,44,9),plan('klein',13,14.4,4),plan('later',13,14,99,{createdAt:iso(now-7*HOUR)})];
  const before=JSON.stringify(decisions),[o]=evaluateDue(decisions,[],measured(),now+HOUR);
  assert.equal(o.id,'klein');assert.equal(o.followed,'yes');
  assert.equal(o.predictedSavingEur,4);assert.equal(o.predictedInputKwh,14.4);assert.equal(o.predictedSolarKwh,0);
  assert.equal(JSON.stringify(decisions),before);
  const c=savingsSummary(decisions,[o]).comparison;
  assert.equal(c.sessions,1);assert.equal(c.status,'insufficient_data');
  near(c.predictedSavingEur,4);near(c.measuredSavingEur,4.2);near(c.differenceEur,0.2);near(c.actualCostEur,1.4);near(c.referenceCostEur,5.6);
});
test('plan van vóór deze versie krijgt geen achteraf verzonnen voorspelling',()=>{
  const [o]=evaluateDue([plan('oud',13,undefined,4)],[],measured(),now+HOUR);
  assert.equal('predictedSavingEur' in o,false);
  const c=compareSavings([o]);
  assert.equal(c.sessions,0);assert.deepEqual(c.excluded,{'geen voorspelling vastgelegd':1});
});
test('zonder sessies blijven alle bedragen onbekend, niet nul',()=>{
  const c=compareSavings([]);
  for(const key of ['predictedSavingEur','measuredSavingEur','differenceEur','actualCostEur','referenceCostEur'])assert.equal(c[key],null);
  assert.equal(c.status,'insufficient_data');
});
test('niet-vergelijkbare sessies tellen niet mee en worden met reden gemeld',()=>{
  const c=compareSavings([outcome(),{followed:'unknown'},{followed:'not_charged',chargedKwh:0},outcome({followed:'partly'}),outcome({followed:'no'}),
    outcome({estimatedDifferenceEur:undefined}),outcome({predictedSolarKwh:10}),outcome({predictedSolarKwh:null}),outcome({chargedKwh:10})]);
  assert.equal(c.sessions,1);near(c.measuredSavingEur,3);
  assert.deepEqual(c.excluded,{'te weinig metingen van de laadpaal':1,'niet geladen':1,'plan niet of deels gevolgd':2,'metingen of kwartierprijzen onvolledig':1,'plan rekende met zonnestroom':1,'geen voorspelling vastgelegd':1,'andere hoeveelheid geladen dan gepland':1});
});
test('elke uitsluiting krijgt een toelichting, per reden en per sessie',()=>{
  const list=[outcome(),{followed:'unknown'},{followed:'not_charged'},outcome({followed:'no'}),outcome({estimatedDifferenceEur:undefined}),
    outcome({predictedSolarKwh:null}),outcome({predictedSolarKwh:10}),outcome({chargedKwh:10})];
  const c=compareSavings(list);
  assert.deepEqual(Object.keys(c.explanations),Object.keys(c.excluded));
  assert.equal(Object.keys(c.explanations).length,7);
  for(const text of Object.values(c.explanations))assert.ok(text?.length>20,String(text));
  assert.equal(notCounted(list[0]),null);
  const shown=statusPayload({data:{outcomes:list}},now).outcomes;
  assert.equal(shown[0].notCounted,null);
  assert.deepEqual(shown[3].notCounted,{reason:'plan niet of deels gevolgd',explanation:c.explanations['plan niet of deels gevolgd']});
  assert.equal('notCounted' in list[3],false,'opgeslagen uitkomsten blijven ongewijzigd');
});
test('conclusie volgt de metingen, niet de voorspelling',()=>{
  assert.equal(compareSavings(five([3,3,3,3])).status,'insufficient_data');
  assert.equal(compareSavings(five([3,2.5,3.5,3,2.8])).status,'supported');
  assert.equal(compareSavings(five([10,-6,1,-3,2])).status,'unclear');
  assert.equal(compareSavings(five([-1,-1.2,-0.8,-1,-1])).status,'not_supported');
  assert.equal(compareSavings(five([0,0,0,0,0])).status,'not_supported');
});
test('verliezen tellen mee en er is nooit een bewezen besparing',()=>{
  const s=savingsSummary([],five([3,3,3,3,-2]));
  near(s.comparison.measuredSavingEur,10);
  assert.equal(s.verifiedSavingEur,null);assert.equal(s.verifiedCount,0);
  assert.match(s.comparison.note,/berekend, niet gemeten/);
});

// ---- Regressies uit de Codex-review van d86c55a
const Q=900000;
function quarters(from,to,power,price){const h=new History(null);for(let t=from;t<to;t+=Q){const w=power(t),p=price(t);if(w!==null)h.setQuarter('charger',t,w);if(p!==null)h.setQuarter('price',t,p);}return h;}
const T=h=>Date.parse(`2026-12-12T${h}:00Z`);
const planOf=(id,from,to,start,end,kwh,saving)=>({id,kind:'charge_plan',createdAt:iso(from),departAt:iso(to),kwh,inputKwh:kwh,solarKwh:0,estimatedSavingEur:saving,blocks:[{start:iso(start),end:iso(end)}]});

test('P1-01 wisselende kwartierprijzen: vijf sessies van 1,75 kWh tegen € 0,40 besparen niets',()=>{
  const outcomes=[0,1,2,3,4].map(day=>{
    const from=T('02:00')+day*24*HOUR,to=from+HOUR;
    const h=quarters(from,to,t=>t===from?7000:0,t=>t===from?0.40:0.10);
    return evaluateDue([planOf('d'+day,from,to,from,from+Q,1.75,0)],[],h,to)[0];
  });
  const s=savingsSummary([],outcomes),c=s.comparison;
  assert.equal(c.sessions,5);near(c.actualCostEur,3.5);near(c.referenceCostEur,3.5);near(c.measuredSavingEur,0);near(s.estimatedRealisedEur,0);
  assert.equal(c.status,'not_supported');
});
test('P1-02 voorspelling, laadblokken en opvolging komen uit hetzelfde plan',()=>{
  const from=T('02:00'),to=T('06:00');
  const h=quarters(from,to,t=>t>=T('03:00')&&t<T('04:00')?7000:0,()=>0.25);
  const A=planOf('A',from,to,T('03:00'),T('05:00'),14,2),B=planOf('B',from,to,T('04:00'),T('05:00'),7,1);
  for(const list of [[A,B],[B,A]]){
    const [o]=evaluateDue(list,[],h,to);
    // De omvang past bij B, maar er is niet in het blok van B geladen: B is niet gevolgd en telt niet mee.
    assert.equal(o.id,'B');assert.equal(o.predictedSavingEur,1);assert.equal(o.shareInAdvice,0);assert.equal(o.followed,'no');
    assert.equal(compareSavings([o]).sessions,0);
  }
  // Een goedgekeurd plan blijft het beoordeelde plan, met de eigen voorspelling.
  const [a]=evaluateDue([A,B],[],h,to,[{id:'A',choice:'approved'}]);
  assert.equal(a.id,'A');assert.equal(a.followed,'yes');assert.equal(a.predictedSavingEur,2);assert.equal(a.predictedInputKwh,14);
  assert.deepEqual(compareSavings([a]).excluded,{'andere hoeveelheid geladen dan gepland':1});
});
test('referentie volgt de kwartierprijzen vanaf het advies, ook met een gedeeltelijk eerste kwartier',()=>{
  const from=T('02:05'),to=T('04:00');
  // 7 kW van 03:00 tot 03:30 = 3,5 kWh. Direct: 10 min x 0,40, 15 min x 0,20, 5 min x 0,60.
  const price=t=>t<T('02:15')?0.40:t<T('02:30')?0.20:t<T('03:00')?0.60:0.10;
  const h=quarters(T('02:00'),to,t=>t>=T('03:00')&&t<T('03:30')?7000:0,price);
  const [o]=evaluateDue([planOf('p',from,to,T('03:00'),T('03:30'),3.5,1)],[],h,to);
  near(o.chargedKwh,3.5);near(o.actualCostEur,0.35);near(o.directCostEur,7*(10*0.40+15*0.20+5*0.60)/60);
});
test('een ontbrekend kwartier geeft geen bedrag en nooit een zekere uitkomst',()=>{
  const from=T('02:00'),to=T('06:00'),p=planOf('p',from,to,T('03:00'),T('04:00'),7,1);
  const load=t=>t>=T('03:00')&&t<T('04:00')?7000:0,run=(power,price)=>evaluateDue([p],[],quarters(from,to,power,price),to)[0];
  assert.equal(run(load,()=>0.2).dataComplete,true);
  const gap=run(t=>t===T('03:15')?null:load(t),()=>0.2);
  assert.equal(gap.dataComplete,false);assert.equal(gap.actualCostEur,undefined);assert.equal(gap.estimatedDifferenceEur,undefined);
  assert.equal(run(t=>t===T('03:15')?null:0,()=>0.2).followed,'unknown');
  assert.equal(run(()=>0,()=>0.2).followed,'not_charged');
  // Prijs weg tijdens laden: geen bedrag. Prijs weg op een ander moment in het venster: ook geen bedrag, zoals gedocumenteerd.
  assert.equal(run(load,t=>t===T('03:15')?null:0.2).actualCostEur,undefined);
  assert.equal(run(load,t=>t===T('02:15')?null:0.2).directCostEur,undefined);
  assert.equal(run(load,t=>t===T('05:00')?null:0.2).estimatedDifferenceEur,undefined);
  near(run(load,()=>0.2).estimatedDifferenceEur,0);
});
test('uurgemiddelde uit statistieken en onaannemelijke prijzen gelden niet als kwartierprijs',()=>{
  const from=T('02:00'),to=T('04:00'),p=planOf('p',from,to,T('02:00'),T('03:00'),7,0);
  const h=quarters(from,to,t=>t<T('03:00')?7000:0,()=>null);
  for(let t=from;t<to;t+=Q)h.setQuarter('price',t,0.2,{origin:'statistiek'});
  assert.equal(evaluateDue([p],[],h,to)[0].actualCostEur,undefined);
  assert.equal(evaluateDue([p],[],quarters(from,to,t=>t<T('03:00')?7000:0,()=>2500000),to)[0].actualCostEur,undefined);
});
test('oude uitkomsten op uurgemiddelden tellen nergens meer mee',()=>{
  const s=savingsSummary([],[outcome({method:'hourly_power_x_hourly_price'})]);
  assert.equal(s.estimatedRealisedEur,null);assert.equal(s.comparison.sessions,0);
});
test('P1-03 opvolging telt de werkelijke overlapduur, ook rond de grens van 80%',()=>{
  const from=T('04:00'),to=T('08:00'),h=quarters(from,to,()=>8000,()=>0.25);
  const run=(...blocks)=>evaluateDue([{...planOf('p',from,to,from,to,32,1),blocks:blocks.map(([a,b])=>({start:iso(a),end:iso(b)}))}],[],h,to)[0];
  // Codex-geval: 181 van 240 minuten = 75,42%, niet 13 van 16 kwartieren = 81,25%.
  const o=run([from,T('07:01')]);
  near(o.shareInAdvice,181/240);assert.equal(o.followed,'partly');
  assert.equal(compareSavings([o]).sessions,0);assert.deepEqual(compareSavings([o]).excluded,{'plan niet of deels gevolgd':1});
  // 80% van 240 minuten is 192 minuten: 07:12.
  for(const [end,followed,sessions] of [['07:11','partly',0],['07:12','yes',1],['07:13','yes',1]]){
    const x=run([from,T(end)]);assert.equal(x.followed,followed,end);assert.equal(compareSavings([x]).sessions,sessions,end);
  }
  // Ook een blok dat midden in een kwartier begint, losse blokken en overlappende blokken tellen naar echte duur.
  near(run([T('04:59'),to]).shareInAdvice,181/240);
  near(run([T('04:05'),T('04:10')],[T('04:12'),T('04:14')]).shareInAdvice,7/240);
  near(run([T('05:00'),T('06:00')],[T('05:30'),T('06:10')]).shareInAdvice,70/240);
  // 40%-grens: 96 minuten.
  assert.equal(run([from,T('05:35')]).followed,'no');assert.equal(run([from,T('05:36')]).followed,'partly');
});
test('referentievermogen is het hoogste gemeten kwartiervermogen, niet het gemiddelde',()=>{
  const from=T('02:00'),to=T('05:00');
  // Geladen: 1 uur 4 kW en 1 uur 8 kW = 12 kWh. Referentie: 1,5 uur op 8 kW vanaf 02:00.
  const h=quarters(from,to,t=>t<T('03:00')?0:t<T('04:00')?4000:8000,t=>t<T('03:00')?0.40:t<T('03:30')?0.20:0.10);
  const [o]=evaluateDue([planOf('p',from,to,T('03:00'),to,12,1)],[],h,to);
  assert.equal(o.referencePowerKw,8);near(o.directCostEur,8*0.40+4*0.20);near(o.actualCostEur,2*0.20+2*0.10+8*0.10);
});
test('doorgetrokken recorderwaarde telt niet als meting: geen bedrag en geen conclusie',()=>{
  // Codex P1-04: één doorgetrokken kwartier in het laadvermogen of de prijs gaf een volledig gemeten sessie.
  const from=T('02:00'),to=T('06:00'),decision=planOf('p',from,to,T('04:00'),T('05:00'),8,2.4);
  const run=(channel,origin,times=[T('04:15')])=>{
    const h=quarters(from,to,t=>t>=T('04:00')&&t<T('05:00')?8000:0,t=>t<T('04:00')?0.40:0.10);
    if(channel)for(const t of times)h.setQuarter(channel,t,h.quarters(channel,t,t+Q).get(t).value,{origin});
    return evaluateDue([decision],[],h,to)[0];
  };
  // Dezelfde sessie telt wel mee met live metingen en met echte recordermetingen.
  for(const o of [run(),run('charger','recorder'),run('price','recorder')]){assert.equal(o.dataComplete,true);near(o.estimatedDifferenceEur,2.4);assert.equal(compareSavings([o]).sessions,1);}
  for(const [channel,complete] of [['charger',false],['price',true]])for(const at of ['02:00','04:15','05:45']){
    const o=run(channel,'recorder_held',[T(at)]),label=channel+' '+at;
    assert.equal(o.dataComplete,complete,label);
    for(const key of ['actualCostEur','directCostEur','estimatedDifferenceEur'])assert.equal(key in o,false,label);
    const c=compareSavings([o]);assert.equal(c.sessions,0,label);assert.equal(c.measuredSavingEur,null,label);
  }
  // Is meer dan 20% van het laadvermogen doorgetrokken, dan is ook de opvolging onbekend.
  assert.equal(run('charger','recorder_held',['02:00','02:15','02:30','02:45'].map(T)).followed,'unknown');
  // Een nieuwe live meting vervangt de doorgetrokken waarde.
  const h=quarters(from,to,()=>8000,()=>0.10);h.setQuarter('price',from,0.1,{origin:'recorder_held'});h.setQuarter('price',from,0.1);
  assert.equal('estimatedDifferenceEur' in evaluateDue([decision],[],h,to)[0],true);
});
