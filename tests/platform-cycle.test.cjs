'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const feeds=require('../agent/platform/feeds.cjs');
const family=require('../agent/platform/agents/family.cjs');
const construction=require('../agent/platform/agents/construction.cjs');
const innovation=require('../agent/platform/agents/innovation.cjs');
const productModule=require('../agent/platform/agents/product.cjs');
const {quality,energy,pitmaster}=require('../agent/platform/agents/adapters.cjs');
const {AgentRuntime}=require('../agent/platform/runtime.cjs');
const {Chain}=require('../agent/platform/orchestrator.cjs');
const {allAgents}=require('../agent/platform/agents/index.cjs');
const {loadRegistry}=require('../agent/platform/projects.cjs');
const {runCycle,report}=require('../agent/platform/cycle.cjs');
const {signGo}=require('../agent/platform/go.cjs');
const {signBacklogDecision}=require('../agent/platform/attest.cjs');
const {owner,pair,trust}=require('./fixtures-agent/platform-keys.cjs');
const fixture=name=>fs.readFileSync(path.join(__dirname,'fixtures-agent',name),'utf8');
// meta.json zoals de radar die naast state.json publiceert.
const meta=(at=NOW-3600000)=>({state_schema:1,last_success_at:at===null?null:new Date(at).toISOString(),runs:1});
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'cycle-'));
const NOW=Date.parse('2027-03-01T10:00:00Z');
const radar=(extra={})=>({state_schema:1,items:{a:{id:'a',title:'Lokale MEATER bluetooth brug',summary:'thermometer',url:'https://example.invalid/a',kind:'project',published_at:'2027-02-01',updated_at:'2027-02-20',facts:{license:'MIT',stars:100},relevant_for:[{id:'bbq',evidence:'x: meater'}]},
  b:{id:'b',title:'Ander kookproject',summary:'recepten',url:'https://example.invalid/b',kind:'project',published_at:'2027-02-01',updated_at:'2027-02-20',facts:{license:'MIT',stars:100},relevant_for:[{id:'bbq',evidence:'x: recipe'}]}},...extra});

