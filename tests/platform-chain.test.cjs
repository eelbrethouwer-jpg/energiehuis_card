'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {Chain,eligibleOrders}=require('../agent/platform/orchestrator.cjs');
const {AgentRuntime}=require('../agent/platform/runtime.cjs');
const {allAgents}=require('../agent/platform/agents/index.cjs');
const {goFor}=require('../agent/platform/go.cjs');
const {loadRegistry}=require('../agent/platform/projects.cjs');
const {snapshot}=require('../agent/platform/cockpit.cjs');
const {measure}=require('../agent/platform/maturity.cjs');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'chain-'));
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']}).toString().trim();
const task=(id,agent,input)=>({schema:'aio-task/1',id,agent,input,requestedBy:'test'});

// GO, Codex-review en eigenaarsakkoord zijn hier fictief; Quality draait echt op een tijdelijke repository.
test('keten: van bron tot releasebesluit met de echte Quality Agent',async()=>{
  const dir=temp(),repo=path.join(dir,'repo');fs.mkdirSync(repo);
  git(repo,'init','-q','-b','main');
  fs.writeFileSync(path.join(repo,'a.test.cjs'),"require('node:test')('basis',()=>{});\n");
  git(repo,'add','-A');git(repo,'commit','-q','-m','basis');
  const baseSha=git(repo,'rev-parse','HEAD');
  const chain=new Chain({dir}),runtime=new AgentRuntime({dir,agents:allAgents(chain)});
  const registry=loadRegistry();registry.projects.find(p=>p.id==='douglas').active=true;
  const items=[{id:'i1',title:'Parametrisch CAD',summary:'s',url:'https://example.invalid/x',kind:'project',published_at:'2026-12-01',updated_at:'2026-12-01',facts:{license:'MIT'},relevant_for:[{id:'douglas',evidence:'a: cad'}]}];
  const proposal=runtime.run(task('1','innovation',{items,projects:[{id:'douglas',label:'Douglas'}]})).output.proposals[0];
  chain.handoff('k','idee','innovation',{proposal});
  const item=runtime.run(task('2','product',{proposals:[proposal]})).output.backlog[0];
  chain.handoff('k','backlog','product',{item});
  assert.throws(()=>chain.handoff('k','werkorder','engineering',{}),/komt na go/);
  const go=goFor(item,{by:'eigenaar',now:Date.now()});
  assert.throws(()=>chain.handoff('k','go','codex',go),/niet van codex/);
  chain.handoff('k','go','eigenaar',go);
  const work=runtime.run(task('3','engineering',{action:'werkorder',item,go,baseSha,registry}));
  assert.equal(work.status,'done',work.error);
  chain.handoff('k','werkorder','engineering',work.output);
  const branch=work.output.workOrder.branch;
  git(repo,'checkout','-q','-b',branch);
  const build=async(name,body)=>{
    fs.writeFileSync(path.join(repo,'b.test.cjs'),body);git(repo,'add','-A');git(repo,'commit','-q','-m',name);
    const sha=git(repo,'rev-parse','HEAD');
    chain.handoff('k','gebouwd','claude-code',{sha,branch});
    const agent=new QualityAgent({config:validateConfig({stateDir:path.join(dir,'q'),repositories:[{name:'app',path:repo,ref:sha,commands:[{id:'t',kind:'node-test',argv:['node','--test','a.test.cjs','b.test.cjs']}]}]}),logger:{error(){}},hostExecution:true});
    const run=await agent.assess('app',{force:true});
    return runtime.run(task('q-'+name,'quality',{run,expectedSha:sha})).output;
  };
  const bad=await build('stuk',"require('node:test')('nieuw',()=>{throw Error('x')});\n");
  assert.equal(bad.verdict,'NO_GO');
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',bad),/Oordeel is NO_GO/);
  const good=await build('goed',"require('node:test')('nieuw',()=>{});\n");
  assert.equal(good.verdict,'GO');
  chain.handoff('k','kwaliteit','quality',good);
  assert.throws(()=>chain.handoff('k','review','codex',{sha:baseSha,verdict:'GO'}),/andere commit/);
  chain.handoff('k','review','codex',{sha:good.sha,verdict:'GO'});
  assert.equal(chain.overview()[0].needsOwner,true);
  chain.handoff('k','akkoord','eigenaar',{sha:good.sha});
  chain.handoff('k','releasebesluit','eigenaar',{sha:good.sha});
  assert.deepEqual(chain.overview()[0],{...chain.overview()[0],intact:true,next:null});
  assert.equal(git(repo,'rev-parse','main'),baseSha,'niets gemerged of gereleased');
});
const item={id:'bl-1',project:'platform',title:'t',acceptance:['a']};
const upTo=(chain,sha)=>{
  chain.handoff('k','idee','innovation',{});chain.handoff('k','backlog','product',{item});
  const go=goFor(item,{by:'eigenaar',now:Date.now()});chain.handoff('k','go','eigenaar',go);
  chain.handoff('k','werkorder','engineering',{workOrder:{goFingerprint:go.fingerprint,branch:'b',baseSha:'a'.repeat(40)}});
  chain.handoff('k','gebouwd','claude-code',{sha,branch:'b'});
};
test('keten: een nieuwe bouw maakt eerdere oordelen ongeldig',()=>{
  const chain=new Chain({dir:temp()}),first='1'.repeat(40),second='2'.repeat(40);
  upTo(chain,first);chain.handoff('k','kwaliteit','quality',{sha:first,verdict:'GO'});
  chain.handoff('k','gebouwd','claude-code',{sha:second,branch:'b'});
  assert.equal(chain.overview()[0].next,'kwaliteit');
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',{sha:first,verdict:'GO'}),/andere commit/);
});
test('keten: achteraf aanpassen wordt gezien en blokkeert',()=>{
  const dir=temp(),chain=new Chain({dir});upTo(chain,'1'.repeat(40));
  const file=path.join(dir,'chains.json'),data=JSON.parse(fs.readFileSync(file));
  data.chains.k.handoffs[2].payload.expiresAt='2999-01-01T00:00:00Z';fs.writeFileSync(file,JSON.stringify(data));
  assert.equal(chain.overview()[0].intact,false);
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',{sha:'1'.repeat(40),verdict:'GO'}),/aangepast/);
});
test('nachtwerk: alleen platformopdrachten met geldig GO en alleen zonder regulier werk',()=>{
  const now=Date.now(),go=goFor(item,{by:'eigenaar',now}),other={...item,id:'bl-2',project:'bbq'};
  const orders=[{item,go},{item:{...item,id:'bl-3'},go:null},{item:other,go:goFor(other,{by:'eigenaar',now})}];
  assert.deepEqual(eligibleOrders({orders,regularQueued:0},now),['bl-1']);
  assert.deepEqual(eligibleOrders({orders,regularQueued:1},now),[]);
  assert.deepEqual(eligibleOrders({orders},now),[],'onbekend aantal reguliere opdrachten telt niet als leeg');
});
test('cockpit: momentopname toont alle agents, blokkades en benodigde besluiten',()=>{
  const dir=temp(),chain=new Chain({dir}),runtime=new AgentRuntime({dir,agents:allAgents(chain)});
  chain.handoff('k','idee','innovation',{});chain.handoff('k','backlog','product',{item});
  const view=snapshot({runtime,chain,registry:loadRegistry(),now:Date.now()});
  assert.equal(view.agents.length,9);assert.equal(view.schema,'aio-cockpit/1');
  assert.deepEqual(view.decisionsNeeded,[{chain:'k',step:'go'}]);
  assert.ok(view.projects.every(p=>p.blocked));
  assert.ok(view.agents.every(a=>a.release.state==='niet-gereviewd'));
});
test('meting: alleen geslaagde genoemde tests tellen en bedrijfsniveau blijft 0 zonder praktijkbewijs',()=>{
  const acceptance={agents:[{id:'family',targetLevel:3,criteria:[{id:'a',text:'a',kind:'lokaal',test:'family: overlap'},{id:'b',text:'b',kind:'lokaal',test:'family: kapot'},{id:'c',text:'c',kind:'praktijk',test:null}]}]};
  const [m]=measure(acceptance,'ok 1 - family: overlap en meer\nnot ok 2 - family: kapot\nok 3 - family: overgeslagen # SKIP\n');
  assert.equal(m.percent,33);assert.equal(m.localPercent,50);assert.equal(m.achievedLevelInOperation,0);
});
