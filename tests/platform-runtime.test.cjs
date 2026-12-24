'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {AgentRuntime,Blocked}=require('../agent/platform/runtime.cjs');
const {Chain}=require('../agent/platform/orchestrator.cjs');
const {allAgents}=require('../agent/platform/agents/index.cjs');
const {AGENTS}=require('../agent/core/policy.cjs');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'platform-'));
const task=(id,agent,input)=>({schema:'aio-task/1',id,agent,input,requestedBy:'test'});
const echo={id:'family',version:'t',run:(input,{memory})=>{memory.n=(memory.n||0)+1;if(input.fail)throw Error('stuk');if(input.block)throw new Blocked('mist gegevens');return {n:memory.n};}};
const runtimeFor=dir=>new AgentRuntime({dir,agents:[echo]});

test('runtime: alle negen agents uit het rechtenbeleid zijn geregistreerd',()=>{
  const dir=temp(),runtime=new AgentRuntime({dir,agents:allAgents(new Chain({dir}))});
  assert.deepEqual([...runtime.agents.keys()].sort(),Object.keys(AGENTS).sort());
});
test('runtime: ongeldige taak en onbekende velden worden geweigerd',()=>{
  const r=runtimeFor(temp());
  assert.throws(()=>r.run({...task('a','family',{}),extra:1}),/Onbekend taakveld/);
  assert.throws(()=>r.run(task('a','energy',{})),/Onbekende agent/);
  assert.throws(()=>r.run({...task('a','family',{}),schema:'x'}),/taakschema/);
});
test('runtime: dezelfde taak wordt niet twee keer uitgevoerd, andere inhoud wordt geweigerd',()=>{
  const r=runtimeFor(temp());
  assert.equal(r.run(task('a','family',{x:1})).output.n,1);
  const again=r.run(task('a','family',{x:1}));
  assert.equal(again.reused,true);assert.equal(again.output.n,1);
  assert.throws(()=>r.run(task('a','family',{x:2})),/andere inhoud/);
});
test('runtime: geheugen overleeft een herstart en wordt niet bewaard na een fout',()=>{
  const dir=temp();
  runtimeFor(dir).run(task('a','family',{}));
  assert.equal(runtimeFor(dir).run(task('b','family',{fail:true})).status,'failed');
  assert.equal(runtimeFor(dir).run(task('c','family',{block:true})).status,'blocked');
  assert.equal(runtimeFor(dir).run(task('d','family',{})).output.n,2);
  assert.deepEqual(runtimeFor(dir).status('family'),{...runtimeFor(dir).status('family'),done:2,failed:1,blocked:1});
});
test('runtime: een onderbroken taak wordt niet vanzelf herhaald',()=>{
  const dir=temp(),r=runtimeFor(dir);
  r.run(task('a','family',{}));
  const file=path.join(dir,'platform-state.json'),data=JSON.parse(fs.readFileSync(file));
  data.tasks.a.status='running';delete data.tasks.a.output;fs.writeFileSync(file,JSON.stringify(data));
  assert.deepEqual(runtimeFor(dir).recover(),['a']);
  const again=runtimeFor(dir).run(task('a','family',{}));
  assert.equal(again.status,'interrupted');assert.equal(again.reused,true);
});
test('runtime: auditlog bevat geen invoer of uitvoer en de keten klopt',()=>{
  const dir=temp(),r=runtimeFor(dir);
  r.run(task('a','family',{geheim:'Fictieve Naam'}));
  assert.doesNotMatch(fs.readFileSync(path.join(dir,'platform-audit.jsonl'),'utf8'),/Fictieve Naam/);
  assert.equal(r.audit.verify().ok,true);
});
test('runtime: herstel laat de taak van een nog lopende agent met rust',()=>{
  const dir=temp(),r=runtimeFor(dir);
  r.run(task('a','family',{}));
  const file=path.join(dir,'platform-state.json'),data=JSON.parse(fs.readFileSync(file));
  data.tasks.a.status='running';fs.writeFileSync(file,JSON.stringify(data));
  const lock=require('../agent/core/lock.cjs').acquire(path.join(dir,'agent-family.lock'));
  try{assert.deepEqual(r.recover(),[]);}finally{lock.release();}
  assert.deepEqual(r.recover(),['a']);
});
