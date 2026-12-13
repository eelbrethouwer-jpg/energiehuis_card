'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {QualityAgent,validateConfig}=require('./agent.cjs');
const {Scheduler}=require('../core/scheduler.cjs');
const {acquireLock}=require('../lib.cjs');
const args=process.argv.slice(2),force=args.includes('--force');
const [command='once',configArg,only]=args.filter(a=>a!=='--force');
(async()=>{
  if(!['once','start'].includes(command))throw Error('Usage: node agent/quality/run.cjs [once|start] [config.json] [repository] [--force]');
  const file=path.resolve(configArg||path.join(__dirname,'config.example.json'));
  const config=validateConfig(JSON.parse(fs.readFileSync(file,'utf8')));
  config.stateDir=path.resolve(path.dirname(file),config.stateDir);
  if(command==='start'&&config.allowUnattended!==true)throw Error('Onbeheerd testen staat uit. Zet allowUnattended alleen aan na toestemming: dit voert nieuwe code automatisch uit.');
  const agent=new QualityAgent({config});
  const release=acquireLock(agent.stateFile);
  const names=only?[only]:config.repositories.map(r=>r.name);
  const sweep=async()=>{
    for(const name of names){
      const run=await agent.assess(name,{force});
      console.log(`${name} ${run.sha.slice(0,7)}: ${run.status}${run.reused?' (eerder bepaald)':''} ${run.file||''}`);
      if(run.status!=='GO')process.exitCode=2;
    }
  };
  if(command==='once'){try{await sweep();}finally{release();}return;}
  const scheduler=new Scheduler({logger:console});
  scheduler.every('assess',3600000,sweep);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{scheduler.stop();release();process.exit(0);});
  await scheduler.trigger('assess');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
