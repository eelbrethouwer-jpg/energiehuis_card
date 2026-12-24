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
const {signGo}=require('../agent/platform/go.cjs');
const {signQualityRun,signReview,signDecision}=require('../agent/platform/attest.cjs');
const {createTrust,sign}=require('../agent/platform/trust.cjs');
const {owner,quality:qualityKey,codex,pair,trust}=require('./fixtures-agent/platform-keys.cjs');
const {loadRegistry}=require('../agent/platform/projects.cjs');
const {snapshot}=require('../agent/platform/cockpit.cjs');
const {measure}=require('../agent/platform/maturity.cjs');
const crypto=require('node:crypto');
const {canonical}=require('../agent/platform/contract.cjs');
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
  const registry=loadRegistry(),douglas=registry.projects.find(p=>p.id==='douglas');
  douglas.active=true;douglas.test=['node --test a.test.cjs b.test.cjs'];
  const chain=new Chain({dir,trust,registry}),runtime=new AgentRuntime({dir,agents:allAgents(chain,{trust})});
  const items=[{id:'i1',title:'Parametrisch CAD',summary:'s',url:'https://example.invalid/x',kind:'project',published_at:'2026-12-01',updated_at:'2026-12-01',facts:{license:'MIT'},relevant_for:[{id:'douglas',evidence:'a: cad'}]}];
  const proposal=runtime.run(task('1','innovation',{items,projects:[{id:'douglas',label:'Douglas'}]})).output.proposals[0];
  chain.handoff('k','idee','innovation',{proposal});
  const item=runtime.run(task('2','product',{proposals:[proposal]})).output.backlog[0];
  chain.handoff('k','backlog','product',{item});
  assert.throws(()=>chain.handoff('k','werkorder','engineering',{}),/komt na go/);
  const go=signGo(item,{privateKey:owner.privateKey,now:Date.now()});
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
    runtime.run(task('q-'+name,'quality',{run,expectedSha:sha}));
    return signQualityRun(run,{chainId:'k',privateKey:qualityKey.privateKey});
  };
  const bad=await build('stuk',"require('node:test')('nieuw',()=>{throw Error('x')});\n");
  assert.equal(bad.verdict,'NO_GO');
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',bad),/Oordeel is NO_GO/);
  const good=await build('goed',"require('node:test')('nieuw',()=>{});\n");
  assert.equal(good.verdict,'GO');
  chain.handoff('k','kwaliteit','quality',good);
  const review=sha=>signReview({chainId:'k',sha,verdict:'GO'},{privateKey:codex.privateKey});
  assert.throws(()=>chain.handoff('k','review','codex',review(baseSha)),/andere commit/);
  chain.handoff('k','review','codex',review(good.sha));
  assert.equal(chain.overview()[0].needsOwner,true);
  const decide=type=>signDecision(type,{chainId:'k',sha:good.sha},{privateKey:owner.privateKey});
  assert.throws(()=>chain.handoff('k','akkoord','eigenaar',{sha:good.sha}),/geen verklaring/);
  chain.handoff('k','akkoord','eigenaar',decide('akkoord'));
  assert.throws(()=>chain.handoff('k','releasebesluit','eigenaar',decide('akkoord')),/geen verklaring/);
  chain.handoff('k','releasebesluit','eigenaar',decide('releasebesluit'));
  assert.deepEqual(chain.overview()[0],{...chain.overview()[0],intact:true,next:null});
  assert.equal(git(repo,'rev-parse','main'),baseSha,'niets gemerged of gereleased');
});
const item={id:'bl-1',project:'platform',title:'t',acceptance:['a']};
const platformRegistry=()=>{const r=loadRegistry(),p=r.projects.find(x=>x.id==='platform');p.active=true;p.test=['node --test'];return r;};
const newChain=(dir=temp())=>new Chain({dir,trust,registry:platformRegistry()});
const workOrder=go=>({workOrder:{goFingerprint:go.fingerprint,repo:'eelbrethouwer-jpg/energiehuis_card',test:['node --test'],branch:'b',baseSha:'a'.repeat(40)}});
const upTo=(chain,sha,id='k')=>{
  chain.handoff(id,'idee','innovation',{});chain.handoff(id,'backlog','product',{item});
  const go=signGo(item,{privateKey:owner.privateKey,now:Date.now()});chain.handoff(id,'go','eigenaar',go);
  chain.handoff(id,'werkorder','engineering',workOrder(go));
  chain.handoff(id,'gebouwd','claude-code',{sha,branch:'b'});
};
const run=(sha,verdict='passed',argv=['node','--test'])=>({sha,results:[{id:'t',argv,verdict}]});
const attest=(r,chainId='k',key=qualityKey)=>signQualityRun(r,{chainId,privateKey:key.privateKey});
test('keten: oordeel zonder ondertekend testbewijs voor deze commit wordt geweigerd',()=>{
  const chain=newChain(),sha='1'.repeat(40);upTo(chain,sha);
  const refuse=(payload,reason)=>assert.throws(()=>chain.handoff('k','kwaliteit','quality',payload),reason);
  refuse({sha,verdict:'GO'},/geen verklaring/);
  refuse({type:'oordeel',by:'quality',chainId:'k',sha,verdict:'GO'},/handtekening/);
  refuse(attest(run(sha),'k',pair()),/handtekening/);
  refuse(attest(run(sha),'k',codex),/handtekening/);
  refuse(attest(run(sha),'andere'),/andere keten/);
  refuse(attest(run('2'.repeat(40))),/andere commit/);
  refuse({...attest(run(sha,'failed')),verdict:'GO'},/handtekening/);
  refuse(attest(run(sha,'not_run')),/Oordeel is INCOMPLETE/);
  refuse(attest(run(sha,'passed',['true'])),/verplicht testcommando/);
  // Ook een echt ondertekende verklaring moet bij haar eigen resultaten passen.
  for(const results of [[],[{id:'t',command:'node --test',verdict:'failed'}]])
    refuse(sign({type:'oordeel',by:'quality',chainId:'k',sha,verdict:'GO',results},qualityKey.privateKey),/geen GO/);
  chain.handoff('k','kwaliteit','quality',attest(run(sha)));
  assert.equal(chain.overview()[0].next,'review');
});
test('keten: werkorder met eigen testcommando of repository wordt geweigerd',()=>{
  const chain=newChain();chain.handoff('k','idee','innovation',{});chain.handoff('k','backlog','product',{item});
  const go=signGo(item,{privateKey:owner.privateKey,now:Date.now()});chain.handoff('k','go','eigenaar',go);
  for(const change of [{test:['true']},{repo:'iemand/anders'}])
    assert.throws(()=>chain.handoff('k','werkorder','engineering',{workOrder:{...workOrder(go).workOrder,...change}}),/wijkt af/);
});
test('keten: een nieuwe bouw maakt eerdere oordelen ongeldig',()=>{
  const chain=newChain(),first='1'.repeat(40),second='2'.repeat(40);
  upTo(chain,first);chain.handoff('k','kwaliteit','quality',attest(run(first)));
  chain.handoff('k','gebouwd','claude-code',{sha:second,branch:'b'});
  assert.equal(chain.overview()[0].next,'kwaliteit');
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',attest(run(first))),/andere commit/);
});
test('keten: achteraf aanpassen wordt gezien, ook als alle hashes opnieuw zijn berekend',()=>{
  const dir=temp(),chain=newChain(dir);upTo(chain,'1'.repeat(40));
  const file=path.join(dir,'chains.json'),data=JSON.parse(fs.readFileSync(file));
  data.chains.k.handoffs[1].payload.item.title='iets heel anders';
  let prev='';
  for(const h of data.chains.k.handoffs){h.prev=prev;const {hash,...body}=h;h.hash=prev=crypto.createHash('sha256').update(canonical(body)).digest('hex');}
  fs.writeFileSync(file,JSON.stringify(data));
  assert.equal(chain.overview()[0].intact,false);
  assert.throws(()=>chain.handoff('k','kwaliteit','quality',attest(run('1'.repeat(40)))),/aangepast/);
});
test('keten: een sleutel kan niet voor twee rollen gelden',()=>{
  assert.throws(()=>createTrust({keys:{eigenaar:owner.publicKey,quality:owner.publicKey}}),/eigen sleutel/);
});
test('nachtwerk: alleen platformopdrachten met geldig GO en alleen zonder regulier werk',()=>{
  const now=Date.now(),sig=(it,key=owner)=>signGo(it,{privateKey:key.privateKey,now}),other={...item,id:'bl-2',project:'bbq'};
  const orders=[{item,go:sig(item)},{item:{...item,id:'bl-3'},go:null},{item:other,go:sig(other)},{item:{...item,id:'bl-4'},go:sig({...item,id:'bl-4'},pair())}];
  assert.deepEqual(eligibleOrders({orders,regularQueued:0},now,trust),['bl-1']);
  assert.deepEqual(eligibleOrders({orders,regularQueued:0},now),[],'zonder sleutel start er niets');
  assert.deepEqual(eligibleOrders({orders,regularQueued:1},now,trust),[]);
  assert.deepEqual(eligibleOrders({orders},now,trust),[],'onbekend aantal reguliere opdrachten telt niet als leeg');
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
  const [m]=measure(acceptance,'ok 1 - family: overlap\nnot ok 2 - family: kapot\nok 3 - family: overgeslagen # SKIP\n');
  assert.equal(m.percent,33);assert.equal(m.localPercent,50);assert.equal(m.achievedLevelInOperation,0);
});
test('meting: een andere test met hetzelfde begin of een subtest telt niet mee',()=>{
  const acceptance={agents:[{id:'family',targetLevel:3,criteria:[{id:'a',text:'a',kind:'lokaal',test:'family: overlap'}]}]};
  for(const tap of ['ok 1 - family: overlap bogus\n','not ok 1 - family: overlap\nok 2 - family: overlap bogus\n','    ok 1 - family: overlap\n','ok 1 - family: overlap # TODO\n'])
    assert.equal(measure(acceptance,tap)[0].met,0,tap);
});
test('meting: elk criterium verwijst naar precies één bestaande test',()=>{
  const names=fs.readdirSync(__dirname).filter(f=>f.endsWith('.cjs')).flatMap(f=>[...fs.readFileSync(path.join(__dirname,f),'utf8').matchAll(/^test\((['"])((?:\\.|(?!\1).)*)\1/gm)].map(m=>m[2]));
  for(const a of require('../agent/platform/acceptance.json').agents)for(const c of a.criteria)
    if(c.test)assert.equal(names.filter(n=>n===c.test).length,1,a.id+': '+c.test);
});
