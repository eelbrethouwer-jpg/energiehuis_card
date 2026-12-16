'use strict';
// AI Orchestrator PoC: opdrachtformaat, wachtrij, fencing, goedkeuring, alleen-lezen uitvoering. Alleen een tijdelijke, fictieve git-repository; geen netwerk, geen AI, geen productie.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const job=require('../orchestrator/job.cjs');
const {JobQueue}=require('../orchestrator/queue.cjs');
const {runReadonly}=require('../orchestrator/runner.cjs');
const {Registry,canStart,cycle}=require('../orchestrator/orchestrator.cjs');

const KEY='test-sleutel-niet-echt-0123456789';
const SHA='a'.repeat(40);
let T=Date.parse('2026-12-16T10:00:00Z');
const spec=(over={})=>({kind:'readonly-inspect',agent:'readonly-runner',repo:'voorbeeld/repo',commit:SHA,command:'git-log',acceptance:['geeft de laatste commits'],requestedBy:'eelco',...over});
const make=(over,key=KEY)=>job.create(spec(over),key,{now:T});
const queue=(over={})=>new JobQueue(new DatabaseSync(':memory:'),{key:KEY,owners:['eelco'],clock:()=>T,leaseMs:1000,...over});

test('opdrachtformaat: geldige opdracht heeft uuid v4, nonce, geldigheid, exacte commit en handtekening',()=>{
  const e=make();
  assert.match(e.taskId,/^[0-9a-f]{8}-[0-9a-f]{4}-4/);assert.match(e.nonce,/^[0-9a-f]{32}$/);assert.equal(e.class,'A');
  assert.ok(job.verifySig(e,KEY));assert.ok(!job.verifySig(e,'andere-sleutel-0123456789'));assert.ok(job.validate(e,{now:T}).ok);
});
test('opdrachtformaat: strikte validatie weigert vreemde velden, branches, shell, klasse B, verkeerde agent en te lange geldigheid',()=>{
  const e=make();const bad=o=>job.validate({...e,...o},{now:T});
  assert.ok(!bad({extra:1}).ok);assert.ok(!bad({commit:'main'}).ok);assert.ok(!bad({commit:'v1.0.0'}).ok);
  assert.ok(!bad({command:{id:'rm -rf /'}}).ok);assert.ok(!bad({command:{id:'git-log',argv:['x']}}).ok);
  assert.ok(!bad({class:'B'}).ok);assert.ok(!bad({agent:'codex'}).ok);assert.ok(!bad({acceptance:[]}).ok);
  assert.ok(!bad({expiresAt:new Date(T+25*3600e3).toISOString()}).ok);assert.ok(!bad({expiresAt:new Date(T-1000).toISOString()}).ok);
  assert.ok(!bad({requestedBy:'Eelco B.'}).ok);assert.ok(!bad({repo:'../etc'}).ok);assert.ok(!bad({limits:{timeoutSec:9999,maxOutputKb:1}}).ok);
  assert.throws(()=>job.create(spec({kind:'implement',agent:'claude-code',command:'x'}),'kort'),/sleutel/);
});
test('wachtrij: een gewijzigde of anders ondertekende opdracht wordt geweigerd; dubbel indienen is idempotent',()=>{
  const q=queue(),e=make();
  assert.throws(()=>q.submit({...e,commit:'b'.repeat(40)},'eelco'),/handtekening/);
  assert.throws(()=>q.submit(make({},'andere-sleutel-0123456789'),'eelco'),/handtekening/);
  assert.equal(q.submit(e,'eelco').duplicate,false);
  assert.equal(q.submit(e,'eelco').duplicate,true);
  const other=job.sign({...e,acceptance:['iets anders']},KEY);   // geldige handtekening, zelfde taskId, andere inhoud
  assert.throws(()=>q.submit(other,'eelco'),/andere inhoud/);
  const replay=job.sign({...make(),nonce:e.nonce},KEY);          // nieuwe taskId, hergebruikte nonce
  assert.throws(()=>q.submit(replay,'eelco'),/replay/);
});
test('goedkeuring: zonder goedkeuring van de eigenaar wordt niets geclaimd; verlopen taken niet',()=>{
  const q=queue(),e=make();q.submit(e,'chatgpt');
  assert.equal(q.claim('w1','readonly-runner'),null);
  assert.throws(()=>q.approve(e.taskId,'chatgpt'),/eigenaar/);assert.throws(()=>q.approve(e.taskId,'claude-worker'),/eigenaar/);
  q.approve(e.taskId,'eelco');
  assert.equal(q.claim('w1','codex'),null,'andere agent claimt niet');
  T+=16*60e3;   // voorbij de geldigheid van 15 minuten
  assert.equal(q.claim('w1','readonly-runner'),null);assert.equal(q.get(e.taskId).state,'expired');
  T=Date.parse('2026-12-16T10:00:00Z');
});
test('ontwerp-soorten (implement/test/quality) zijn goedkeurbaar maar nooit uitvoerbaar: geen enkele worker claimt ze',()=>{
  const q=queue(),e=job.create(spec({kind:'implement',agent:'claude-code',command:'ontwerp'}),KEY,{now:T});
  assert.ok(job.validate(e,{now:T}).ok);q.submit(e,'chatgpt');q.approve(e.taskId,'eelco');
  assert.equal(q.claim('w','claude-code'),null);assert.equal(q.claim('w','readonly-runner'),null);assert.equal(q.get(e.taskId).state,'approved');
  assert.throws(()=>job.create(spec({command:'Rm -rf'}),KEY,{now:T}),/allowlist/);
});
test('lease en fencing: een oude worker kan na verlopen lease niet meer afronden; pogingen zijn begrensd',()=>{
  const q=queue(),e=make();q.submit(e,'chatgpt');q.approve(e.taskId,'eelco');
  const a=q.claim('wa','readonly-runner');q.start(e.taskId,'wa',a.fence);
  T+=2000;q.sweep();assert.equal(q.get(e.taskId).state,'approved','alleen-lezen taak wordt opnieuw aangeboden');
  const b=q.claim('wb','readonly-runner');assert.ok(b.fence>a.fence);
  q.start(e.taskId,'wb',b.fence);
  assert.throws(()=>q.report(e.taskId,'wa',a.fence,{status:'completed'}),/fence|lease/);
  q.report(e.taskId,'wb',b.fence,{status:'completed',outputTail:'ok'});assert.equal(q.get(e.taskId).state,'reported');
  // max. pogingen
  const q2=queue({maxAttempts:2}),e2=make();q2.submit(e2,'c');q2.approve(e2.taskId,'eelco');
  for(let i=0;i<2;i++){const c=q2.claim('w','readonly-runner');q2.start(e2.taskId,'w',c.fence);T+=2000;q2.sweep();}
  assert.equal(q2.get(e2.taskId).state,'failed');assert.equal(q2.get(e2.taskId).reason,'lease_expired');
});
test('gelijktijdigheid: maximaal één lopende taak; noodstop-bestand stopt het claimen',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orc-t-')),kill=path.join(dir,'disabled');
  const q=queue({maxRunning:1,killSwitchFile:kill}),a=make(),b=make();
  for(const e of [a,b]){q.submit(e,'c');q.approve(e.taskId,'eelco');}
  const first=q.claim('w1','readonly-runner');assert.ok(first);
  assert.equal(q.claim('w2','readonly-runner'),null,'tweede taak wacht');
  q.start(first.envelope.taskId,'w1',first.fence);q.report(first.envelope.taskId,'w1',first.fence,{status:'completed'});
  fs.writeFileSync(kill,'');assert.equal(q.claim('w2','readonly-runner'),null,'noodstop actief');
  fs.rmSync(kill);assert.ok(q.claim('w2','readonly-runner'));
});
test('verificatie: de uitvoerder verifieert zijn eigen resultaat niet; ongeldige overgangen worden geweigerd; auditketen klopt en detecteert manipulatie',()=>{
  const q=queue(),e=make();q.submit(e,'chatgpt');
  assert.throws(()=>q.verify(e.taskId,'quality',true),/Ongeldige overgang/);
  q.approve(e.taskId,'eelco');const c=q.claim('worker-x','readonly-runner');q.start(e.taskId,'worker-x',c.fence);q.report(e.taskId,'worker-x',c.fence,{status:'completed'});
  q.verify(e.taskId,'quality',true,'onafhankelijk gecontroleerd');assert.equal(q.get(e.taskId).state,'verified');
  assert.throws(()=>q.cancel(e.taskId,'eelco'),/Ongeldige overgang/);
  assert.ok(q.verifyChain().ok);
  q.db.prepare("UPDATE audit SET actor='aanvaller' WHERE id=2").run();assert.equal(q.verifyChain().ok,false);
});

