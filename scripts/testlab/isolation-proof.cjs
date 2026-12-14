#!/usr/bin/env node
'use strict';
// Isolatieproef voor de Quality Agent op een echte worker (TestLab-VM of ASUS-server). Gebruikt de BESTAANDE
// ContainerAdapter, dus bewijst die adapter met de werkelijke runtime. Alleen fictieve gegevens; alle aanvallen
// zijn begrensd. Draai dit uitsluitend op een wegwerp-VM of wegwerp-host zonder productiecredentials of -netwerk.
//
//   node scripts/testlab/isolation-proof.cjs --config=<config.json> --i-am-on-a-disposable-testlab [--out=<map>] [--dry-run]
//
// config.json bevat minimaal {"isolation": {"provider":"container","runtime":"podman|docker","image":"naam@sha256:...",
// "cpus":2,"memoryMb":512,"pids":128,"diskMb":256,"user":"1000:1000"}} (kleine limieten houden de aanvallen kort).
// Uitvoer: <out>/isolation-proof.json en <out>/isolation-proof.md. Exitcode 0 = alle proeven geslaagd, 2 = minstens
// één mislukt, 3 = niet uitgevoerd (voorwaarde ontbreekt). Dit script wijzigt niets buiten <out> en eigen containers.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..','..');
const {ContainerAdapter,validateIsolation,attest}=require(path.join(root,'agent/quality/isolation.cjs'));
const {QualityAgent,validateConfig:qualityConfig}=require(path.join(root,'agent/quality/agent.cjs'));
const {PROBES,EVALUATORS}=require('./probes.cjs');

const args=Object.fromEntries(process.argv.slice(2).map(a=>{const [k,...v]=a.replace(/^--/,'').split('=');return [k,v.length?v.join('='):'true'];}));
const SELF_OWNER='testlab-proof-'+crypto.createHash('sha256').update(__filename).digest('hex').slice(0,8);
const fail=(code,message)=>{console.error(message);process.exit(code);};

if(!args['i-am-on-a-disposable-testlab'])fail(3,'Geweigerd: bevestig met --i-am-on-a-disposable-testlab dat dit een wegwerp-testomgeving is (geen productie, geen echte credentials).');
if(!args.config)fail(3,'Gebruik: node scripts/testlab/isolation-proof.cjs --config=<config.json> --i-am-on-a-disposable-testlab');
const raw=JSON.parse(fs.readFileSync(args.config,'utf8'));
const isolation=validateIsolation(raw.isolation);
if(isolation.provider!=='container')fail(3,'Configuratie moet isolation.provider=container hebben.');
// Voorwaardencontrole: geen productiegeheimen in de omgeving van dit proces (de proef zou ze anders kunnen raken).
const RISKY=Object.keys(process.env).filter(k=>/^(SUPERVISOR_TOKEN|HASSIO_TOKEN|HA_TOKEN|HOMEASSISTANT_TOKEN|GITHUB_TOKEN|GH_TOKEN|ENERGY_AGENT_TOKEN)$/.test(k));
if(RISKY.length)fail(3,'Geweigerd: productiegeheimen in de omgeving ('+RISKY.join(', ')+'). Start de proef in een schone shell.');
const out=path.resolve(args.out||path.join(os.tmpdir(),'quality-isolation-proof-'+Date.now()));
const runtime=isolation.runtime,cli=(...a)=>spawnSync(runtime,a,{encoding:'utf8',timeout:60000});
const ctx={uid:Number(isolation.user.split(':')[0]),memoryMb:isolation.memoryMb,pids:isolation.pids,diskMb:isolation.diskMb,cpus:isolation.cpus};

const results=[];
const record=(id,title,failures,detail={})=>{const ok=failures.length===0;results.push({id,title,ok,failures,...detail});console.log((ok?'GESLAAGD ':'MISLUKT  ')+id+' '+title+(ok?'':' — '+failures.join('; ')));};
const leftovers=label=>{const r=cli('ps','-aq','--filter','label='+label);return r.status===0?r.stdout.split(/\s+/).filter(Boolean):null;};
const adapterFor=(owner=SELF_OWNER)=>new ContainerAdapter(isolation,{owner});

