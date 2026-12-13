'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {GitHubReader}=require('./github.cjs');
const {ProductAgent,validateConfig}=require('./agent.cjs');
const {Scheduler}=require('../core/scheduler.cjs');
const {acquireLock}=require('../lib.cjs');
const [command='once',configPath=path.join(__dirname,'config.example.json')]=process.argv.slice(2);
(async()=>{
  if(!['once','start','purge-private'].includes(command))throw Error('Usage: node agent/product/run.cjs [once|start|purge-private] [config.json]');
  const file=path.resolve(configPath);
  const config=validateConfig(JSON.parse(fs.readFileSync(file,'utf8')));
  config.stateDir=path.resolve(path.dirname(file),config.stateDir);
  const agent=new ProductAgent({config,reader:new GitHubReader({token:process.env.GITHUB_TOKEN||null})});
  const release=acquireLock(agent.stateFile);
  if(command==='purge-private'){
    try{console.log(agent.purgePrivate()+' privérepository(s) uit de opslag verwijderd. Oude rapportbestanden blijven staan.');}finally{release();}
    return;
  }
  if(command==='once'){
    try{const result=await agent.run();console.log(result.status+': '+result.file);}finally{release();}
    return;
  }
  const scheduler=new Scheduler({logger:console});
  // Elk uur kijken of het rapport verouderd is, zodat een herstart geen week overslaat.
  scheduler.every('report',3600000,async()=>{if(agent.due())await agent.run();});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{scheduler.stop();release();process.exit(0);});
  console.log('Product Agent started (read-only).');
  await scheduler.trigger('report');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
