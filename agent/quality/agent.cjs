'use strict';
// Quality Agent (niveau 4): test een exacte commit in een wegwerpmap en legt het bewijs lokaal vast.
// Mergt niet, pusht niet en plaatst niets.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {writeJsonAtomic,loadState,list}=require('../core/store.cjs');
const {ToolRegistry}=require('../core/policy.cjs');
const {AuditLog}=require('../core/audit.cjs');
const processRunner=require('./process.cjs');
const {redact}=processRunner;
const {commandVerdict,reporterArgs,overall,RULES_VERSION}=require('./verdict.cjs');
const {validateIsolation,createAdapter,attest,IsolationError}=require('./isolation.cjs');

const NAME=/^[A-Za-z0-9_.-]+$/,SLUG=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,REF=/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/,ENV_KEY=/^[A-Z][A-Z0-9_]*$/;
const SECRET_KEY=/TOKEN|SECRET|PASSWORD|KEY|CREDENTIAL/;
// Alles wat naar schijf gaat, loopt hierdoor.
const scrub=v=>typeof v==='string'?redact(v):Array.isArray(v)?v.map(scrub):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,scrub(x)])):v;
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
function validateConfig(raw){
  const c={stateDir:'./output',allowUnattended:false,...raw};
  c.isolation=validateIsolation(c.isolation);
  if(!Array.isArray(c.repositories)||!c.repositories.length)throw Error('repositories required');
  const names=new Set();
  c.repositories=c.repositories.map(r=>{
    if(!NAME.test(r.name||'')||/^\.+$/.test(r.name)||names.has(r.name))throw Error('Invalid or duplicate repository name');
    names.add(r.name);
    if(Boolean(r.github)===Boolean(r.path))throw Error(`${r.name}: use either github or path`);
    if(r.github&&(!SLUG.test(r.github)||r.github.split('/').some(p=>/^\.+$/.test(p))))throw Error(`${r.name}: github must be owner/name`);
    if(r.path&&!path.isAbsolute(r.path))throw Error(`${r.name}: path must be absolute`);
    const ref=r.ref||'main';
    if(!REF.test(ref)||ref.includes('..'))throw Error(`${r.name}: invalid ref`);
    if(!Array.isArray(r.commands)||!r.commands.length)throw Error(`${r.name}: commands required`);
    const ids=new Set();
    const commands=r.commands.map(k=>{
      if(!NAME.test(k.id||'')||ids.has(k.id))throw Error(`${r.name}: invalid or duplicate command id`);
      ids.add(k.id);
      if(!Array.isArray(k.argv)||!k.argv.length||k.argv.some(a=>typeof a!=='string'||!a))throw Error(`${r.name}/${k.id}: argv must be a list of strings`);
      const env=k.env||{};
      for(const [key,value] of Object.entries(env))if(!ENV_KEY.test(key)||SECRET_KEY.test(key)||typeof value!=='string'||redact(value)!==value)throw Error(`${r.name}/${k.id}: env may not carry secrets`);
      if(k.argv.some(a=>redact(a)!==a))throw Error(`${r.name}/${k.id}: argv may not carry secrets`);
      const requiredTests=k.requiredTests??[];
      if(!Array.isArray(requiredTests)||requiredTests.some(n=>typeof n!=='string'||!n))throw Error(`${r.name}/${k.id}: requiredTests must be a list of test names`);
      if(requiredTests.length&&!reporterArgs({argv:k.argv,kind:k.kind},'x'))throw Error(`${r.name}/${k.id}: requiredTests needs kind node-test with node --test`);
      const timeoutSeconds=k.timeoutSeconds??600;
      if(!Number.isFinite(timeoutSeconds)||timeoutSeconds<=0||timeoutSeconds>3600)throw Error(`${r.name}/${k.id}: timeoutSeconds must be 1..3600`);
      const allowedSkips=k.allowedSkips??0,minTests=k.minTests??0;
      for(const n of [allowedSkips,minTests])if(!Number.isInteger(n)||n<0)throw Error(`${r.name}/${k.id}: allowedSkips and minTests must be 0 or higher`);
      return {id:k.id,argv:k.argv,env,timeoutSeconds,kind:k.kind||'exit',requiresFile:k.requiresFile||null,allowedSkips,minTests,requiredTests};
    });
    return {...r,ref,commands};
  });
  return c;
}
class QualityAgent{
  // Toestemming om code te draaien bestaat alleen zolang een beoordeling die door de poort is gekomen loopt.
  #grants=new Set();
  // hostExecution komt alleen van de opdrachtregel (--without-isolation), nooit uit het configuratiebestand.
  constructor({config,clock=()=>Date.now(),logger=console,runner=processRunner,adapter=createAdapter(config.isolation,{runner,owner:path.resolve(config.stateDir)}),hostExecution=false,unattended=false,attestor=attest}){
    this.adapter=adapter;this.attestor=attestor;this.hostExecution=hostExecution===true;this.unattended=unattended===true;
    this.config=config;this.clock=clock;this.logger=logger;this.runner=runner;this.inflight=new Map();
    this.dir=path.resolve(config.stateDir);this.stateFile=path.join(this.dir,'quality-state.json');
    const result=r=>r!==null&&typeof r==='object'&&typeof r.id==='string'&&typeof r.verdict==='string';
    this.state=loadState(this.stateFile,{clock,shape:{runs:list(r=>r!==null&&typeof r==='object'&&typeof r.name==='string'&&typeof r.sha==='string'&&Array.isArray(r.results)&&r.results.every(result))}}).data;
    // Oudere opslag bevatte de configuratie leesbaar; die wordt bij het openen alsnog opgeschoond.
    if(this.state.runs.some(r=>typeof r.fingerprint==='string'&&!/^[0-9a-f]{64}$/.test(r.fingerprint))){
      this.state.runs=this.state.runs.map(r=>({...scrub(r),...(typeof r.fingerprint==='string'?{fingerprint:hash(r.fingerprint)}:{})}));
      writeJsonAtomic(this.stateFile,this.state);
    }
    this.audit=new AuditLog(path.join(this.dir,'quality-audit.jsonl'),{clock});
    this.tools=new ToolRegistry({agentId:'quality',audit:this.audit});
    this.tools.register('git.checkout',{effect:'read',description:'Exacte commit in een wegwerpmap zetten',run:(repo,dir)=>this.#checkout(repo,dir)});
    this.tools.register('tests.run',{effect:'code_execution',description:'Geconfigureerd testcommando in de wegwerpmap draaien',
      authorize:grant=>this.#grants.has(grant)&&(grant.isolated?Boolean(this.adapter):!this.adapter&&this.hostExecution&&!this.unattended),
      run:(grant,argv,options)=>grant.isolated?this.adapter.run(argv,options):this.runner.run(argv,options)});
  }
  async #git(args,cwd,home){
    const result=await this.runner.run(['git','-c','credential.helper=','-c','core.autocrlf=false','-c','core.hooksPath=','-c','core.symlinks=false','-c','protocol.ext.allow=never',...args],{cwd,env:this.runner.cleanEnv(home),timeoutMs:300000});
    if(result.code!==0)throw Error(`git ${args[0]} mislukt: ${result.output.trim().split('\n').at(-1)||result.error}`);
    return result.output.trim();
  }
  async #checkout(repo,dir){
    const source=repo.github?`https://github.com/${repo.github}.git`:repo.path,work=path.join(dir,'work');
    await this.#git(['clone','-q','--no-checkout','--',source,work],dir,dir);
    const isSha=/^[0-9a-f]{40}$/.test(repo.ref);
    const sha=await this.#git(['rev-parse','--verify','--end-of-options',(isSha?repo.ref:'origin/'+repo.ref)+'^{commit}'],work,dir);
    await this.#git(['checkout','-q','--detach',sha],work,dir);
    return {work,sha};
  }
  assess(name,{force=false}={}){
    const repo=this.config.repositories.find(r=>r.name===name);
    if(!repo)return Promise.reject(Error('Unknown repository: '+name));
    if(this.inflight.has(name))return this.inflight.get(name);
    const work=()=>this.#assess(repo,force);
    const job=(this.adapter?.exclusive?this.adapter.exclusive(work):work()).finally(()=>this.inflight.delete(name));
    this.inflight.set(name,job);
    return job;
  }
  // Controle vooraf (bij start): wacht op de worker, anders ruimt ze de container van een lopende ronde op.
  startupCheck(){return this.adapter?.exclusive?this.adapter.exclusive(()=>this.gate()):this.gate();}
  // Fail-closed: zonder aangetoonde afscherming draait er niets, tenzij de eigenaar het handmatig toestaat.
  async gate(){
    if(this.adapter?.exclusive&&!this.adapter.holdsLock?.())return this.adapter.exclusive(()=>this.gate());
    if(this.adapter){
      const proof=await this.attestor(this.adapter);
      if(!proof.ok){
        this.audit.append(scrub({type:'isolation_failed',agent:'quality',failures:proof.failures}));
        throw new IsolationError('Afscherming niet aangetoond: '+proof.failures.join(', '));
      }
      return {isolated:true,profile:this.adapter.profile(),report:proof.report};
    }
    if(this.unattended)throw new IsolationError('Onbeheerd testen vereist een aantoonbaar afgeschermde testworker (isolation)');
    if(!this.hostExecution)throw new IsolationError('Geen afgeschermde testworker ingesteld. Alleen voor code die je vertrouwt: --without-isolation');
    return {isolated:false,profile:{provider:'host'}};
  }
  async #assess(repo,force){
    const isolation=await this.gate();
    const grant=Object.freeze({isolated:isolation.isolated,repository:repo.name});
    this.#grants.add(grant);
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'quality-'));
    try{
      const {work,sha}=await this.tools.invoke('git.checkout',repo,root);
      const environment={node:process.version,platform:`${os.platform()} ${os.release()} ${os.arch()}`,isolation:isolation.profile};
      const fingerprint=hash(JSON.stringify({rules:RULES_VERSION,commands:repo.commands,environment}));
      // Hergebruik alleen als de omgeving vastligt: een image op digest bepaalt Node, browser en afhankelijkheden.
      // Op de host is dat niet vast te stellen, dus daar wordt altijd opnieuw gedraaid.
      const known=this.state.runs.filter(r=>r.name===repo.name&&r.sha===sha&&r.fingerprint===fingerprint).at(-1);
      if(isolation.isolated&&known&&!force&&known.status!=='INCOMPLETE')return {...known,reused:true};
      const results=[];
      for(const command of repo.commands)results.push(await this.#command(grant,command,work,root,sha));
      const run={name:repo.name,ref:repo.ref,sha,fingerprint,at:new Date(this.clock()).toISOString(),status:overall(results),environment,results};
      this.#record(run);
      return run;
    }finally{
      this.#grants.delete(grant);
      try{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
      catch(error){this.logger.error('Quality Agent: wegwerpmap niet verwijderd:',error.message);}
    }
  }
  // Elke poging krijgt een eigen kopie van de onaangeroerde checkout; die bron wordt vooraf gecontroleerd.
  async #fresh(work,root,sha,label){
    const head=await this.#git(['rev-parse','HEAD'],work,root);
    const dirty=await this.#git(['status','--porcelain','--ignored','--untracked-files=all'],work,root);
    if(head!==sha||dirty)return null;
    const copy=path.join(root,'run-'+label,'work');
    fs.cpSync(work,copy,{recursive:true,verbatimSymlinks:true});
    return copy;
  }
  async #command(grant,command,work,root,sha){
    const base={id:command.id,argv:command.argv};
    if(command.requiresFile&&!fs.existsSync(path.resolve(work,command.requiresFile)))return {...base,verdict:'not_run',reason:'Vereist bestand ontbreekt: '+command.requiresFile,ms:0};
    const once=async attempt=>{
      const source=await this.#fresh(work,root,sha,`${command.id}-${attempt}`);
      if(!source)return {verdict:'error',reason:'Geen schone uitgangssituatie: de broncheckout is gewijzigd',ms:0,output:''};
      const home=path.join(root,`home-${command.id}-${attempt}`);
      const timeoutMs=command.timeoutSeconds*1000;
      const options=this.adapter?{source,env:command.env,timeoutMs,home}:{cwd:source,env:this.runner.cleanEnv(home,command.env),timeoutMs};
      const nonce=crypto.randomBytes(16).toString('hex'),reported=reporterArgs(command,nonce);
      const result=await this.tools.invoke('tests.run',grant,reported||command.argv,options);
      return {...commandVerdict(command,result,reported?nonce:null),ms:result.ms,output:result.output};
    };
    const first=await once(1);
    if(first.verdict!=='failed')return {...base,...first,output:first.verdict==='passed'?undefined:first.output.slice(-4000)};
    const second=await once(2);
    if(second.verdict==='error')return {...base,verdict:'error',reason:second.reason,counts:first.counts,ms:first.ms+second.ms,output:first.output.slice(-4000)};
    // Eén keer herhalen onderscheidt wisselvallig van stuk; wisselvallig is geen geslaagd.
    if(second.verdict==='passed')return {...base,verdict:'flaky',reason:`Mislukte eerst (${first.reason}), slaagde bij herhaling`,counts:first.counts,ms:first.ms+second.ms,output:first.output.slice(-4000)};
    return {...base,...first,ms:first.ms+second.ms,output:first.output.slice(-4000)};
  }
  #record(run){
    fs.mkdirSync(this.dir,{recursive:true});
    const file=path.join(this.dir,`quality-${run.name}-${run.sha.slice(0,7)}.md`);
    fs.writeFileSync(file,redact(evidence(run,this.flaky(run.name))),{mode:0o600});
    run.file=file;
    this.state.runs.push(scrub({...run,results:run.results.map(({output,...rest})=>rest)}));
    this.state.runs=this.state.runs.slice(-200);
    writeJsonAtomic(this.stateFile,this.state);
    this.audit.append(scrub({type:'assessment',agent:'quality',repository:run.name,sha:run.sha,status:run.status}));
  }
  flaky(name){
    const counts={};
    for(const run of this.state.runs.filter(r=>r.name===name))for(const r of run.results)if(r.verdict==='flaky')counts[r.id]=(counts[r.id]||0)+1;
    return counts;
  }
}
const fence=text=>String(text).replace(/```/g,"'''");
function evidence(run,flakyBefore={}){
  const rows=run.results.map(r=>`| ${r.id} | ${r.verdict} | ${r.counts?`${r.counts.pass}/${r.counts.tests} geslaagd, ${r.counts.skipped} overgeslagen`:'–'} | ${Math.round(r.ms/1000)} s | ${String(r.reason||'').replace(/\|/g,'/')} |`);
  const logs=run.results.filter(r=>r.output).map(r=>`\n### ${r.id}\n\n\`\`\`text\n${fence(r.output)}\n\`\`\``);
  const history=Object.entries(flakyBefore).map(([id,n])=>`${id} (${n}×)`).join(', ');
  return [`# Testbewijs ${run.name} — ${run.status}`,'',`- Commit: \`${run.sha}\` (ref \`${run.ref}\`)`,`- Uitgevoerd: ${run.at}`,`- Omgeving: Node ${run.environment.node}, ${run.environment.platform} (host)`,run.environment.isolation?.provider==='container'?`- Uitvoering: afgeschermde container ${run.environment.isolation.image}; proeven geslaagd`:'- Uitvoering: op de host zonder isolatie (handmatig toegestaan); geen sandbox',`- Eerder wisselvallig: ${history||'geen'}`,'','| Controle | Oordeel | Tests | Duur | Toelichting |','| --- | --- | --- | --- | --- |',...rows,...logs,''].join('\n');
}
module.exports={QualityAgent,validateConfig,evidence};
