'use strict';
// Vijfde ronde (na herstelronde 4): CORE-03 definitief — semantische validatie van opgeslagen Product-records en maandsleutels.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');
const {forecastMonthKey,trackAccuracy}=require('../agent/energy/forecast.cjs');
const {History}=require('../agent/energy/history.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h5-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const NOW=Date.parse('2026-12-14T12:00:00Z'),H=3600000;
const kept=(dir,prefix)=>fs.readdirSync(dir).filter(n=>n.startsWith(prefix));
const data=()=>({private:false,branch:'main',head:{sha:'a'.repeat(40),date:'2026-12-01T00:00:00Z'},pulls:[{number:1,title:'x',draft:false,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-02T00:00:00Z'}],release:null,status:null});
const record=extra=>({failures:0,lastSuccess:'2026-12-10T00:00:00Z',lastFailure:null,error:null,nextAttempt:null,private:false,data:data(),...extra});
const open=(dir,repos,extra={})=>{
  const raw=JSON.stringify({schema:1,snapshot:null,previous:null,lastReportAt:null,status:'idle',limitedUntil:null,repos,...extra});
  fs.writeFileSync(path.join(dir,'product-state.json'),raw);
  return {raw,agent:new ProductAgent({config:productConfig({repositories:['o/r'],stateDir:dir}),reader:{repository:async()=>{throw Error('niet gebruikt');}},clock:()=>NOW,logger:{error(){}},sleep:async()=>{}})};
};

test('CORE-03 een beschadigd Product-record: alleen het kapotte veld wordt hersteld, de rest blijft',()=>{
  const cases={'failures negatief':[{failures:-3},r=>r.failures===0],'failures tekst':[{failures:'veel'},r=>r.failures===0],'failures gigantisch':[{failures:1e9},r=>r.failures===0],
    'failures kommagetal':[{failures:1.5},r=>r.failures===0],'nextAttempt onzin':[{nextAttempt:'ooit'},r=>r.nextAttempt===null],'nextAttempt getal':[{nextAttempt:5},r=>r.nextAttempt===null],
    'lastSuccess onzin':[{lastSuccess:{}},r=>r.lastSuccess===null],'lastFailure onzin':[{lastFailure:'x'},r=>r.lastFailure===null],'error object':[{error:{}},r=>r.error===null],
    'private tekst':[{private:'nee'},r=>r.private===undefined||r.private===true]};
  for(const [label,[patch,check]] of Object.entries(cases)){
    const dir=temp();
    try{
      const {raw,agent}=open(dir,{'o/r':record(patch)});
      const r=agent.state.repos['o/r'];
      assert.ok(check(r),label+' → '+JSON.stringify(r));
      assert.deepEqual(r.data,data(),label+': geldige gegevens blijven behouden');
      assert.doesNotThrow(()=>agent.due(),label);
      assert.equal(fs.readFileSync(path.join(dir,kept(dir,'product-state.json.invalid-')[0]),'utf8'),raw,label+': origineel bewaard');
    }finally{clean(dir);}
  }
});

test('CORE-03 een onbekende privacyclassificatie telt als privé (fail-closed), een tekst als nextAttempt blokkeert de scheduler niet',()=>{
  const dir=temp();
  try{
    const {agent}=open(dir,{'o/r':record({private:'nee',nextAttempt:'2026-13-45T99:99:99Z'})});
    const r=agent.state.repos['o/r'];
    assert.equal(r.private,true);assert.equal(r.nextAttempt,null);
    assert.equal(agent.due(),true,'geen rapport ooit gemaakt');
  }finally{clean(dir);}
});

test('CORE-03 beschadigde limitedUntil of lastReportAt blokkeert de agent niet permanent',()=>{
  for(const extra of [{limitedUntil:'morgen'},{limitedUntil:12345},{lastReportAt:'gisteren'}]){
    const dir=temp();
    try{
      const {agent}=open(dir,{'o/r':record()},extra);
      assert.equal(agent.state.limitedUntil??null,null);assert.ok(agent.state.lastReportAt===null);
      assert.equal(agent.due(),true,JSON.stringify(extra));
    }finally{clean(dir);}
  }
});

test('CORE-03 een geldig record en een verwijderd opgeslagen limiet blijven ongewijzigd en zonder herstel',()=>{
  const dir=temp();
  try{
    const good=record({failures:3,nextAttempt:new Date(NOW+H).toISOString(),lastFailure:'2026-12-14T11:00:00Z',error:'HTTP 500'});
    const {agent}=open(dir,{'o/r':good},{limitedUntil:new Date(NOW+H).toISOString()});
    assert.deepEqual(agent.state.repos['o/r'],good);assert.equal(kept(dir,'product-state.json.invalid-').length,0);
    assert.equal(agent.due(),false,'limiet loopt nog');
  }finally{clean(dir);}
});

test('CORE-03 een onbekend toekomstig Product-schema wordt niet aangeraakt',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'product-state.json'),raw=JSON.stringify({schema:2,repos:{'o/r':{failures:-1}}});
    fs.writeFileSync(file,raw);
    assert.throws(()=>new ProductAgent({config:productConfig({repositories:['o/r'],stateDir:dir}),reader:{},clock:()=>NOW,logger:{error(){}}}),/Unsupported/);
    assert.equal(fs.readFileSync(file,'utf8'),raw);assert.deepEqual(fs.readdirSync(dir),['product-state.json']);
  }finally{clean(dir);}
});

test('CORE-03 maandsleutels: alleen echte maanden (2026-99 en 2026-00 zijn ongeldig)',()=>{
  for(const bad of ['2026-99','2026-00','2026-13','abcd-01','2026-1','']) assert.equal(forecastMonthKey(bad),false,bad);
  for(const ok of ['2026-01','2026-12','1999-06']) assert.equal(forecastMonthKey(ok),true,ok);
  const dir=temp();
  try{
    const file=path.join(dir,'h.json');
    fs.writeFileSync(file,JSON.stringify({schema:1,hours:{},days:{'2026-02-31':{electricityCostToday:1},'2026-12-01':{electricityCostToday:1}},months:{'2026-99':{electricityMonth:5},'2026-11':{electricityMonth:6}},backfilledAt:null}));
    const h=new History(file);
    assert.deepEqual(Object.keys(h.data.months),['2026-11']);assert.deepEqual(Object.keys(h.data.days),['2026-12-01']);
    assert.equal(kept(dir,'h.json.invalid-').length,1,'origineel bewaard');
  }finally{clean(dir);}
});

test('ENERGY-06 een oude actualEur wordt als legacy/onbevestigd getoond, de oorspronkelijke waarde blijft in het geheugen',()=>{
  const memory={forecasts:{'2026-09':{madeAt:'2026-09-05T00:00:00Z',forecastEur:100,complete:true,actualEur:97,components:['electricity']},
    '2026-12':{madeAt:'2026-12-05T00:00:00Z',forecastEur:100,complete:true,actualEur:50,components:['electricity']}}};
  const out=trackAccuracy(memory,{quality:'indicative'},{data:{months:{}}},Date.parse('2026-12-14T10:00:00Z'),'2026-12');
  const old=out.find(x=>x.month==='2026-09');
  assert.equal(old.realisation,'legacy_unconfirmed');assert.equal(old.confirmed,false);assert.equal(old.actualEur,undefined,'niet als definitief getoond');assert.equal(old.legacyActualEur,97);
  assert.equal(memory.forecasts['2026-09'].actualEur,97,'oorspronkelijke waarde bewaard');
  // (ronde 6, ENERGY-11: ook de lopende maand is een onbevestigde legacy-claim; zie herstel6.test.cjs)
  assert.equal(out.find(x=>x.month==='2026-12').realisation,'legacy_unconfirmed');
});
test('ENERGY-06 een afgelopen maand wordt nooit "definitief": alleen geschat, gedeeltelijk of niet vergelijkbaar',()=>{
  const memory={forecasts:{'2026-10':{madeAt:'2026-10-05T00:00:00Z',forecastEur:100,complete:true,components:['electricity'],fixedEur:0}}};
  const history={data:{months:{'2026-10':{electricityMonth:95,electricityMonthAt:'2026-10-31T22:50:00.000Z'}}}};
  const [e]=trackAccuracy(memory,{quality:'indicative'},history,Date.parse('2026-11-02T10:00:00Z'),'2026-11');
  assert.ok(['estimated_final','partial','not_comparable'].includes(e.realisation));assert.equal(e.actualEur,undefined);
});
