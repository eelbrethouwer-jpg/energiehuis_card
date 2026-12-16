'use strict';
// Proof of concept: één gecontroleerde, ALLEEN-LEZEN opdracht door de hele keten, op een tijdelijke fictieve git-repository.
// Geen netwerk, geen AI-aanroep, geen productie, niets op de server geïnstalleerd.   Gebruik: node platform/orchestrator/poc.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const job=require('./job.cjs'),{JobQueue}=require('./queue.cjs'),{runReadonly}=require('./runner.cjs'),{Registry,cycle}=require('./orchestrator.cjs');
(async()=>{
  const key=crypto.randomBytes(32).toString('hex');             // alleen voor deze run, nooit opgeslagen
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'orc-poc-')),dir=path.join(root,'demo');fs.mkdirSync(dir);
  const g=(...a)=>spawnSync('git',['-C',dir,'-c','user.name=demo','-c','user.email=demo@example.invalid','-c','commit.gpgsign=false',...a],{encoding:'utf8'}).stdout.trim();
  g('init','-q');fs.writeFileSync(path.join(dir,'README.md'),'demo\n');g('add','.');g('commit','-q','-m','demo-commit (FICTIEF)');const commit=g('rev-parse','HEAD');
  const q=new JobQueue(new DatabaseSync(':memory:'),{key,owners:['eelco']}),reg=new Registry();reg.register({id:'readonly-runner',account:'orch-runner'});
  const env=job.create({kind:'readonly-inspect',agent:'readonly-runner',repo:'demo/demo',commit,command:'git-log',acceptance:['toont de laatste commit'],requestedBy:'chatgpt'},key);
  const step=(m)=>console.log('•',m);
  step('1. ChatGPT stelt een opdracht voor (ondertekend, alleen-lezen): '+env.taskId);q.submit(env,'chatgpt');
  step('2. Status: '+q.get(env.taskId).state+' — zonder goedkeuring claimt niemand de taak: '+(q.claim('w','readonly-runner')===null));
  q.approve(env.taskId,'eelco');step('3. Eelco keurt goed → '+q.get(env.taskId).state);
  const out=await cycle({queue:q,registry:reg,agentId:'readonly-runner',workerId:'orch-runner',log:(l,m)=>step('   '+m),runner:e=>runReadonly(e,{key,repos:{'demo/demo':dir},workRoot:root,workerId:'orch-runner'})});
  step('4. Worker voerde de opdracht uit → '+out.state+': '+out.result.outputTail.trim());
  q.verify(env.taskId,'quality',true,'onafhankelijk gecontroleerd');step('5. Onafhankelijke controle → '+q.get(env.taskId).state);
  step('6. Auditketen intact: '+q.verifyChain().ok+' ('+q.db.prepare('SELECT COUNT(*) n FROM audit').get().n+' regels)');
  fs.rmSync(root,{recursive:true,force:true});
})().catch(e=>{console.error(e.message);process.exit(1);});
