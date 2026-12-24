'use strict';
// Quality Agent (niveau 4): test een exacte commit in een wegwerpmap en legt het bewijs lokaal vast.
// Mergt niet, pusht niet en plaatst niets.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {writeJsonAtomic,loadState,list}=require('../core/store.cjs');
const {ToolRegistry}=require('../core/policy.cjs');
const {AuditLog}=require('../core/audit.cjs');
const processRunner=require('./process.cjs');
const {redact}=processRunner;
const {commandVerdict,overall,RULES_VERSION}=require('./verdict.cjs');
const {validateIsolation,createAdapter,attest,IsolationError}=require('./isolation.cjs');
const {weakening,TEST_FILE}=require('./candidate.cjs');

const NAME=/^[A-Za-z0-9_.-]+$/,SLUG=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,REF=/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/,ENV_KEY=/^[A-Z][A-Z0-9_]*$/;
const SECRET_KEY=/TOKEN|SECRET|PASSWORD|KEY|CREDENTIAL/;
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
      for(const [key,value] of Object.entries(env))if(!ENV_KEY.test(key)||SECRET_KEY.test(key)||typeof value!=='string')throw Error(`${r.name}/${k.id}: env may not carry secrets`);
      const timeoutSeconds=k.timeoutSeconds??600;
      if(!Number.isFinite(timeoutSeconds)||timeoutSeconds<=0||timeoutSeconds>3600)throw Error(`${r.name}/${k.id}: timeoutSeconds must be 1..3600`);
      const allowedSkips=k.allowedSkips??0,minTests=k.minTests??0;
      for(const n of [allowedSkips,minTests])if(!Number.isInteger(n)||n<0)throw Error(`${r.name}/${k.id}: allowedSkips and minTests must be 0 or higher`);
      return {id:k.id,argv:k.argv,env,timeoutSeconds,kind:k.kind||'exit',requiresFile:k.requiresFile||null,allowedSkips,minTests};
    });
    let candidates=null;
    if(r.candidates){
      const {prefixes,maxAgeDays=14,max=5}=r.candidates;
      if(!Array.isArray(prefixes)||!prefixes.length||prefixes.some(p=>typeof p!=='string'||!REF.test(p)))throw Error(`${r.name}: candidates.prefixes must be branch prefixes`);
      if(!(maxAgeDays>0)||!Number.isInteger(max)||max<1||max>20)throw Error(`${r.name}: invalid candidates.maxAgeDays or max`);
      candidates={prefixes,maxAgeDays,max};
    }
    return {...r,ref,commands,candidates};
  });
  return c;
}
class QualityAgent{
  // hostExecution komt alleen van de opdrachtregel (--without-isolation), nooit uit het configuratiebestand.
  constructor({config,clock=()=>Date.now(),logger=console,runner=processRunner,adapter=createAdapter(config.isolation,{runner}),hostExecution=false,unattended=false,attestor=attest}){
    this.adapter=adapter;this.attestor=attestor;this.hostExecution=hostExecution===true;this.unattended=unattended===true;
    this.config=config;this.clock=clock;this.logger=logger;this.runner=runner;this.inflight=new Map();
    this.dir=path.resolve(config.stateDir);this.stateFile=path.join(this.dir,'quality-state.json');
    this.state=loadState(this.stateFile,{clock,shape:{runs:list(r=>r!==null&&typeof r==='object'&&Array.isArray(r.results))}}).data;
    this.audit=new AuditLog(path.join(this.dir,'quality-audit.jsonl'),{clock});
    this.tools=new ToolRegistry({agentId:'quality',audit:this.audit});
    this.tools.register('git.checkout',{effect:'read',description:'Exacte commit in een wegwerpmap zetten',run:(repo,dir,candidate)=>this.#checkout(repo,dir,candidate)});
    this.tools.register('tests.run',{effect:'local_write',description:'Geconfigureerd testcommando in de wegwerpmap draaien',run:(argv,options)=>this.adapter?this.adapter.run(argv,options):this.runner.run(argv,options)});
  }
  async #git(args,cwd,home){
    const result=await this.runner.run(['git','-c','core.quotePath=false','-c','credential.helper=','-c','core.autocrlf=false','-c','core.hooksPath=','-c','core.symlinks=false','-c','protocol.ext.allow=never',...args],{cwd,env:this.runner.cleanEnv(home),timeoutMs:300000});
    if(result.code!==0)throw Error(`git ${args[0]} mislukt: ${result.output.trim().split('\n').at(-1)||result.error}`);
    return result.output.trim();
  }
  // Met een kandidaat wordt het samengevoegde resultaat getest: zo staat de code na een merge.
  async #checkout(repo,dir,candidate=null){
    const source=repo.github?`https://github.com/${repo.github}.git`:repo.path,work=path.join(dir,'work');
    await this.#git(['clone','-q','--no-checkout','--',source,work],dir,dir);
    const isSha=/^[0-9a-f]{40}$/.test(repo.ref);
    const sha=await this.#git(['rev-parse','--verify','--end-of-options',(isSha?repo.ref:'origin/'+repo.ref)+'^{commit}'],work,dir);
    await this.#git(['checkout','-q','--detach',sha],work,dir);
    if(candidate===null)return {work,sha};
    const head=await this.#git(['rev-parse','--verify','--end-of-options','origin/'+candidate+'^{commit}'],work,dir);
    const fork=await this.#git(['merge-base',sha,head],work,dir);
    const result={work,sha:head,candidate:{branch:candidate,head,base:sha},changes:await this.#changes(work,dir,fork,head,repo.commands)};
    const when=await this.#git(['show','-s','--format=%cI',head],work,dir);
    const merge=await this.runner.run(['git','-c','core.hooksPath=','-c','core.autocrlf=false','-c','core.symlinks=false','-c','user.name=quality','-c','user.email=quality@invalid','merge','--no-ff','--no-edit','-q',head],
      {cwd:work,env:this.runner.cleanEnv(dir,{GIT_AUTHOR_DATE:when,GIT_COMMITTER_DATE:when}),timeoutMs:300000});
    if(merge.code!==0){
      const files=await this.#git(['diff','--name-only','--diff-filter=U'],work,dir);
      if(!files)throw Error('git merge mislukt: '+merge.output.trim().split('\n').at(-1));
      return {...result,conflicts:files.split('\n')};
    }
    return {...result,tested:await this.#git(['rev-parse','HEAD'],work,dir)};
  }
  async #changes(work,dir,fork,head,commands){
    const listing=await this.#git(['diff','--name-status','-M',fork,head],work,dir);
    const show=(rev,file)=>this.#git(['show',`${rev}:${file}`],work,dir);
    const files=[];
    for(const line of listing.split('\n').filter(Boolean)){
      const [code,first,second]=line.split('\t'),status=code[0],file=second||first;
      const entry={status,path:file,from:second?first:null,before:'',after:''};
      if(TEST_FILE.test(file)||TEST_FILE.test(first)){
        if(status!=='A')entry.before=await show(fork,first);
        if(status!=='D')entry.after=await show(head,file);
      }
      files.push(entry);
    }
    return weakening(files,commands.flatMap(c=>c.argv));
  }
  assess(name,{force=false,candidate=null}={}){
    const repo=this.config.repositories.find(r=>r.name===name);
    if(!repo)return Promise.reject(Error('Unknown repository: '+name));
    if(candidate!==null&&(!REF.test(candidate)||candidate.includes('..')))return Promise.reject(Error('Invalid candidate branch'));
    const key=candidate===null?name:`${name}@${candidate}`;
    if(this.inflight.has(key))return this.inflight.get(key);
    // Rondes delen één status- en bewijsbestand en lopen daarom na elkaar.
    const job=(this.queue=(this.queue||Promise.resolve()).catch(()=>{}).then(()=>this.#assess(repo,force,candidate))).finally(()=>this.inflight.delete(key));
    this.inflight.set(key,job);
    return job;
  }
  // Fail-closed: zonder aangetoonde afscherming draait er niets, tenzij de eigenaar het handmatig toestaat.
  async gate(){
    if(this.adapter){
      const proof=await this.attestor(this.adapter);
      if(!proof.ok){
        this.audit.append({type:'isolation_failed',agent:'quality',failures:proof.failures});
        throw new IsolationError('Afscherming niet aangetoond: '+proof.failures.join(', '));
      }
      return {isolated:true,profile:this.adapter.profile(),report:proof.report};
    }
    if(this.unattended)throw new IsolationError('Onbeheerd testen vereist een aantoonbaar afgeschermde testworker (isolation)');
    if(!this.hostExecution)throw new IsolationError('Geen afgeschermde testworker ingesteld. Alleen voor code die je vertrouwt: --without-isolation');
    return {isolated:false,profile:{provider:'host'}};
  }
  async #assess(repo,force,candidate){
    const isolation=await this.gate();
    // Kandidaatcode is nog door niemand beoordeeld: nooit op de host.
    if(candidate!==null&&!isolation.isolated)throw new IsolationError('Kandidaten worden alleen in de afgeschermde worker getest');
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'quality-'));
    try{
      const checkout=await this.tools.invoke('git.checkout',repo,root,candidate);
      const {work,sha}=checkout,tested=checkout.tested||sha;
      // In de container telt de Node-versie van het image, niet die van de agent zelf.
      const environment={node:isolation.report?.node||process.version,platform:`${os.platform()} ${os.release()} ${os.arch()}`,isolation:isolation.profile};
      const fingerprint=JSON.stringify({rules:RULES_VERSION,commands:repo.commands,environment,candidate:checkout.candidate||null});
      // Hergebruik alleen als de omgeving vastligt: een image op digest bepaalt Node, browser en afhankelijkheden.
      // Op de host is dat niet vast te stellen, dus daar wordt altijd opnieuw gedraaid.
      const known=this.state.runs.filter(r=>r.name===repo.name&&r.sha===sha&&r.fingerprint===fingerprint).at(-1);
      if(isolation.isolated&&known&&!force&&known.status!=='INCOMPLETE')return {...known,reused:true};
      const results=[];
      if(checkout.conflicts)results.push({id:'samenvoegen',verdict:'failed',reason:'Conflicten met '+repo.ref+': '+checkout.conflicts.slice(0,10).join(', '),ms:0});
      else for(const command of repo.commands)results.push(await this.#command(command,work,root,tested));
      // Faalt iets na het samenvoegen, dan laat dezelfde controle op de basis zien of de kandidaat dat veroorzaakt.
      if(checkout.candidate&&!checkout.conflicts&&results.some(r=>r.verdict==='failed'||r.verdict==='timeout')){
        const clean=await this.tools.invoke('git.checkout',{...repo,ref:checkout.candidate.base},fs.mkdtempSync(path.join(root,'base-')));
        for(const [i,command] of repo.commands.entries())if(results[i].verdict==='failed'||results[i].verdict==='timeout'){
          const before=await this.#command(command,clean.work,path.join(root,'base-run-'+i),checkout.candidate.base);
          results[i].alsoOnBase=before.verdict==='failed'||before.verdict==='timeout';
          results[i].reason+=results[i].alsoOnBase?` (faalt ook zonder deze kandidaat)`:` (nieuw door deze kandidaat)`;
        }
      }
      let status=overall(results);
      const warnings=checkout.changes?.warnings||[];
      // Verzwakte tests maken een geslaagde ronde niet vertrouwenwaardig; de eigenaar beoordeelt dat.
      if(status==='GO'&&warnings.length)status='INCOMPLETE';
      const run={name:repo.name,ref:repo.ref,sha,fingerprint,at:new Date(this.clock()).toISOString(),status,environment,results,
        ...(checkout.candidate?{candidate:checkout.candidate,warnings,notes:checkout.changes.notes}:{})};
      this.#record(run);
      return run;
    }finally{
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
  async #command(command,work,root,sha){
    const base={id:command.id,argv:command.argv};
    if(command.requiresFile&&!fs.existsSync(path.resolve(work,command.requiresFile)))return {...base,verdict:'not_run',reason:'Vereist bestand ontbreekt: '+command.requiresFile,ms:0};
    const once=async attempt=>{
      const source=await this.#fresh(work,root,sha,`${command.id}-${attempt}`);
      if(!source)return {verdict:'error',reason:'Geen schone uitgangssituatie: de broncheckout is gewijzigd',ms:0,output:''};
      const home=path.join(root,`home-${command.id}-${attempt}`);
      const timeoutMs=command.timeoutSeconds*1000;
      const options=this.adapter?{source,env:command.env,timeoutMs,home}:{cwd:source,env:this.runner.cleanEnv(home,command.env),timeoutMs};
      const result=await this.tools.invoke('tests.run',command.argv,options);
      return {...commandVerdict(command,result),ms:result.ms,output:result.output};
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
    const file=path.join(this.dir,`quality-${run.name}-${run.candidate?'kandidaat-':''}${run.sha.slice(0,7)}.md`);
    fs.writeFileSync(file,redact(evidence(run,this.flaky(run.name))),{mode:0o600});
    run.file=file;
    this.state.runs.push({...run,results:run.results.map(({output,...rest})=>rest)});
    this.state.runs=this.state.runs.slice(-200);
    writeJsonAtomic(this.stateFile,this.state);
    this.audit.append({type:'assessment',agent:'quality',repository:run.name,sha:run.sha,status:run.status});
  }
  // Niet-samengevoegde branches die aan de patronen van de eigenaar voldoen, nieuwste eerst.
  async candidates(name){
    const repo=this.config.repositories.find(r=>r.name===name);
    if(!repo)throw Error('Unknown repository: '+name);
    const wanted=repo.candidates;
    if(!wanted)return [];
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'quality-'));
    try{
      const {work,sha}=await this.#checkout(repo,root);
      const since=this.clock()-wanted.maxAgeDays*86400000;
      const rows=await this.#git(['for-each-ref','--sort=-committerdate','--no-merged',sha,'--format=%(refname:lstrip=3)%09%(committerdate:unix)','refs/remotes/origin'],work,root);
      return rows.split('\n').filter(Boolean).map(r=>r.split('\t'))
        .filter(([branch,at])=>at*1000>=since&&REF.test(branch)&&wanted.prefixes.some(p=>branch.startsWith(p))).slice(0,wanted.max).map(([branch])=>branch);
    }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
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
  const candidate=run.candidate?[`- Kandidaat: \`${run.candidate.branch}\`, getest na samenvoegen met \`${run.ref}\` op \`${run.candidate.base.slice(0,7)}\``,
    ...(run.warnings||[]).map(w=>`- ⚠ ${fence(w)}`),...(run.notes||[]).map(n=>`- ${fence(n)}`)]:[];
  return [`# Testbewijs ${run.name} — ${run.status}`,'',`- Commit: \`${run.sha}\` (ref \`${run.candidate?.branch||run.ref}\`)`,...candidate,`- Uitgevoerd: ${run.at}`,`- Omgeving: Node ${run.environment.node}, ${run.environment.platform} (host van de agent)`,run.environment.isolation?.provider==='container'?`- Uitvoering: afgeschermde container ${run.environment.isolation.image}; proeven geslaagd`:'- Uitvoering: op de host zonder isolatie (handmatig toegestaan); geen sandbox',`- Eerder wisselvallig: ${history||'geen'}`,'','| Controle | Oordeel | Tests | Duur | Toelichting |','| --- | --- | --- | --- | --- |',...rows,...logs,''].join('\n');
}
module.exports={QualityAgent,validateConfig,evidence};
