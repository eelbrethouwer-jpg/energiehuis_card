'use strict';
// Gebruik:
//   node agent/platform/run.cjs demo <map> <radar-state.json>   keten op echte bronitems, met fictief GO
//   node agent/platform/run.cjs cycle <map> <config.json>        verbetercyclus tot aan het GO
//   node agent/platform/run.cjs maturity <tap-bestand>          voortgang per agent uit testuitvoer
const fs=require('node:fs');
const path=require('node:path');
const {AgentRuntime}=require('./runtime.cjs');
const {Chain}=require('./orchestrator.cjs');
const {allAgents}=require('./agents/index.cjs');
const {runCycle,report}=require('./cycle.cjs');
const {loadRegistry}=require('./projects.cjs');
const {open}=require('./owner.cjs');
const {writeHandouts}=require('./handout.cjs');
const {fileFromBranch,headOf,remoteHead}=require('./sources.cjs');
const {measure}=require('./maturity.cjs');
const {snapshot}=require('./cockpit.cjs');
const acceptance=()=>JSON.parse(fs.readFileSync(path.join(__dirname,'acceptance.json'),'utf8'));
const task=(id,agent,input)=>({schema:'aio-task/1',id,agent,input,requestedBy:'demo'});
function demo(dir,radarFile){
  const now=Date.now(),clock=()=>now,registry=loadRegistry();
  const chain=new Chain({dir,clock}),runtime=new AgentRuntime({dir,clock,agents:allAgents(chain)});
  const items=Object.values(JSON.parse(fs.readFileSync(radarFile,'utf8')).items);
  const projects=registry.projects.map(p=>({id:p.id,label:p.label,onHold:p.onHold}));
  const ideas=runtime.run(task('demo-innovation','innovation',{items,projects}));
  if(ideas.status!=='done')throw Error(ideas.error);
  const backlog=runtime.run(task('demo-product','product',{proposals:ideas.output.proposals}));
  const item=backlog.output.backlog[0];
  let order=null;
  if(item){
    const id='demo-'+item.id;
    chain.handoff(id,'idee','innovation',{proposal:ideas.output.proposals.find(p=>p.key===item.key)||null});
    chain.handoff(id,'backlog','product',{item});
    // Geen GO namens de eigenaar: de demo stopt hier. Wel tonen dat Engineering zonder GO weigert.
    order=runtime.run(task('demo-engineering','engineering',{action:'werkorder',item,go:null,baseSha:'0'.repeat(40),registry}));
  }
  runtime.run(task('demo-orchestrator','orchestrator',{}));
  const view=snapshot({runtime,chain,registry,now});
  const write=(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value,null,2)+'\n');
  write('voorstellen.json',ideas.output);write('backlog.json',backlog.output);write('cockpit.json',view);
  return {considered:ideas.output.considered,proposals:ideas.output.proposals.length,backlog:backlog.output.backlog.length,
    engineeringWithoutGo:order&&{status:order.status,error:order.error},decisionsNeeded:view.decisionsNeeded.length};
}
// Alle paden staan in een eigen configuratiebestand van de eigenaar; ontbrekende invoer wordt overgeslagen.
// Relatieve paden gelden vanaf de map van dat bestand.
function cycle(dir,config,base=process.cwd(),now=Date.now()){
  const clock=()=>now;
  const text=file=>file?fs.readFileSync(path.resolve(base,file),'utf8'):undefined,read=file=>file?JSON.parse(text(file)):undefined;
  // Alleen publieke sleutels; zonder sleutels wordt geen enkel GO of besluit geaccepteerd.
  const {registry,chain}=open(dir,config,base,now);
  const runtime=new AgentRuntime({dir,clock,agents:allAgents(chain,{trust:chain.trust})});
  runtime.recover();
  const pitmaster=read(config.pitmasterState);
  const own=path.join(dir,'besluiten.json'),decisions=config.decisions?read(config.decisions):fs.existsSync(own)?JSON.parse(fs.readFileSync(own,'utf8')):undefined;
  // Een bron die niet op te halen is, houdt de rest van de cyclus niet tegen.
  let radar,radarMeta,radarError=null;
  try{
    if(config.radarRepo){radar=JSON.parse(fileFromBranch(config.radarRepo));radarMeta=JSON.parse(fileFromBranch({...config.radarRepo,file:'meta.json'}));}
    else{radar=read(config.radarState);radarMeta=read(config.radarMeta);}
  }
  catch(error){radarError=String(error.message).slice(0,200);}
  const result=runCycle({runtime,chain,registry,now,cycleId:'c'+new Date(now).toISOString().replace(/\D/g,''),
    baseShaFor:project=>config.baseShas?.[project.id]||(config.baseFromGithub===true?remoteHead(`https://github.com/${project.repo}.git`,project.base):config.repositories?.[project.id]?headOf(path.resolve(base,config.repositories[project.id]),project.base):null),inputs:{
    radar,radarMeta,energy:config.energyStatus?{status:read(config.energyStatus)}:undefined,pitmaster:pitmaster&&{state:pitmaster,dishes:read(config.pitmasterDishes)},
    quality:config.qualityRun?{run:read(config.qualityRun),expectedSha:config.expectedSha}:undefined,qualityProject:config.qualityProject,
    family:read(config.familyInput),entries:read(config.productEntries),decisions}});
  if(radarError)result.problems.push({agent:'innovation',status:'blocked',error:radarError});
  writeHandouts(dir,chain.outbox(),id=>chain.load().chains[id]?.handoffs.find(h=>h.step==='backlog')?.payload.item);
  const write=(name,value)=>fs.writeFileSync(path.join(dir,name),value,{mode:0o600});
  write('cyclus.json',JSON.stringify(result,null,2)+'\n');write('cyclus.md',report(result));
  write('cockpit.json',JSON.stringify(snapshot({runtime,chain,registry,now}),null,2)+'\n');
  return result;
}
if(require.main===module){
  const [command,a,b]=process.argv.slice(2);
  if(command==='demo'&&a&&b)console.log(JSON.stringify(demo(path.resolve(a),b),null,2));
  else if(command==='cycle'&&a&&b)console.log(report(cycle(path.resolve(a),JSON.parse(fs.readFileSync(b,'utf8')),path.dirname(path.resolve(b)))));
  else if(command==='maturity'&&a)console.log(JSON.stringify(measure(acceptance(),fs.readFileSync(a,'utf8')),null,2));
  else{console.error('Gebruik: demo <map> <radar-state.json> | cycle <map> <config.json> | maturity <tap-bestand>');process.exitCode=1;}
}
module.exports={demo,cycle};
