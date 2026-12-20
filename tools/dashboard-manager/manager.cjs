'use strict';
// Begrensde dashboardbeheerder. Alleen de acties in ACTIONS bestaan; elke andere opdracht wordt geweigerd. Alles wat schrijft is gebonden aan de allowlist, aan een goedgekeurde hash van de EXACTE nieuwe
// configuratie, aan een voorafgaande back-up en aan een controle achteraf (met automatisch herstel). Tokens komen hier niet voor.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validate,canonicalJson,sha256}=require('./guard.cjs');
const {diff}=require('./diff.cjs');
const {checkPath}=require('./backends.cjs');
const ACTIONS=['list-dashboards','list-entities','export','validate','diff','apply','rollback','list-backups','status'];
const COMMAND_KEYS=new Set(['schema','commandId','action','dashboard','proposal','approveSha','backupId','allowMissing']);
const PROPOSAL=/^[a-z0-9][a-z0-9._-]{0,60}\.json$/,BACKUP=/^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}$/,ID=/^[A-Za-z0-9._-]{1,64}$/;
class DashboardManager{
  // reader: {list(),states(),read(urlPath)}. target: backend voor het Beta-dashboard {read(),write()}. cfg: {allowedDashboards,backupDir,proposalsDir,exportDir,auditFile,statusFile,applyEnabled}
  constructor({reader,target,cfg,clock=()=>Date.now()}){
    if(!cfg||!Array.isArray(cfg.allowedDashboards)||!cfg.allowedDashboards.length)throw Error('allowedDashboards is verplicht');
    cfg.allowedDashboards.forEach(checkPath);
    this.reader=reader;this.target=target;this.cfg=cfg;this.clock=clock;this.last={};
  }
  allowed(urlPath){checkPath(urlPath);if(!this.cfg.allowedDashboards.includes(urlPath))throw Error(`dashboard ${urlPath} staat niet op de allowlist`);return urlPath;}
  audit(entry){if(!this.cfg.auditFile)return;fs.mkdirSync(path.dirname(this.cfg.auditFile),{recursive:true});fs.appendFileSync(this.cfg.auditFile,JSON.stringify({at:new Date(this.clock()).toISOString(),...entry})+'\n',{mode:0o600});}
  writeStatus(extra={}){
    if(!this.cfg.statusFile)return;
    const s={schema:'aio-dashboard-status/1',updatedAt:new Date(this.clock()).toISOString(),mode:this.cfg.applyEnabled?'apply-enabled':'dry-run-only',backend:this.target.kind,allowedDashboards:this.cfg.allowedDashboards,last:this.last,
      openAcceptance:['echte Home Assistant-verbinding niet getest','AI Dashboard Beta nog niet aangemaakt of toegepast in Home Assistant','iPhone-opdrachtroute nog niet gebouwd'],...extra};
    fs.mkdirSync(path.dirname(this.cfg.statusFile),{recursive:true});fs.writeFileSync(this.cfg.statusFile,JSON.stringify(s,null,2)+'\n',{mode:0o600});
  }
  async listDashboards(){return (await this.reader.list()).map(d=>({url_path:d.url_path,title:d.title,mode:d.mode,show_in_sidebar:d.show_in_sidebar}));}
  async listEntities(domainFilter=null){return Object.keys(await this.statesMap()).filter(e=>!domainFilter||e.startsWith(domainFilter+'.')).sort();}
  async statesMap(){const s=await this.reader.states();return Array.isArray(s)?Object.fromEntries(s.map(x=>[x.entity_id,x])):s;}
  async exportDashboard(urlPath){const c=await this.reader.read(urlPath);if(c===null)throw Error('dashboard niet gevonden');
    if(this.cfg.exportDir){fs.mkdirSync(this.cfg.exportDir,{recursive:true});fs.writeFileSync(path.join(this.cfg.exportDir,checkPath(urlPath)+'.json'),canonicalJson(c)+'\n',{mode:0o600});}
    const r={urlPath,sha256:sha256(c),views:(c.views||[]).length,entities:validate(c).entities.length};this.audit({action:'export',dashboard:urlPath,sha:r.sha256});this.last.export=r;this.writeStatus();return r;}
  async validateConfig(config){return validate(config,{states:new Set(Object.keys(await this.statesMap()))});}
  async current(urlPath){return this.target.read(urlPath);}
  async diffConfig(urlPath,config){this.allowed(urlPath);return diff(await this.current(urlPath),config);}
  backupDir(urlPath){return path.join(this.cfg.backupDir,checkPath(urlPath));}
  listBackups(urlPath){const d=this.backupDir(this.allowed(urlPath));return fs.existsSync(d)?fs.readdirSync(d).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).filter(f=>BACKUP.test(f)).sort():[];}
  makeBackup(urlPath,config){
    const d=this.backupDir(urlPath);fs.mkdirSync(d,{recursive:true,mode:0o700});
    const id=new Date(this.clock()).toISOString().replace(/[-:]|\.\d+/g,'')+'-'+sha256(config).slice(0,12);
    fs.writeFileSync(path.join(d,id+'.json'),canonicalJson(config)+'\n',{mode:0o600});
    const all=this.listBackups(urlPath);for(const old of all.slice(0,-50))fs.unlinkSync(path.join(d,old+'.json'));
    return id;
  }
  // Plan (altijd veilig) of toepassen (alleen met applyEnabled, goedgekeurde hash en geslaagde validatie).
  async apply(urlPath,config,{approveSha=null,allowMissing=false,commandId=null}={}){
    this.allowed(urlPath);
    const v=await this.validateConfig(config),d=await this.diffConfig(urlPath,config);
    const plan={dashboard:urlPath,sha256:v.sha256,errors:v.errors,warnings:v.warnings,diff:d.summary,applied:false};
    const refuse=reason=>{this.audit({commandId,action:'apply',dashboard:urlPath,sha:v.sha256,result:'refused',reason});this.last.apply={...plan,refused:reason};this.writeStatus();return {...plan,refused:reason};};
    if(v.errors.length)return refuse('validatiefouten');
    const missing=v.warnings.filter(w=>/ontbreekt in Home Assistant/.test(w));
    if(missing.length&&!allowMissing)return refuse('ontbrekende entiteiten (gebruik allowMissing alleen bewust)');
    if(!this.cfg.applyEnabled)return refuse('toepassen is uitgeschakeld (dry-run); zet applyEnabled in de lokale configuratie');
    if(approveSha!==v.sha256)return refuse('goedgekeurde hash ontbreekt of komt niet overeen met deze configuratie');
    const before=await this.current(urlPath),backupId=before?this.makeBackup(urlPath,before):null;
    await this.target.write(urlPath,config);
    const after=await this.current(urlPath);
    if(!after||sha256(after)!==v.sha256){
      let restored=false;if(before){try{await this.target.write(urlPath,before);restored=sha256(await this.current(urlPath))===sha256(before);}catch{}}
      this.audit({commandId,action:'apply',dashboard:urlPath,sha:v.sha256,result:'verification_failed',restored});this.last.apply={...plan,refused:'controle na schrijven mislukte',restored};this.writeStatus();
      throw Error('controle na schrijven mislukte'+(restored?'; vorige configuratie is hersteld':'; HERSTEL MISLUKT: herstel handmatig met rollback'));
    }
    this.audit({commandId,action:'apply',dashboard:urlPath,sha:v.sha256,backupId,result:'applied'});this.last.apply={...plan,applied:true,backupId};this.writeStatus();
    return {...plan,applied:true,backupId};
  }
  async rollback(urlPath,backupId,{commandId=null}={}){
    this.allowed(urlPath);if(!BACKUP.test(String(backupId)))throw Error('ongeldig back-up-id');
    if(!this.cfg.applyEnabled)throw Error('terugzetten is uitgeschakeld (dry-run)');
    const file=path.join(this.backupDir(urlPath),backupId+'.json');if(!fs.existsSync(file))throw Error('back-up niet gevonden');
    const config=JSON.parse(fs.readFileSync(file,'utf8')),v=validate(config);if(v.errors.length)throw Error('back-up voldoet niet meer aan de regels: '+v.errors[0]);
    const before=await this.current(urlPath),safety=before?this.makeBackup(urlPath,before):null;
    await this.target.write(urlPath,config);
    if(sha256(await this.current(urlPath))!==sha256(config))throw Error('controle na terugzetten mislukte');
    this.audit({commandId,action:'rollback',dashboard:urlPath,backupId,safetyBackupId:safety,result:'restored'});this.last.rollback={dashboard:urlPath,backupId,safetyBackupId:safety};this.writeStatus();
    return {dashboard:urlPath,restored:backupId,safetyBackupId:safety};
  }
  loadProposal(name){
    if(!PROPOSAL.test(String(name)))throw Error('ongeldige voorstelnaam');
    const f=path.join(this.cfg.proposalsDir,name);if(path.dirname(path.resolve(f))!==path.resolve(this.cfg.proposalsDir))throw Error('voorstel buiten de voorstellenmap');
    try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{throw Error('voorstel onleesbaar of geen geldige JSON');}
  }
  // Opdrachtroute vanuit het Orchestrator-platform: strikt schema, alleen de bekende acties en velden.
  async command(cmd){
    if(!cmd||typeof cmd!=='object'||Array.isArray(cmd))throw Error('opdracht moet een object zijn');
    for(const k of Object.keys(cmd))if(!COMMAND_KEYS.has(k))throw Error(`onbekend veld in opdracht: ${k}`);
    if(cmd.schema!=='aio-dashboard-command/1')throw Error('onbekend schema');
    if(!ACTIONS.includes(cmd.action))throw Error(`actie niet toegestaan: ${String(cmd.action).slice(0,40)}`);
    if(cmd.commandId!==undefined&&!ID.test(String(cmd.commandId)))throw Error('ongeldig commandId');
    const id=cmd.commandId??null,dash=cmd.dashboard;
    switch(cmd.action){
      case 'list-dashboards':return {dashboards:await this.listDashboards()};
      case 'list-entities':return {entities:await this.listEntities()};
      case 'export':return this.exportDashboard(dash);
      case 'validate':{const c=this.loadProposal(cmd.proposal),v=await this.validateConfig(c);return {errors:v.errors,warnings:v.warnings,sha256:v.sha256,entities:v.entities};}
      case 'diff':return this.diffConfig(dash,this.loadProposal(cmd.proposal));
      case 'apply':return this.apply(dash,this.loadProposal(cmd.proposal),{approveSha:cmd.approveSha,allowMissing:cmd.allowMissing===true,commandId:id});
      case 'rollback':return this.rollback(dash,cmd.backupId,{commandId:id});
      case 'list-backups':return {backups:this.listBackups(dash)};
      case 'status':this.writeStatus();return {last:this.last,mode:this.cfg.applyEnabled?'apply-enabled':'dry-run-only'};
    }
  }
}
module.exports={DashboardManager,ACTIONS};
