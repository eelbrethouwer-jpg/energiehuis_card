'use strict';
// Zesde ronde (review 14-12 17:51): PRODUCT-05 en ENERGY-11.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');
const {trackAccuracy}=require('../agent/energy/forecast.cjs');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h6-'));
const clean=d=>fs.rmSync(d,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const NOW=Date.parse('2026-12-14T12:00:00Z'),H=3600000;
const data=()=>({private:false,branch:'main',head:{sha:'a'.repeat(40),date:'2026-12-01T00:00:00Z'},pulls:[{number:1,title:'GEHEIME-TITEL',draft:false,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-02T00:00:00Z'}],release:null,status:null});
const open=(dir,repos,extra={},cfg={},readerError=null,clock={now:NOW})=>{
  fs.writeFileSync(path.join(dir,'product-state.json'),JSON.stringify({schema:1,snapshot:null,previous:null,lastReportAt:new Date(NOW-H).toISOString(),status:'degraded',limitedUntil:null,repos,...extra}));
  const calls=[];
  const agent=new ProductAgent({config:productConfig({repositories:['o/r'],stateDir:dir,...cfg}),reader:{repository:async(...a)=>{calls.push(a);if(readerError)throw readerError;return {...data(),name:'o/r'};}},clock:()=>clock.now,logger:{error(){}},sleep:async()=>{}});
  return {agent,calls,clock};
};

test('PRODUCT-05 een beschadigde nextAttempt bij een recent rapport en een API-fout laat de herhaalpoging niet verdwijnen',async()=>{
  const dir=temp();
  try{
    const err=Object.assign(Error('HTTP 500'),{transient:false});
    const bad={failures:2,lastSuccess:new Date(NOW-3*H).toISOString(),lastFailure:new Date(NOW-H).toISOString(),error:'HTTP 500',nextAttempt:'ooit',private:false,data:data()};
    const {agent,calls,clock}=open(dir,{'o/r':bad},{},{},err);
    const r=agent.state.repos['o/r'];
    assert.ok(Number.isFinite(Date.parse(r.nextAttempt)),'gecontroleerde nieuwe poging gepland, niet null: '+r.nextAttempt);
    assert.ok(Date.parse(r.nextAttempt)>NOW,'in de toekomst (backoff), geen directe storm');assert.equal(agent.due(),false,'nog niet nu');
    clock.now=Date.parse(r.nextAttempt)+1000;assert.equal(agent.due(),true,'na de backoff is de repository weer aan de beurt');
    // Echt uitvoeren na herstart: de reader wordt aangeroepen en de storing blijft zichtbaar (rapport blijft degraded).
    await assert.rejects(agent.run(),/Geen enkele repository/);assert.equal(calls.length,1,'reader is aangeroepen');
  }finally{clean(dir);}
});

test('PRODUCT-05 een beschadigde planning zonder eerdere fout plant geen onnodige poging',()=>{
  const dir=temp();
  try{
    const {agent}=open(dir,{'o/r':{failures:0,lastSuccess:new Date(NOW-H).toISOString(),lastFailure:null,error:null,nextAttempt:'kapot',private:false,data:data()}});
    assert.equal(agent.state.repos['o/r'].nextAttempt,null);
  }finally{clean(dir);}
});

test('PRODUCT-05 ontbrekende of ongeldige privacyclassificatie: geen eerdere data in het rapport, ook niet bij een mislukte ophaalronde',async()=>{
  for(const label of ['ontbreekt','ongeldig']){
    const dir=temp();
    try{
      const rec={failures:0,lastSuccess:new Date(NOW-H).toISOString(),lastFailure:null,error:null,nextAttempt:null,data:{...data(),private:undefined}};
      if(label==='ongeldig')rec.private='misschien';else delete rec.private;
      delete rec.data.private;
      const {agent}=open(dir,{'o/r':rec},{},{},Object.assign(Error('HTTP 500'),{transient:false}),{now:NOW});
      // Eerste run mislukt volledig → bij totale uitval blijft het vorige rapport staan; draai met een tweede (publieke) repository zodat een rapport ontstaat.
      const second=new ProductAgent({config:productConfig({repositories:['o/r','o/open'],stateDir:dir}),reader:{repository:async(name)=>{if(name==='o/r')throw Object.assign(Error('HTTP 500'),{transient:false});return {...data(),pulls:[{number:7,title:'OPENBAAR',draft:false,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-02T00:00:00Z'}],name,private:false};}},clock:()=>NOW,logger:{error(){}},sleep:async()=>{}});
      const out=await second.run();
      assert.doesNotMatch(out.text,/GEHEIME-TITEL|o\/r\b/,label+': onbekende zichtbaarheid wordt niet getoond');assert.match(out.text,/o\/open/);
    }finally{clean(dir);}
  }
});

test('ENERGY-11 een lopende of toekomstige maand met actualEur blijft nergens rauw staan: onbevestigd, origineel bewaard',()=>{
  const memory={forecasts:{'2026-11':{madeAt:'2026-11-05T00:00:00Z',forecastEur:100,complete:true,actualEur:97,components:['electricity']},
    '2026-12':{madeAt:'2026-12-05T00:00:00Z',forecastEur:100,complete:true,actualEur:50,components:['electricity']},'2027-02':{madeAt:'2026-12-05T00:00:00Z',forecastEur:1,actualEur:2}}};
  const out=trackAccuracy(memory,{quality:'indicative'},{data:{months:{}}},Date.parse('2026-12-14T10:00:00Z'),'2026-12');
  for(const e of out){assert.equal(e.realisation,'legacy_unconfirmed',e.month);assert.equal(e.confirmed,false);assert.equal(e.actualEur,undefined,e.month+': geen rauwe actualEur in de uitvoer');assert.ok(Number.isFinite(e.legacyActualEur));}
  assert.equal(memory.forecasts['2026-12'].actualEur,50,'origineel bewaard');assert.equal(memory.forecasts['2027-02'].actualEur,2);
});

test('ENERGY-11 geen enkel gebruiker-zichtbaar onderdeel leest actualEur rechtstreeks (UI, status, rapporten)',()=>{
  const root=path.resolve(__dirname,'..');
  const hits=[];
  const scan=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory()){if(!['node_modules','.git','tests','evidence'].includes(e.name))scan(p);}else if(/\.(cjs|js|mjs)$/.test(e.name)&&!/energy_agent_app/.test(p)&&fs.readFileSync(p,'utf8').includes('actualEur'))hits.push(path.relative(root,p).split(path.sep).join('/'));}};
  scan(path.join(root,'agent'));
  assert.deepEqual(hits,['agent/energy/forecast.cjs'],'alleen de forecastmodule kent actualEur (en toont hem als legacy)');
  for(const f of ['agent/ui.cjs','agent/status-server.cjs'])assert.doesNotMatch(fs.readFileSync(path.join(root,f),'utf8'),/actualEur/);
});

test('PRODUCT-05 (hardening) een repository met fout of mislukkingen maar zonder nextAttempt (null of ontbrekend) krijgt een gecontroleerde nieuwe poging',()=>{
  for(const [label,patch] of [['null',{nextAttempt:null}],['ontbreekt',{}]]){
    const dir=temp();
    try{
      const rec={failures:2,lastSuccess:new Date(NOW-3*H).toISOString(),lastFailure:new Date(NOW-H).toISOString(),error:'HTTP 500',private:false,data:data(),...patch};
      const {agent}=open(dir,{'o/r':rec});
      const r=agent.state.repos['o/r'];assert.ok(Number.isFinite(Date.parse(r.nextAttempt))&&Date.parse(r.nextAttempt)>NOW,label+': '+r.nextAttempt);
      assert.equal(fs.readdirSync(dir).filter(n=>n.startsWith('product-state.json.invalid-')).length,1,'origineel bewaard');
    }finally{clean(dir);}
  }
  const dir=temp();
  try{const {agent}=open(dir,{'o/r':{failures:0,lastSuccess:new Date(NOW-H).toISOString(),lastFailure:null,error:null,nextAttempt:null,private:false,data:data()}});assert.equal(agent.state.repos['o/r'].nextAttempt,null,'gezonde repository blijft ongewijzigd');}finally{clean(dir);}
});
