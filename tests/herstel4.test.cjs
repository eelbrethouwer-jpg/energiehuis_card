'use strict';
// Vierde ronde na de nachtreview van 14-12-2026 04:00: CORE-03 (semantische schade in geneste opslag).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {JsonStore,EnergyAgent,validateConfig}=require('../agent/lib.cjs');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h4-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const NOW=Date.parse('2026-12-14T06:00:00Z');
const kept=(dir,prefix)=>fs.readdirSync(dir).filter(n=>n.startsWith(prefix));
const energyState=extra=>JSON.stringify({schema:1,agent:{},observations:[],decisions:[],approvals:[],outcomes:[],memory:{},...extra});
const analyse=async dir=>{
  const file=path.join(dir,'agent-state.json'),store=new JsonStore(file);
  store.loadOrRecover();
  // Hetzelfde pad als de service: opslag laden en daarna een prognose bijhouden.
  const {trackAccuracy}=require('../agent/energy/forecast.cjs');
  const history={data:{months:{'2026-10':{electricityMonth:95,electricityMonthAt:'2026-10-31T23:50:00.000Z'}}}};
  return {store,run:()=>trackAccuracy(store.data.memory,{quality:'indicative',fixedIncluded:false},history,Date.parse('2026-11-02T10:00:00Z'),'2026-11')};
};

test('CORE-03 een prognose met willekeurige inhoud passeert de opslagcontrole niet en crasht trackAccuracy niet',async()=>{
  for(const [label,forecast] of [['components als getal',{madeAt:'2026-10-05T00:00:00Z',forecastEur:100,complete:true,components:123}],
    ['componenten met objecten',{madeAt:'2026-10-05T00:00:00Z',forecastEur:100,complete:true,components:[{}]}],
    ['bedrag als tekst',{madeAt:'2026-10-05T00:00:00Z',forecastEur:'100',complete:true,components:['electricity']}],
    ['lege prognose',{}],['complete als tekst',{madeAt:'2026-10-05T00:00:00Z',forecastEur:100,complete:'ja',components:['electricity']}]]){
    const dir=temp();
    try{
      const raw=energyState({memory:{forecasts:{'2026-10':forecast}}});
      fs.writeFileSync(path.join(dir,'agent-state.json'),raw);
      const {store,run}=await analyse(dir);
      assert.doesNotThrow(run,label);
      assert.equal(store.data.memory.forecasts['2026-10'],undefined,label+': beschadigde prognose vervalt');
      const files=kept(dir,'agent-state.json.invalid-');
      assert.equal(files.length,1,label+': origineel bewaard');
      assert.equal(fs.readFileSync(path.join(dir,files[0]),'utf8'),raw,label+': origineel ongewijzigd');
    }finally{clean(dir);}
  }
});

test('CORE-03 een goede prognose en een ouder record zonder componenten blijven ongewijzigd',async()=>{
  const dir=temp();
  try{
    const good={madeAt:'2026-10-05T00:00:00Z',forecastEur:100,complete:true,components:['electricity','gas'],fixedEur:5,fixedIncluded:false};
    const legacy={madeAt:'2026-09-05T00:00:00Z',forecastEur:90,complete:true};
    fs.writeFileSync(path.join(dir,'agent-state.json'),energyState({memory:{forecasts:{'2026-10':good,'2026-09':legacy}}}));
    const {store}=await analyse(dir);
    assert.deepEqual(store.data.memory.forecasts,{'2026-10':good,'2026-09':legacy});
    assert.equal(kept(dir,'agent-state.json.invalid-').length,0,'geen herstel nodig');
  }finally{clean(dir);}
});

test('CORE-03 beschadigde uitkomsten, agentstatus en voorstelblokken geven geen crash en bewaren het origineel',()=>{
  for(const [label,extra] of [['uitkomst met tekst als bedrag',{outcomes:[{id:'a',actualCostEur:'x'}]}],
    ['agent met status als object',{agent:{status:{}}}],['agent met heartbeat als getal',{agent:{status:'running',heartbeat:5}}],
    ['uitkomst zonder id',{outcomes:[{followed:'yes'}]}]]){
    const dir=temp();
    try{
      const file=path.join(dir,'agent-state.json'),raw=energyState(extra);
      fs.writeFileSync(file,raw);
      const store=new JsonStore(file);
      assert.doesNotThrow(()=>store.loadOrRecover(),label);
      assert.equal(kept(dir,'agent-state.json.invalid-').length,1,label+': origineel bewaard');
      assert.equal(fs.readFileSync(path.join(dir,kept(dir,'agent-state.json.invalid-')[0]),'utf8'),raw);
      assert.doesNotThrow(()=>new EnergyAgent({config:validateConfig({homeAssistantUrl:'http://127.0.0.1:1',entities:{}}),reader:{},store}),label);
    }finally{clean(dir);}
  }
});

test('CORE-03 een onbekend toekomstig schema wordt niet aangeraakt',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'agent-state.json'),raw=JSON.stringify({schema:2,memory:{forecasts:{'2026-10':{components:123}}}});
    fs.writeFileSync(file,raw);
    assert.throws(()=>new JsonStore(file).loadOrRecover(),/Unsupported/);
    assert.equal(fs.readFileSync(file,'utf8'),raw);assert.deepEqual(fs.readdirSync(dir),['agent-state.json']);
  }finally{clean(dir);}
});

