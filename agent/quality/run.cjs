'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {QualityAgent,validateConfig}=require('./agent.cjs');
const {Scheduler}=require('../core/scheduler.cjs');
const {acquireLock}=require('../lib.cjs');
const {attest,createAdapter}=require('./isolation.cjs');
const args=process.argv.slice(2),force=args.includes('--force'),hostExecution=args.includes('--without-isolation');
const [command='once',configArg,only]=args.filter(a=>!a.startsWith('--'));
(async()=>{
  if(!['once','start','verify','candidates'].includes(command))throw Error('Usage: node agent/quality/run.cjs [once|start|verify|candidates] [config.json] [repository] [--force] [--without-isolation]');
  const file=path.resolve(configArg||path.join(__dirname,'config.example.json'));
  const config=validateConfig(JSON.parse(fs.readFileSync(file,'utf8')));
  config.stateDir=path.resolve(path.dirname(file),config.stateDir);
  if(command==='verify'){
    const proof=await attest(createAdapter(config.isolation));
    console.log(JSON.stringify(proof,null,2));
    if(!proof.ok)process.exitCode=2;
    return;
  }
  if(command==='start'&&hostExecution)throw Error('--without-isolation is alleen toegestaan bij once');
  if(command==='start'&&config.allowUnattended!==true)throw Error('Onbeheerd testen staat uit. Zet allowUnattended alleen aan na toestemming: dit voert nieuwe code automatisch uit.');
  const agent=new QualityAgent({config,hostExecution,unattended:command==='start'});
  // Vóór het plannen al stoppen als onbeheerd draaien niet veilig kan.
  if(command==='start')await agent.gate();
  const release=acquireLock(agent.stateFile);
  const names=only?[only]:config.repositories.map(r=>r.name);
  const report=run=>{
    console.log(`${run.name} ${run.candidate.branch} ${run.sha.slice(0,7)}: ${run.status}${run.reused?' (eerder bepaald)':''} ${run.file||''}`);
    for(const warning of [...(run.warnings||[]),...(run.notes||[])])console.log('  let op: '+warning);
    if(run.status!=='GO')process.exitCode=2;
  };
  // Een kandidaat die niet te beoordelen is, houdt de andere niet tegen.
  const candidates=async name=>{
    for(const branch of await agent.candidates(name)){
      try{report(await agent.assess(name,{force,candidate:branch}));}
      catch(error){console.error(`${name} ${branch}: niet beoordeeld, ${error.message}`);process.exitCode=2;}
    }
  };
  const sweep=async()=>{
    for(const name of names){
      const run=await agent.assess(name,{force});
      console.log(`${name} ${run.sha.slice(0,7)}: ${run.status}${run.reused?' (eerder bepaald)':''} ${run.file||''}`);
      if(run.status!=='GO')process.exitCode=2;
      await candidates(name);
    }
  };
  if(command==='once'){try{await sweep();}finally{release();}return;}
  if(command==='candidates'){try{for(const name of names)await candidates(name);}finally{release();}return;}
  const scheduler=new Scheduler({logger:console});
  scheduler.every('assess',3600000,sweep);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{scheduler.stop();release();process.exit(0);});
  await scheduler.trigger('assess');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
