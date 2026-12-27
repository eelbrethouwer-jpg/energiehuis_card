'use strict';
// Gebruik: node agent/infrastructure/run.cjs once|start <config.json>. Het token komt uitsluitend uit de omgeving (HA_TOKEN).
const fs=require('node:fs'),path=require('node:path');
const {HomeAssistantReader}=require('../lib.cjs');
const {StatsSocket,wsUrl}=require('../beta/ha-ws-readonly.cjs');
const {acquire}=require('../core/lock.cjs');
const {Scheduler}=require('../core/scheduler.cjs');
const {InfrastructureAgent,validateConfig,VERSION}=require('./agent.cjs');
const {createServer}=require('./server.cjs');
async function main([mode='once',file='infrastructure-config.json']){
  if(!['once','start'].includes(mode))throw Error('Gebruik: run.cjs once|start <config.json>');
  const full=path.resolve(file),config=validateConfig(JSON.parse(fs.readFileSync(full,'utf8')));
  for(const k of ['stateFile','statusFile'])if(config[k])config[k]=path.resolve(path.dirname(full),config[k]);
  const token=process.env.HA_TOKEN,{release}=acquire(config.stateFile+'.lock');
  try{
    const agent=new InfrastructureAgent({config,reader:new HomeAssistantReader(config.homeAssistantUrl,token),openStats:()=>new StatsSocket({url:wsUrl(config.homeAssistantUrl),token:String(token||'').trim()}).connect()});
    if(mode==='once'){process.stdout.write(JSON.stringify(await agent.refresh(),null,1)+'\n');return release();}
    const jobs=new Scheduler(),server=createServer({getView:()=>agent.view(),port:config.statusPort,host:config.statusHost,allowedPeer:config.statusAllowedPeer});
    jobs.every('analyse',config.intervalMinutes*60000,()=>agent.refresh());jobs.trigger('analyse');
    const stop=()=>{jobs.stop();server.close();release();process.exit();};
    server.on('error',e=>{console.error('Infrastructure Agent server:',e.message);process.exitCode=1;stop();});
    for(const s of ['SIGINT','SIGTERM'])process.on(s,stop);
    process.stdout.write(`Infrastructure Agent ${VERSION} gestart (alleen lezen).\n`);
  }catch(error){release();throw error;}
}
main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
