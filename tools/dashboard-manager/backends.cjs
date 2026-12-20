'use strict';
// Twee opslagroutes voor het BETA-dashboard. Schrijven kan alleen naar dashboards op de allowlist; lezen mag voor alle dashboards (export). Nooit de opslagmap van Home Assistant rechtstreeks.
const fs=require('node:fs'),path=require('node:path');
const {canonicalJson}=require('./guard.cjs');
const URL_PATH=/^[a-z0-9]+(-[a-z0-9]+)+$/;          // zoals Home Assistant: kleine letters, cijfers en minstens één koppelteken
const checkPath=p=>{if(typeof p!=='string'||!URL_PATH.test(p)||p.length>40)throw Error('ongeldige dashboard-url_path');return p;};
// YAML-modus: de configuratie staat als bestand (JSON is geldige YAML) in de map die Home Assistant als dashboardmap kent. Geen token nodig.
class YamlFileBackend{
  constructor({dir}){this.dir=path.resolve(dir);this.kind='yaml-file';}
  file(urlPath){return path.join(this.dir,checkPath(urlPath)+'.yaml');}
  async read(urlPath){try{return JSON.parse(fs.readFileSync(this.file(urlPath),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw Error('dashboardbestand onleesbaar of geen geldige JSON');}}
  async write(urlPath,config){fs.mkdirSync(this.dir,{recursive:true});const f=this.file(urlPath),tmp=f+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,canonicalJson(config)+'\n',{mode:0o644});fs.renameSync(tmp,f);}
}
// Opslagmodus via de WebSocket-API. Het token heeft in de praktijk beheerdersrechten: daarom beperkt DEZE laag zich tot lezen en tot opslaan van de allowlist-dashboards.
class WsBackend{
  constructor({socket,allowWrite}){this.socket=socket;this.allowWrite=new Set(allowWrite||[]);this.kind='websocket';}
  async list(){return this.socket.request('lovelace/dashboards/list');}
  async states(){return this.socket.request('get_states');}
  async read(urlPath){try{return await this.socket.request('lovelace/config',{url_path:urlPath==='lovelace'?null:checkPath(urlPath),force:false});}catch(e){if(/config_not_found/.test(e.message))return null;throw e;}}
  async write(urlPath,config){checkPath(urlPath);if(!this.allowWrite.has(urlPath))throw Error('schrijven naar dit dashboard is niet toegestaan');await this.socket.request('lovelace/config/save',{url_path:urlPath,config},{write:true});}
}
module.exports={YamlFileBackend,WsBackend,checkPath};
