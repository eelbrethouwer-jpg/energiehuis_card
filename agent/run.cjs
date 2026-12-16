'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {validateConfig,JsonStore,acquireLock,HomeAssistantReader,EnergyAgent}=require('./lib.cjs');
const {createStatusServer}=require('./status-server.cjs');
const {AuditLog}=require('./core/audit.cjs');
const {versionOf,reviewState,pastChoice}=require('./core/approvals.cjs');
const [command='start',configPath='config.json',id,choice,version]=process.argv.slice(2);
// Token (van de leesproxy; nooit een HA-token): $HA_TOKEN, of een bestand ($HA_TOKEN_FILE / systemd-credential "ha-token"). Een bestand mag niet groep/wereld-leesbaar zijn.
function readToken(){
  if(process.env.HA_TOKEN)return process.env.HA_TOKEN;
  const file=process.env.HA_TOKEN_FILE||(process.env.CREDENTIALS_DIRECTORY?path.join(process.env.CREDENTIALS_DIRECTORY,'ha-token'):'');
  if(!file)return undefined;
  if(!process.env.CREDENTIALS_DIRECTORY&&(fs.statSync(file).mode&0o077)!==0)throw Error('HA_TOKEN_FILE must not be group/world accessible');
  return fs.readFileSync(file,'utf8').trim();
}
try{
  const file=path.resolve(configPath);
  const config=validateConfig(JSON.parse(fs.readFileSync(file,'utf8')));
  config.stateFile=path.resolve(path.dirname(file),config.stateFile||'agent-state.json');
  const store=new JsonStore(config.stateFile);
  if(command==='start')store.loadOrRecover();else store.load();
  if(command==='status'){
    process.stdout.write(JSON.stringify({agent:store.data.agent,latest:store.data.latest||null,observations:store.data.observations.slice(-20),decisions:store.data.decisions.slice(-20).map(x=>({...x,version:versionOf(x),review:reviewState(x,store.data.approvals,Date.now()),choice:pastChoice(x,store.data.approvals)}))},null,2)+'\n');
  }else if(command==='review'){
    const record=store.review(id,choice,Date.now(),{version});
    new AuditLog(config.stateFile.replace(/\.json$/i,'')+'.audit.jsonl').append({type:'review',agent:'energy',id,choice,via:'cli'});
    process.stdout.write(JSON.stringify(record)+'\n');
  }else{
    if(!['once','start'].includes(command))throw Error('Usage: node agent/run.cjs [start|once|status|review] [config.json] [decision-id] [approved|rejected|later] [version from status]');
    const releaseLock=acquireLock(config.stateFile);
    const agent=new EnergyAgent({config,store,reader:new HomeAssistantReader(config.homeAssistantUrl,readToken())});
    if(command==='once')agent.run('manual').then(result=>process.stdout.write(JSON.stringify(result,null,2)+'\n')).catch(()=>process.exitCode=1).finally(()=>{agent.stop();releaseLock();});
    else if(command==='start'){
      agent.start();
      const server=createStatusServer(store,config.homeAssistantUrl,config.statusPort,{host:config.statusHost||'127.0.0.1',allowedPeer:config.statusAllowedPeer||null,ingressPage:config.ingressPage===true,localPage:true,approvals:config.approvalsUi===true,agent});
      server.on('error',error=>{console.error('Energy Agent status server:',error.message);agent.stop();releaseLock();process.exitCode=1;});
      for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{agent.stop();server.close();releaseLock();process.exit(0);});
      process.stdout.write('Energy Agent started (read-only); dashboard is not required.\n');
    }
  }
}catch(error){console.error(error.message);process.exitCode=1;}