test('aanvoer: Ideeënradar-gegevens worden gelezen en verouderde geweigerd',()=>{
  assert.equal(feeds.radarItems(radar(),meta(),{now:NOW}).length,2);
  assert.throws(()=>feeds.radarItems(radar(),meta(Date.parse('2027-01-01T00:00:00Z')),{now:NOW}),/verouderd/);
  assert.throws(()=>feeds.radarItems(radar(),meta(null),{now:NOW}),/verouderd/);
  assert.throws(()=>feeds.radarItems(radar(),undefined,{now:NOW}),/verouderd/);
  assert.throws(()=>feeds.radarItems({},meta(),{now:NOW}),{name:'Blocked'});
});
test('knelpunten: een probleem bij een andere agent stuurt de Innovation Agent',()=>{
  const needs=feeds.bottlenecks({pitmaster:{attention:[{level:'no_data'}]}});
  const projects=[{id:'bbq',label:'BBQ'}],items=feeds.radarItems(radar(),meta(),{now:NOW});
  const [first]=innovation.run({items,projects,bottlenecks:needs},{memory:{},now:NOW}).proposals;
  assert.equal(first.key,'a>bbq');assert.match(first.bottleneck,/thermometer/);
  assert.equal(innovation.run({items,projects},{memory:{},now:NOW}).proposals[0].bottleneck,null);
});
test('product: alleen ondertekende besluiten van de eigenaar veranderen de backlog',()=>{
  const product=productModule.create(trust),memory={},context={memory,now:NOW};
  const proposal={key:'a>bbq',project:'bbq',title:'t',total:5,source:{url:'https://example.invalid/a'}};
  const [item]=product.run({proposals:[proposal]},context).backlog;
  const decide=(choice,now,key=owner)=>signBacklogDecision(item,choice,{privateKey:key.privateKey,now});
  assert.equal(product.run({decisions:[decide('afgewezen',NOW,pair()),{itemId:item.id,choice:'afgewezen',by:'eigenaar'}]},context).refusedDecisions,2);
  const later=decide('uitgesteld',NOW+1000);
  assert.equal(product.run({decisions:[later]},context).backlog[0].status,'uitgesteld');
  const reopen=decide('open',NOW+2000);
  assert.equal(product.run({decisions:[reopen]},context).backlog[0].status,'voorstel');
  // Opnieuw aanbieden van het oudere besluit draait het nieuwere niet terug.
  assert.equal(product.run({decisions:[later]},context).backlog[0].status,'voorstel');
  assert.equal(product.run({decisions:[decide('afgewezen',NOW+3000)]},context).backlog.length,0);
  assert.equal(product.run({proposals:[proposal]},context).backlog.length,0,'komt niet terug');
});
test('construction: leest de echte onderdelenlijst van Douglas zonder overtikken',()=>{
  const out=construction.run({douglasCsv:fixture('douglas-onderdelen.csv'),stockLength:2800,kerf:3});
  // Gelijk aan boardPlan van Douglas op hetzelfde demoproject: 8 balken, 28 delen.
  assert.equal(out.materials.reduce((s,m)=>s+m.boards,0),8);
  assert.equal(out.materials.reduce((s,m)=>s+m.pieces,0),28);
  assert.throws(()=>feeds.douglasParts('a;b\n1;2'),/Kolom ontbreekt/);
  assert.throws(()=>feeds.douglasParts('Onderdeel;Profiel;Lengte (mm)\nx;50x50;'),/onvolledig/);
  assert.throws(()=>feeds.douglasParts('Onderdeel;Profiel;Lengte (mm)\n"x'),/afgebroken/);
});
test('family: herhaalde afspraken uit de Familie Planner geven elk een eigen signaal',()=>{
  const {events}=JSON.parse(fixture('familie-voorkomens.json'));
  const now=Math.min(...events.map(e=>e.start_utc))-3600000;
  const input={dataClass:'fictief',events};
  const signals=family.run(input,{memory:{},now}).signals.filter(s=>s.kind==='overlap');
  assert.equal(signals.length,3,'drie weken, drie overlappen');
  assert.equal(new Set(signals.map(s=>s.id)).size,3);
  const rest=family.run(input,{memory:{feedback:{[signals[0].id]:'rejected'}},now}).signals.filter(s=>s.kind==='overlap');
  assert.equal(rest.length,2,'één week afwijzen laat de andere staan');
});
test('pitmaster: geleerde afwijking komt uit de eigen historie en geeft een geheugensteun',()=>{
  // Vorm zoals PitmasterAgent die in pitmaster-state.json bewaart.
  const state={history:[20,25,30].map((errorMin,i)=>({dish:'Brisket',at:NOW+i,leadMin:120,errorMin}))};
  const memory={},outcomes=feeds.pitmasterOutcomes(state);
  const out=pitmaster.run({outcomes,dishes:[{id:'d',name:'Brisket',level:'on_track'},{id:'e',name:'Kip',level:'on_track'}]},{memory});
  assert.equal(out.attention.length,1);assert.match(out.attention[0].text,/25 min later dan eerst geschat/);
  assert.equal(pitmaster.run({outcomes},{memory}).history.Brisket.samples,3,'niets dubbel');
  assert.throws(()=>feeds.pitmasterOutcomes({}),{name:'Blocked'});
});
test('leren: Quality onthoudt terugkerende fouten en Energy herhaald verouderde gegevens',()=>{
  const memory={},run=sha=>({name:'app',sha,results:[{id:'t',verdict:'failed',reason:'x'}]});
  quality.run({run:run('1'),expectedSha:'1'},{memory});quality.run({run:run('1'),expectedSha:'1'},{memory});
  assert.equal(quality.run({run:run('2'),expectedSha:'2'},{memory}).notPassed[0].commitsAffected,2);
  const status={health:{state:'offline'},advice:[]},own={};
  energy.run({status},{memory:own,now:NOW});
  assert.equal(energy.run({status},{memory:own,now:NOW}).staleStreak,2);
});
const setup=()=>{const dir=temp(),clock=()=>NOW,registry=loadRegistry(),chain=new Chain({dir,clock,trust,registry});
  return {dir,registry,chain,runtime:new AgentRuntime({dir,clock,agents:allAgents(chain,{trust})})};};