function fixtureRepo(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'orc-w-')),dir=path.join(root,'repo');fs.mkdirSync(dir);
  const sh=(...a)=>{const r=spawnSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false',...a],{encoding:'utf8'});if(r.status!==0)throw Error(r.stderr);return r.stdout.trim();};
  sh('init','-q');fs.writeFileSync(path.join(dir,'a.txt'),'een\n');sh('add','.');sh('commit','-q','-m','eerste commit');
  for(let i=0;i<60;i++)fs.writeFileSync(path.join(dir,'bestand-met-een-lange-naam-'+String(i).padStart(3,'0')+'.txt'),'x');
  fs.writeFileSync(path.join(dir,'b.txt'),'twee\n');sh('add','.');sh('commit','-q','-m','tweede commit met Bearer abcdefghijklmnopqrstuvwxyz123456 erin');
  return {root,dir,commit:sh('rev-parse','HEAD')};
}
test('runner: alleen-lezen git-opdrachten op een exacte commit; geheimen in uitvoer worden opgeschoond; uitvoer is begrensd',async()=>{
  const f=fixtureRepo(),ctx={key:KEY,repos:{'voorbeeld/repo':f.dir},workRoot:f.root,workerId:'w1',now:T};
  const run=async over=>runReadonly(job.create(spec({commit:f.commit,...over}),KEY,{now:T}),ctx);
  const log=await run({command:'git-log'});assert.equal(log.status,'completed');assert.match(log.outputTail,/tweede commit/);assert.doesNotMatch(log.outputTail,/abcdefghijklmnopqrstuvwxyz123456/);
  assert.match((await run({command:'count-files'})).outputTail,/^62 bestanden/);
  assert.match((await run({command:'show-stat'})).outputTail,/b\.txt/);
  const small=await run({command:'list-files',maxOutputKb:1});assert.equal(small.truncated,true);assert.ok(small.outputTail.length<=1024);
  assert.equal((await run({commit:'c'.repeat(40)})).status,'error');
  assert.equal((await runReadonly(job.create(spec({commit:f.commit,repo:'ander/repo'}),KEY,{now:T}),ctx)).status,'error');
  const tampered={...job.create(spec({commit:f.commit}),KEY,{now:T}),commit:'d'.repeat(40)};assert.equal((await runReadonly(tampered,ctx)).status,'rejected');
  const wrongKey=await runReadonly(job.create(spec({commit:f.commit}),'andere-sleutel-0123456789',{now:T}),ctx);assert.equal(wrongKey.status,'rejected');
});
test('runner: een repository buiten de werkmap (symlink) wordt geweigerd',async()=>{
  const f=fixtureRepo(),outside=fs.mkdtempSync(path.join(os.tmpdir(),'orc-o-')),link=path.join(f.root,'link');fs.symlinkSync(outside,link);
  const r=await runReadonly(job.create(spec({commit:f.commit}),KEY,{now:T}),{key:KEY,repos:{'voorbeeld/repo':link},workRoot:f.root,workerId:'w',now:T});
  assert.equal(r.status,'error');assert.match(r.reason,/buiten de werkmap/);
});
test('einde-tot-einde: indienen → goedkeuren → claimen → uitvoeren → rapporteren → onafhankelijk verifiëren',async()=>{
  const f=fixtureRepo(),q=queue(),reg=new Registry();reg.register({id:'readonly-runner',account:'orch-runner'});
  const e=job.create(spec({commit:f.commit}),KEY,{now:T});
  q.submit(e,'chatgpt');assert.equal(q.get(e.taskId).state,'proposed');
  q.approve(e.taskId,'eelco');
  const out=await cycle({queue:q,registry:reg,agentId:'readonly-runner',workerId:'orch-runner',runner:env=>runReadonly(env,{key:KEY,repos:{'voorbeeld/repo':f.dir},workRoot:f.root,workerId:'orch-runner',now:T})});
  assert.equal(out.state,'reported');assert.match(q.get(e.taskId).result.outputTail,/eerste commit/);
  q.verify(e.taskId,'quality',true);assert.equal(q.get(e.taskId).state,'verified');
  assert.equal((await cycle({queue:q,registry:reg,agentId:'readonly-runner',workerId:'orch-runner',runner:async()=>({})})).idle,true);
  assert.ok(q.verifyChain().ok);
  // een opdracht voor een onbekende repository mislukt en wordt als mislukt geregistreerd
  const e2=job.create(spec({commit:f.commit,repo:'ander/repo'}),KEY,{now:T});q.submit(e2,'chatgpt');q.approve(e2.taskId,'eelco');
  const bad=await cycle({queue:q,registry:reg,agentId:'readonly-runner',workerId:'orch-runner',runner:env=>runReadonly(env,{key:KEY,repos:{'voorbeeld/repo':f.dir},workRoot:f.root,workerId:'x',now:T})});
  assert.equal(bad.state,'failed');
});
test('registratie en resourceplanning: eigen serviceaccounts, geen root, Claude Code vraagt ≥ 4 GB vrij geheugen',()=>{
  const r=new Registry();r.register({id:'claude-code',account:'claude-worker'});r.register({id:'codex',account:'codex-worker'});
  assert.throws(()=>r.register({id:'quality',account:'codex-worker'}),/gedeeld/);assert.throws(()=>r.register({id:'quality',account:'root'}),/root/);assert.throws(()=>r.register({id:'ander',account:'x1'}),/Onbekende/);
  const cc=r.get('claude-code');
  assert.equal(canStart({agent:cc,freeMb:3000}).ok,false);assert.match(canStart({agent:cc,freeMb:3000}).reason,/te weinig geheugen/);
  assert.equal(canStart({agent:cc,freeMb:5000}).ok,true);assert.equal(canStart({agent:cc,freeMb:9000,running:['claude-code']}).ok,false);
  assert.deepEqual(r.get('claude-code').kinds,['implement']);
});
test('grenzen: de orchestrator-code bevat geen shell, eval, netwerk of schrijf-eindpunten',()=>{
  for(const f of ['job.cjs','queue.cjs','runner.cjs','orchestrator.cjs']){
    const t=fs.readFileSync(path.join(__dirname,'../orchestrator',f),'utf8');
    assert.doesNotMatch(t,/shell\s*:\s*true|child_process['"]\)\.exec\b|\beval\(|new Function|require\(['"]node:(http|https|net|dgram|tls)['"]\)|\bfetch\(|\/api\/services/,f);
  }
});