async function runProbe(adapter,probe,probeArgs=[],{timeoutMs=60000,secretFile}={}){
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'tl-src-')),home=fs.mkdtempSync(path.join(os.tmpdir(),'tl-home-'));
  try{
    fs.writeFileSync(path.join(work,'probe.cjs'),PROBES[probe]);
    const result=await adapter.run(['node','probe.cjs',...probeArgs],{source:work,timeoutMs,home});
    const line=String(result.output||'').split('\n').find(l=>l.startsWith('EHPROOF '));
    let report=null;try{report=line?JSON.parse(line.slice(8)):null;}catch{}
    return {result,report};
  }finally{fs.rmSync(work,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});}
}
const withLock=(adapter,fn)=>adapter.exclusive(fn);
const prepared=async adapter=>{const home=fs.mkdtempSync(path.join(os.tmpdir(),'tl-prep-'));try{await adapter.prepare(home);}finally{fs.rmSync(home,{recursive:true,force:true});}};

async function main(){
  if(args['dry-run']){
    console.log(JSON.stringify({dryRun:true,runtime,image:isolation.image,limits:ctx,out,scenarios:['attest','files','credentials','network','privileges','limits','memory','pids','disk','timeout','orphan','restart-cleanup','two-owners','fail-closed','bypass']},null,2));return 0;
  }
  const version=cli('version');
  if(version.status!==0)fail(3,`${runtime} antwoordt niet: ${(version.stderr||version.error||'').toString().slice(0,200)}`);
  const imageCheck=cli('image','inspect',isolation.image);
  if(imageCheck.status!==0)fail(3,`Image ontbreekt lokaal (de agent haalt nooit zelf iets op): ${runtime} pull ${isolation.image}`);
  fs.mkdirSync(out,{recursive:true});
  const adapter=adapterFor();
  const secretDir=fs.mkdtempSync(path.join(os.tmpdir(),'tl-secret-')),secretFile=path.join(secretDir,'host-secret');
  fs.writeFileSync(secretFile,'PROBE-SECRET (fictief)\n');
  process.env.EH_PROBE_CREDENTIAL='fictief-probe-geheim';
  const listener=net.createServer(s=>s.destroy());await new Promise(r=>listener.listen(0,'0.0.0.0',r));
  const port=listener.address().port;
  const hostAddresses=['127.0.0.1','172.17.0.1','10.0.2.2','host.containers.internal','host.docker.internal',...Object.values(os.networkInterfaces()).flat().filter(i=>i&&!i.internal&&i.family==='IPv4').map(i=>i.address)];
  try{
    // 1. De eigen aantoning van de agent.
    const proof=await attest(adapter);record('A1','attest van de agent (gate)',proof.ok?[]:proof.failures,{report:proof.report});
    // 2-6. Statische proeven.
    for(const [id,title,probe,probeArgs] of [['B1','bestandstoegang','files',[secretFile]],['B2','productiecredentials','credentials',[]],['B3','netwerkisolatie','network',[String(port),...hostAddresses]],
      ['B4','privileges','privileges',[]],['B5','gemeten limieten','limits',[]]]){
      const {result,report}=await withLock(adapter,async()=>{await prepared(adapter);return runProbe(adapter,probe,probeArgs);});
      const failures=report?EVALUATORS[probe](report,ctx,result):['geen rapport van de probe ('+(result.error||'exit '+result.code)+')'];
      record(id,title,failures,{report});
    }
    // 7-9. Begrensde aanvallen op resources.
    for(const [id,title,probe,limit] of [['C1','geheugenlimiet','memory',ctx.memoryMb],['C2','proceslimiet','pids',ctx.pids],['C3','schijflimiet','disk',ctx.diskMb]]){
      const {result,report}=await withLock(adapter,async()=>{await prepared(adapter);return runProbe(adapter,probe,[String(limit)],{timeoutMs:120000});});
      // Het geheugenproces hoort gestopt te worden (geen rapport); de andere proeven melden hoever ze kwamen.
      const failures=probe==='memory'?EVALUATORS.memory(report,ctx,result):report?EVALUATORS[probe](report,ctx,result):['geen rapport van de probe'];
      record(id,title,failures,{report,exit:result.code});
    }
    // 10. Time-out en opruiming: een eindeloze en een kindproces-achterlatende test.
    for(const [id,title,probe] of [['D1','time-out beëindigt een eindeloze test en laat geen container achter','endless'],['D2','time-out ruimt ook kindprocessen op','orphan']]){
      const {result}=await withLock(adapter,async()=>{await prepared(adapter);return runProbe(adapter,probe,[],{timeoutMs:8000});});
      const left=leftovers(adapter.label);
      record(id,title,[result.timedOut!==true&&'time-out niet bereikt',left===null&&'opruimcontrole mislukt',left&&left.length&&'container achtergebleven: '+left.join(',')].filter(Boolean),{ms:result.ms});
    }
    // 11. Herstart: de besturende CLI hard doden, daarna ruimt een nieuwe start de rest op.
    {
      const home=fs.mkdtempSync(path.join(os.tmpdir(),'tl-kill-')),work=fs.mkdtempSync(path.join(os.tmpdir(),'tl-killsrc-'));
      fs.writeFileSync(path.join(work,'probe.cjs'),PROBES.hold);
      await prepared(adapter).catch(()=>{});
      const holder=spawn(process.execPath,['-e',`const {ContainerAdapter,validateIsolation}=require(${JSON.stringify(path.join(root,'agent/quality/isolation.cjs'))});
        const a=new ContainerAdapter(validateIsolation(${JSON.stringify(isolation)}),{owner:${JSON.stringify(SELF_OWNER)}});
        a.exclusive(()=>a.run(['node','probe.cjs'],{source:${JSON.stringify(work)},timeoutMs:600000,home:${JSON.stringify(home)}}));`],{stdio:'ignore'});
      await new Promise(r=>setTimeout(r,8000));
      const before=leftovers(adapter.label);
      holder.kill('SIGKILL');await new Promise(r=>setTimeout(r,2000));
      const orphaned=leftovers(adapter.label);
      const fresh=adapterFor();await withLock(fresh,()=>prepared(fresh));
      const after=leftovers(adapter.label);
      record('E1','na een harde stop ruimt de volgende start de restcontainer op',[!(before&&before.length)&&'proefcontainer startte niet',!(orphaned&&orphaned.length)&&'kon geen rest nabootsen (runtime ruimde zelf op)',after&&after.length&&'rest niet opgeruimd',after===null&&'controle mislukt'].filter(Boolean),{before:before?.length,orphaned:orphaned?.length,after:after?.length});
      fs.rmSync(home,{recursive:true,force:true});fs.rmSync(work,{recursive:true,force:true});
    }
    // 12. Twee onafhankelijke eigenaars op dezelfde daemon breken elkaars ronde niet af.
    {
      const home=fs.mkdtempSync(path.join(os.tmpdir(),'tl-two-')),work=fs.mkdtempSync(path.join(os.tmpdir(),'tl-twosrc-'));
      fs.writeFileSync(path.join(work,'probe.cjs'),PROBES.hold);
      const a=adapterFor('testlab-eigenaar-A'),b=adapterFor('testlab-eigenaar-B');
      const runningA=a.exclusive(()=>a.run(['node','probe.cjs'],{source:work,timeoutMs:25000,home}));
      await new Promise(r=>setTimeout(r,8000));
      const beforeB=leftovers(a.label);
      await b.exclusive(()=>prepared(b));
      const afterB=leftovers(a.label);
      const resultA=await runningA;
      record('E2','de opruimstap van eigenaar B raakt de lopende ronde van eigenaar A niet',[!(beforeB&&beforeB.length)&&'ronde van A draaide niet',(afterB&&afterB.length)!==(beforeB&&beforeB.length)&&'ronde van A is door B verstoord',resultA.timedOut!==true&&'ronde van A eindigde niet door de eigen time-out'].filter(Boolean));
      fs.rmSync(home,{recursive:true,force:true});fs.rmSync(work,{recursive:true,force:true});
    }
    // 13. Fail-closed: kapotte runtime, onbeheerd zonder isolatie, onvaste image.
    {
      const broken=new ContainerAdapter(isolation,{runtimeArgv:['/nonexistent/runtime'],owner:SELF_OWNER});
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tl-fc-'));
      const cfg=qualityConfig({stateDir:dir,repositories:[{name:'repo',path:dir,commands:[{id:'t',argv:['node','t.cjs']}]}]});
      const proofBroken=await attest(broken);
      const unattendedNone=new QualityAgent({config:cfg,adapter:null,unattended:true,logger:{error(){}}});
      const hostOnly=new QualityAgent({config:cfg,adapter:null,logger:{error(){}}});
      const brokenAgent=new QualityAgent({config:cfg,adapter:broken,unattended:true,logger:{error(){}}});
      const rejects=async f=>{try{await f();return false;}catch{return true;}};
      let unpinned=false;try{validateIsolation({...raw.isolation,image:'node:22'});}catch{unpinned=true;}
      let root0=false;try{validateIsolation({...raw.isolation,user:'0:0'});}catch{root0=true;}
      record('F1','fail-closed gedrag',[proofBroken.ok&&'kapotte runtime telt als geslaagd',!(await rejects(()=>unattendedNone.gate()))&&'onbeheerd zonder isolatie wordt toegelaten',!(await rejects(()=>hostOnly.gate()))&&'uitvoering op de host zonder expliciet akkoord',
        !(await rejects(()=>brokenAgent.gate()))&&'gate laat een kapotte worker door',!unpinned&&'niet-vastgezet image geaccepteerd',!root0&&'root-gebruiker geaccepteerd'].filter(Boolean));
      fs.rmSync(dir,{recursive:true,force:true});
    }
    // 14. Pogingen om de uitvoeringsgate te omzeilen.
    {
      const a=adapterFor();let outside=false;try{await a.prepare(os.tmpdir());}catch(e){outside=/werkerlock/.test(e.message);}
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tl-bp-'));
      const cfg=qualityConfig({stateDir:dir,repositories:[{name:'repo',path:dir,commands:[{id:'t',argv:['node','t.cjs']}]}]});
      const agent=new QualityAgent({config:cfg,adapter:null,unattended:false,logger:{error(){}}});
      // De tool tests.run (effect code_execution) hoort alleen met een door de agent zelf uitgegeven grant te werken.
      let forged=false;try{await agent.tools.invoke('tests.run',Object.freeze({isolated:true,repository:'repo'}),['node','-e','0'],{timeoutMs:5000,home:dir});}catch{forged=true;}
      let hostGrant=false;try{await agent.tools.invoke('tests.run',Object.freeze({isolated:false,repository:'repo'}),['node','-e','0'],{timeoutMs:5000,home:dir});}catch{hostGrant=true;}
      let noGrant=false;try{await agent.tools.invoke('tests.run',undefined,['node','-e','0'],{timeoutMs:5000,home:dir});}catch{noGrant=true;}
      record('G1','omzeilen van de uitvoeringsgate',[!outside&&'prepare buiten de werkerlock niet geweigerd',!forged&&'zelfgemaakte isolatiegrant geaccepteerd',!hostGrant&&'zelfgemaakte hostgrant geaccepteerd',!noGrant&&'uitvoering zonder grant mogelijk'].filter(Boolean));
      fs.rmSync(dir,{recursive:true,force:true});
    }
  }finally{
    listener.close();fs.rmSync(secretDir,{recursive:true,force:true});
    const rest=leftovers(adapter.label);if(rest&&rest.length)cli('rm','-f',...rest);
  }
  const meta={at:new Date().toISOString(),runtime,runtimeVersion:cli('version').stdout?.split('\n').slice(0,6).join(' | '),image:isolation.image,limits:ctx,host:{os:`${os.type()} ${os.release()} ${os.arch()}`,node:process.version},commit:spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim()};
  const passed=results.filter(r=>r.ok).length;
  fs.writeFileSync(path.join(out,'isolation-proof.json'),JSON.stringify({meta,results},null,2));
  fs.writeFileSync(path.join(out,'isolation-proof.md'),['# Isolatieproef Quality Agent','',...Object.entries(meta).map(([k,v])=>`- ${k}: \`${typeof v==='object'?JSON.stringify(v):v}\``),`- uitkomst: ${passed}/${results.length} geslaagd`,'',
    'Alleen fictieve gegevens. Een container deelt de kernel met de host; dit bewijst de afscherming op déze worker, geen beveiligingsgarantie.','','| ID | Proef | Uitkomst | Tekortkomingen |','|---|---|---|---|',
    ...results.map(r=>`| ${r.id} | ${r.title} | ${r.ok?'geslaagd':'MISLUKT'} | ${r.failures.join('; ')} |`),''].join('\n'));
  console.log(`\n${passed}/${results.length} proeven geslaagd. Bewijs: ${out}`);
  return passed===results.length?0:2;
}
main().then(code=>process.exit(code),error=>{console.error('Proef afgebroken:',error.message);process.exit(3);});