test('cyclus: voorstellen wachten op het GO, niets wordt gebouwd en herhalen maakt niets dubbel',()=>{
  const s=setup(),inputs={radar:radar(),radarMeta:meta()};
  const first=runCycle({...s,cycleId:'c1',now:NOW,inputs});
  assert.equal(first.newForDecision.length,2);assert.deepEqual(first.readyForBuilder,[]);assert.deepEqual(first.problems,[]);
  assert.deepEqual(s.chain.overview().map(c=>c.next),['go','go']);
  const second=runCycle({...s,cycleId:'c2',now:NOW,inputs});
  assert.equal(second.newForDecision.length,0);assert.equal(s.chain.overview().length,2);
  assert.match(report(first),/Wacht op jouw GO/);
});
test('cyclus: een kapotte bron wordt gemeld en houdt de andere agents niet tegen',()=>{
  const s=setup();
  const out=runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:{kapot:true},radarMeta:meta(),pitmaster:{state:null,dishes:[{id:'d',name:'x',level:'no_data'}]},family:{dataClass:'echt'},
    entries:[{name:'o/app',project:'bbq',error:'403',data:null}]}});
  assert.deepEqual(out.problems.map(p=>p.agent).sort(),['family','innovation']);
  assert.equal(out.newForDecision.length,1);assert.equal(out.attention.length,1);
});
test('uitgifte: alleen werk met een nog geldig GO staat klaar, en een GO geldt voor één keten',()=>{
  const s=setup(),p=s.registry.projects.find(x=>x.id==='bbq');p.active=true;
  runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  const [a,b]=s.chain.overview().map(c=>c.id),item=s.chain.load().chains[a].handoffs[1].payload.item;
  const go=signGo(item,{privateKey:owner.privateKey,now:NOW});
  s.chain.handoff(a,'go','eigenaar',go);
  const work=s.runtime.run({schema:'aio-task/1',id:'wo',agent:'engineering',requestedBy:'test',input:{action:'werkorder',item,go,baseSha:'a'.repeat(40),registry:s.registry}});
  s.chain.handoff(a,'werkorder','engineering',work.output);
  assert.equal(s.chain.outbox()[0].chainId,a);assert.equal(s.chain.outbox()[0].builder,'claude-code');
  const later=new Chain({dir:s.dir,clock:()=>NOW+100*3600000,trust,registry:s.registry});
  assert.deepEqual(later.outbox(),[],'verlopen GO');
  assert.deepEqual(new Chain({dir:s.dir,clock:()=>NOW,registry:s.registry}).outbox(),[],'zonder sleutel niets');
  const copy=new Chain({dir:s.dir,clock:()=>NOW,trust,registry:s.registry});
  copy.handoff('x','idee','innovation',{});copy.handoff('x','backlog','product',{item});
  assert.throws(()=>copy.handoff('x','go','eigenaar',go),/al gebruikt/);
  assert.ok(b);
});
const item0=s=>{const id=s.chain.overview()[0].id;return [id,s.chain.load().chains[id].handoffs[1].payload.item];};
test('herstel: een onderbroken cyclus of mislukte Product Agent verliest niets',()=>{
  const s=setup(),real=s.chain.handoff.bind(s.chain);
  s.chain.handoff=(id,step,...rest)=>{if(step==='backlog')throw Error('onderbroken');return real(id,step,...rest);};
  assert.equal(runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}}).problems.length,2);
  s.chain.handoff=real;
  runCycle({...s,cycleId:'c2',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  assert.deepEqual(s.chain.overview().map(c=>c.next),['go','go']);
  const t=setup(),product=t.runtime.agents.get('product'),run=product.run;
  product.run=()=>{throw Error('stuk');};
  runCycle({...t,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});product.run=run;
  assert.equal(runCycle({...t,cycleId:'c2',now:NOW,inputs:{radar:radar(),radarMeta:meta()}}).newForDecision.length,2);
});
test('rapport: wat nog op het GO wacht blijft zichtbaar in latere cycli',()=>{
  const s=setup();runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  const second=runCycle({...s,cycleId:'c2',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  assert.equal(second.newForDecision.length,0);assert.equal(second.waitingForGo.length,2);
  assert.match(report(second),/Wacht op jouw GO\n- bbq/);
});
test('afwijzen: een ondertekend besluit sluit de keten en haalt het werk bij de bouwer weg',()=>{
  const s=setup();s.registry.projects.find(x=>x.id==='bbq').active=true;
  runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  const [id,item]=item0(s),go=signGo(item,{privateKey:owner.privateKey,now:NOW});
  s.chain.handoff(id,'go','eigenaar',go);
  const work=s.runtime.run({schema:'aio-task/1',id:'w',agent:'engineering',requestedBy:'test',input:{action:'werkorder',item,go,baseSha:'a'.repeat(40),registry:s.registry}});
  s.chain.handoff(id,'werkorder','engineering',work.output);
  assert.equal(s.chain.outbox().length,1);
  const forged=signBacklogDecision(item,'afgewezen',{privateKey:pair().privateKey,now:NOW});
  assert.throws(()=>s.chain.decide(id,forged),/niet geldig/);
  assert.equal(s.chain.outbox().length,1);
  runCycle({...s,cycleId:'c2',now:NOW,inputs:{decisions:[signBacklogDecision(item,'afgewezen',{privateKey:owner.privateKey,now:NOW})]}});
  assert.equal(s.chain.outbox().length,0);
  const view=s.chain.overview().find(c=>c.id===id);
  assert.equal(view.closed,'afgewezen');assert.equal(view.needsOwner,false);
  assert.throws(()=>s.chain.handoff(id,'gebouwd','claude-code',{sha:'b'.repeat(40),branch:work.output.workOrder.branch}),/gesloten/);
});
test('namen van buiten: gereserveerde woorden breken het geheugen niet',()=>{
  const memory={};
  const out=pitmaster.run({outcomes:[1,2,3].map(n=>({id:String(n),name:'__proto__',diffMin:20})),dishes:[{id:'d',name:'__proto__',level:'on_track'},{id:'e',name:'constructor',level:'on_track'}]},{memory});
  assert.equal(out.attention.length,1);
  assert.equal(quality.run({run:{name:'constructor',sha:'1',results:[{id:'__proto__',verdict:'failed'}]},expectedSha:'1'},{memory:{}}).notPassed[0].commitsAffected,1);
});
test('startscript: de cyclus werkt vanuit een configuratiebestand met publieke sleutels',()=>{
  const {cycle}=require('../agent/platform/run.cjs');
  const dir=temp(),out=path.join(dir,'uit');fs.mkdirSync(out);
  fs.writeFileSync(path.join(dir,'radar.json'),JSON.stringify(radar()));
  fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify(meta()));
  fs.writeFileSync(path.join(dir,'eigenaar.pem'),owner.publicKey.export({type:'spki',format:'pem'}));
  fs.writeFileSync(path.join(dir,'pitmaster-state.json'),JSON.stringify({history:[20,25,30].map((errorMin,i)=>({dish:'Brisket',at:NOW+i,leadMin:120,errorMin}))}));
  const config={radarState:'radar.json',radarMeta:'meta.json',pitmasterState:'pitmaster-state.json',publicKeys:{eigenaar:'eigenaar.pem'}};
  const first=cycle(out,config,dir,NOW);
  assert.equal(first.newForDecision.length,2);
  assert.equal(new AgentRuntime({dir:out,agents:[]}).load().memory.pitmaster.learned.Brisket.length,3);
  const item=new Chain({dir:out,trust}).load().chains[first.newForDecision[0].id].handoffs[1].payload.item;
  fs.writeFileSync(path.join(dir,'besluiten.json'),JSON.stringify([signBacklogDecision(item,'afgewezen',{privateKey:owner.privateKey,now:NOW})]));
  const second=cycle(out,{...config,decisions:'besluiten.json'},dir,NOW+1);
  assert.equal(second.waitingForGo.length,1);assert.deepEqual(second.problems,[]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out,'cockpit.json'))).schema,'aio-cockpit/1');
});
const decision=(item,choice,ms)=>signBacklogDecision(item,choice,{privateKey:owner.privateKey,now:NOW+ms});
const readyForBuild=()=>{
  const s=setup();s.registry.projects.find(x=>x.id==='bbq').active=true;
  runCycle({...s,cycleId:'c1',now:NOW,inputs:{radar:radar(),radarMeta:meta()}});
  const [id,item]=item0(s),go=signGo(item,{privateKey:owner.privateKey,now:NOW});
  s.chain.handoff(id,'go','eigenaar',go);
  const work=s.runtime.run({schema:'aio-task/1',id:'w',agent:'engineering',requestedBy:'test',input:{action:'werkorder',item,go,baseSha:'a'.repeat(40),registry:s.registry}});
  s.chain.handoff(id,'werkorder','engineering',work.output);
  return {...s,id,item,go,work:work.output};
};
const decideIn=(s,list,n)=>runCycle({...s,cycleId:'d'+n,now:NOW,inputs:{decisions:list}});
test('uitstellen en heropenen: niets naar de bouwer en daarna een nieuw GO nodig',()=>{
  const s=readyForBuild(),postpone=decision(s.item,'uitgesteld',1),reopen=decision(s.item,'open',2);
  decideIn(s,[postpone],1);assert.deepEqual(s.chain.outbox(),[]);
  const out=decideIn(s,[reopen,postpone],2);
  assert.deepEqual(out.problems,[]);assert.ok(out.waitingForGo.some(i=>i.id===s.id));
  assert.throws(()=>s.chain.handoff(s.id,'go','eigenaar',s.go),/al gebruikt/);
  s.chain.handoff(s.id,'go','eigenaar',signGo(s.item,{privateKey:owner.privateKey,now:NOW+5}));
});
test('volgorde: een oud besluit opnieuw aanbieden draait een nieuwer niet terug',()=>{
  const s=readyForBuild(),old=decision(s.item,'afgewezen',1);
  decideIn(s,[old,decision(s.item,'open',5)],1);
  assert.deepEqual(decideIn(s,[old],2).problems,[]);
  assert.equal(s.chain.overview().find(c=>c.id===s.id).closed,null);
});
test('uitgifte: een project dat daarna is uitgezet of on hold staat levert niets meer',()=>{
  const s=readyForBuild(),project=s.registry.projects.find(x=>x.id==='bbq');
  assert.equal(s.chain.outbox().length,1);
  project.active=false;assert.deepEqual(s.chain.outbox(),[]);
  project.active=true;project.test=['true'];assert.deepEqual(s.chain.outbox(),[]);
});
test('stabiel: een gewijzigde actietekst verandert niet wat de eigenaar zag',()=>{
  const s=setup(),entry=n=>({name:'o/app',project:'bbq',data:{head:{date:'2027-02-01',sha:'x'},status:{text:'',file:'f'},
    pulls:Array.from({length:n},(_,i)=>({number:i+1,draft:false,createdAt:'2027-02-01',updatedAt:'2027-02-28'}))}});
  runCycle({...s,cycleId:'c1',now:NOW,inputs:{entries:[entry(1)]}});
  const shown=s.chain.overview()[0].item;
  runCycle({...s,cycleId:'c2',now:NOW,inputs:{entries:[entry(2)]}});
  const out=runCycle({...s,cycleId:'c3',now:NOW,inputs:{entries:[entry(2)],decisions:[decision(shown,'afgewezen',1)]}});
  assert.deepEqual(out.problems,[]);assert.equal(out.waitingForGo.length,0);
  assert.equal(s.runtime.load().tasks['c3-product'].output.refusedDecisions,0);
});
test('aanvoer: een datum in de toekomst wordt niet als actueel gebruikt',()=>{
  assert.throws(()=>feeds.radarItems(radar(),meta(Date.parse('2030-01-01T00:00:00Z')),{now:NOW}),/verouderd/);
});