const productAgent=(dir,state)=>{
  fs.writeFileSync(path.join(dir,'product-state.json'),JSON.stringify({schema:1,...state}));
  return new ProductAgent({config:productConfig({repositories:['o/r'],stateDir:dir}),reader:{repository:async()=>{throw Error('niet gebruikt');}},clock:()=>NOW,logger:{error(){}},sleep:async()=>{}});
};
const goodData=()=>({private:false,branch:'main',head:{sha:'a'.repeat(40),date:'2026-12-01T00:00:00Z'},pulls:[{number:1,title:'x',draft:false,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-02T00:00:00Z'}],release:null,status:null});

test('CORE-03 Product: een beschadigde momentopname geeft geen crash in het rapport en bewaart het origineel',async()=>{
  const damage={'pulls met objecten':{snapshot:{'o/r':{sha:'abc',pulls:[{}],release:null,complete:true,private:false}}},
    'pulls met tekst':{snapshot:{'o/r':{sha:'abc',pulls:['x'],release:null,complete:true,private:false}}},
    'sha als getal':{snapshot:{'o/r':{sha:5,pulls:[1],release:null,complete:true,private:false}}},
    'release als object':{snapshot:{'o/r':{sha:'abc',pulls:[1],release:{},complete:true,private:false}}}};
  for(const [label,state] of Object.entries(damage)){
    const dir=temp();
    try{
      const agent=productAgent(dir,{...state,previous:{at:'2026-12-01T00:00:00Z',snapshot:state.snapshot},lastReportAt:'2026-12-01T00:00:00Z',status:'ok',repos:{'o/r':{failures:0,data:goodData()}}});
      assert.equal(agent.state.snapshot['o/r'],undefined,label+': beschadigde momentopname vervalt');
      assert.equal(agent.state.previous,null,label+': beschadigde vorige momentopname vervalt');
      assert.equal(kept(dir,'product-state.json.invalid-').length,1,label+': origineel bewaard');
      const {buildReport,snapshot}=require('../agent/product/report.cjs');
      assert.doesNotThrow(()=>buildReport({entries:[{name:'o/r',data:goodData(),private:false}],previous:agent.state.snapshot,previousAt:null,now:NOW}),label);
    }finally{clean(dir);}
  }
});

test('CORE-03 Product: beschadigde bewaarde repositorygegevens geven geen crash',()=>{
  const {buildReport}=require('../agent/product/report.cjs');
  for(const [label,patch] of [['hoofd als tekst',{head:'x'}],['pulls met tekst',{pulls:['x']}],['status als getal',{status:5}],['release als tekst',{release:'v1'}],['datum als object',{head:{sha:'a',date:{}}}]]){
    const dir=temp();
    try{
      const agent=productAgent(dir,{repos:{'o/r':{failures:0,data:{...goodData(),...patch}}}});
      assert.equal(agent.state.repos['o/r'].data,null,label+': onbruikbare gegevens vervallen');
      assert.equal(kept(dir,'product-state.json.invalid-').length,1,label);
      assert.doesNotThrow(()=>buildReport({entries:[{name:'o/r',error:'x',private:false}],now:NOW}),label);
    }finally{clean(dir);}
  }
});

test('CORE-03 Product: een goede momentopname blijft ongewijzigd en zonder herstel',()=>{
  const dir=temp();
  try{
    const snap={'o/r':{sha:'abc',pulls:[1,2],release:'v1',complete:true,private:false}};
    const agent=productAgent(dir,{snapshot:snap,previous:{at:'2026-12-01T00:00:00Z',snapshot:snap},lastReportAt:'2026-12-01T00:00:00Z',status:'ok',limitedUntil:null,repos:{'o/r':{failures:0,data:goodData()}}});
    assert.deepEqual(agent.state.snapshot,snap);assert.equal(kept(dir,'product-state.json.invalid-').length,0);
  }finally{clean(dir);}
});

test('CORE-03 Quality: een uitvoering met beschadigde resultaten wordt hersteld met behoud van het origineel',()=>{
  const {QualityAgent,validateConfig:qc}=require('../agent/quality/agent.cjs');
  const dir=temp();
  try{
    fs.writeFileSync(path.join(dir,'quality-state.json'),'');fs.rmSync(path.join(dir,'quality-state.json'));
    const raw=JSON.stringify({schema:1,runs:[{name:'repo',sha:'a',results:[{id:'t',verdict:'pass'}]},{name:'repo',sha:'b',results:'kapot'},{name:'repo',sha:'c',results:[{id:5}]},null]});
    fs.writeFileSync(path.join(dir,'quality-state.json'),raw);
    const agent=new QualityAgent({adapter:{},logger:{error(){}},config:qc({stateDir:dir,repositories:[{name:'repo',path:dir,commands:[{id:'t',argv:['node','t.cjs']}]}]})});
    assert.deepEqual(agent.state.runs.map(r=>r.sha),['a']);
    const files=kept(dir,'quality-state.json.invalid-');
    assert.equal(files.length,1);assert.equal(fs.readFileSync(path.join(dir,files[0]),'utf8'),raw);
  }finally{clean(dir);}
});

// QUALITY-01 (voorbereiding op de echte proef): opruimen alleen onder de werkerlock en alleen van de eigen eigenaar.
const {ContainerAdapter,validateIsolation,attest}=require('../agent/quality/isolation.cjs');
const fixture=path.join(__dirname,'fixtures-agent','fake-runtime.cjs');
const IMAGE='node@sha256:'+'a'.repeat(64);
const adapterFor=(mode,log,owner)=>new ContainerAdapter(validateIsolation({provider:'container',image:IMAGE}),{runtimeArgv:[process.execPath,fixture,mode,log],owner});
const commands=log=>fs.readFileSync(log,'utf8').trim().split('\n').map(l=>JSON.parse(l));

test('QUALITY-01 de destructieve opruimstap weigert buiten de werkerlock',async()=>{
  const dir=temp();
  try{
    const log=path.join(dir,'log'),adapter=adapterFor('sealed',log,'agent-a');
    await assert.rejects(adapter.prepare(path.join(dir,'home')),/buiten de werkerlock/);
    assert.equal(fs.existsSync(log),false,'geen enkele runtime-opdracht uitgevoerd');
    await adapter.exclusive(()=>adapter.prepare(path.join(dir,'home')));
    assert.ok(commands(log).some(c=>c[0]==='ps'),'binnen de lock wel');
  }finally{clean(dir);}
});

test('QUALITY-01 attest en een tweede exclusive-aanroep binnen de lock wachten niet op zichzelf',async()=>{
  const dir=temp();
  try{
    const adapter=adapterFor('sealed',path.join(dir,'log'),'agent-a');
    const inner=await adapter.exclusive(()=>adapter.exclusive(async()=>'binnen'));
    assert.equal(inner,'binnen');
    // attest zonder zelf de lock te nemen werkt (neemt hem zelf) en is geen route om te ruimen zonder lock.
    const proof=await attest(adapter);
    assert.equal(proof.ok,true,JSON.stringify(proof.failures));
  }finally{clean(dir);}
});

test('QUALITY-01 twee eigenaars op dezelfde daemon ruimen alleen hun eigen containers op',async()=>{
  const dir=temp();
  try{
    const logA=path.join(dir,'a'),logB=path.join(dir,'b'),a=adapterFor('sealed',logA,'agent-a'),b=adapterFor('sealed',logB,'agent-b');
    assert.notEqual(a.label,b.label);assert.match(a.label,/^eh-quality=[0-9a-f]{12}$/);
    await a.exclusive(()=>a.prepare(path.join(dir,'ha')));await b.exclusive(()=>b.prepare(path.join(dir,'hb')));
    const filter=log=>commands(log).find(c=>c[0]==='ps')[3];
    assert.equal(filter(logA),'label='+a.label);assert.equal(filter(logB),'label='+b.label);
    assert.notEqual(filter(logA),filter(logB));
  }finally{clean(dir);}
});

// Product Agent: onderscheid tussen feit, voorstel, afhankelijkheid, goedkeuring en aanname in het overzicht.
test('Product Agent overzicht scheidt feiten, voorstellen, afhankelijkheden, goedkeuring en aannames en toont geen privérepository',()=>{
  const {buildReport}=require('../agent/product/report.cjs');
  const data=(extra={})=>({private:false,branch:'main',head:{sha:'a'.repeat(40),date:'2026-11-01T00:00:00Z'},release:{tag:'v1.0',date:'2026-10-01T00:00:00Z'},status:{file:'ROADMAP.md',text:'## 1 november 2026 Roadmap'},
    pulls:[{number:5,title:'Basis voor #6 **kwaadaardig** <b>x</b>',draft:false,createdAt:'2026-11-01T00:00:00Z',updatedAt:'2026-11-02T00:00:00Z'},{number:6,title:'Vervolg',draft:true,createdAt:'2026-11-02T00:00:00Z',updatedAt:'2026-12-13T00:00:00Z'}],...extra});
  const text=buildReport({entries:[{name:'o/open',data:data(),private:false},{name:'o/geheim',data:data({private:true}),private:true},{name:'o/stuk',error:'HTTP 500',private:false}],now:NOW});
  for(const heading of ['Feitelijke GitHub-status','Voorgestelde werkzaamheden','Afhankelijkheden','Benodigde goedkeuring','Onbevestigde aannames'])assert.ok(text.includes('**'+heading),heading);
  assert.match(text,/niet opgehaald/);assert.match(text,/#5 noemt #6/);assert.match(text,/besluit van de eigenaar/);assert.match(text,/niet uit GitHub gelezen/);
  assert.doesNotMatch(text,/o\/geheim/,'privérepository nooit bij naam');assert.doesNotMatch(text,/<b>|\*\*kwaadaardig/,'opmaak uit GitHub-tekst is verwijderd');
  assert.match(text,/Roadmapbestand gelezen/);
});
