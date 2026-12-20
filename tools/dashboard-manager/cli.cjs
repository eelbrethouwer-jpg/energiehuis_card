#!/usr/bin/env node
'use strict';
// Gebruik: node cli.cjs --config <manager.config.json> <actie> [argumenten]   of   node cli.cjs --config <...> command '<json>'
// Het token staat in een bestand BUITEN deze repository (tokenFile, modus 0600) en wordt nooit geprint of gelogd. Zonder tokenFile (YAML-bestandsroute) is geen token nodig.
const fs=require('node:fs'),path=require('node:path');
const {DashboardManager}=require('./manager.cjs');
const {YamlFileBackend,WsBackend}=require('./backends.cjs');
const {HaSocket}=require('./ws-client.cjs');
function insideGit(p){let d=path.dirname(path.resolve(p));for(;;){if(fs.existsSync(path.join(d,'.git')))return true;const up=path.dirname(d);if(up===d)return false;d=up;}}
function readToken(file){
  const st=fs.statSync(file);if(!st.isFile())throw Error('tokenFile is geen bestand');
  if(st.mode&0o077)throw Error('tokenFile moet modus 0600 hebben (niet leesbaar voor anderen)');
  if(insideGit(file))throw Error('tokenFile staat in een Git-werkmap: bewaar het token buiten versiebeheer');
  return fs.readFileSync(file,'utf8').trim();
}
async function build(cfg){
  const base={allowedDashboards:cfg.allowedDashboards,backupDir:cfg.backupDir,proposalsDir:cfg.proposalsDir,exportDir:cfg.exportDir,auditFile:cfg.auditFile,statusFile:cfg.statusFile,applyEnabled:cfg.applyEnabled===true};
  if(cfg.backend==='yaml'){
    // Lezen van andere dashboards en entiteiten vereist wel een verbinding; zonder tokenFile zijn alleen validatie op voorstellen en het bestandsdashboard beschikbaar.
    const yaml=new YamlFileBackend({dir:cfg.dashboardsDir});
    let socket=null,reader={list:async()=>[],states:async()=>({}),read:u=>yaml.read(u)};
    if(cfg.tokenFile){socket=await new HaSocket({url:cfg.haWsUrl,token:readToken(cfg.tokenFile)}).connect();const w=new WsBackend({socket,allowWrite:[]});reader={list:()=>w.list(),states:()=>w.states(),read:u=>w.read(u)};}
    return {manager:new DashboardManager({reader,target:yaml,cfg:base}),close:()=>socket&&socket.close()};
  }
  if(cfg.backend==='websocket'){
    const socket=await new HaSocket({url:cfg.haWsUrl,token:readToken(cfg.tokenFile)}).connect();
    const w=new WsBackend({socket,allowWrite:cfg.allowedDashboards});
    return {manager:new DashboardManager({reader:{list:()=>w.list(),states:()=>w.states(),read:u=>w.read(u)},target:w,cfg:base}),close:()=>socket.close()};
  }
  throw Error('backend moet "yaml" of "websocket" zijn');
}
async function main(argv){
  const i=argv.indexOf('--config');if(i<0)throw Error('--config <bestand> is verplicht');
  const cfg=JSON.parse(fs.readFileSync(argv[i+1],'utf8')),rest=argv.filter((_,k)=>k!==i&&k!==i+1),[action,...args]=rest;
  const {manager,close}=await build(cfg);
  try{
    let out;
    if(action==='command')out=await manager.command(JSON.parse(args[0]));
    else out=await manager.command({schema:'aio-dashboard-command/1',action,dashboard:args[0]&&!args[0].endsWith('.json')?args[0]:cfg.allowedDashboards[0],proposal:args.find(a=>a.endsWith('.json')),approveSha:(args.find(a=>a.startsWith('--approve='))||'').slice(10)||undefined,backupId:args.find(a=>/^\d{8}T/.test(a)),allowMissing:args.includes('--allow-missing')||undefined});
    process.stdout.write(JSON.stringify(out,null,2)+'\n');
  }finally{close();}
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{process.stderr.write('FOUT: '+e.message+'\n');process.exitCode=1;});
module.exports={readToken,build,main};
