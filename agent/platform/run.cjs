'use strict';
// Gebruik:
//   node agent/platform/run.cjs demo <map> <radar-state.json>   keten op echte bronitems, met fictief GO
//   node agent/platform/run.cjs maturity <tap-bestand>          voortgang per agent uit testuitvoer
const fs=require('node:fs');
const path=require('node:path');
const {AgentRuntime}=require('./runtime.cjs');
const {Chain}=require('./orchestrator.cjs');
const {allAgents}=require('./agents/index.cjs');
const {goFor}=require('./go.cjs');
const {loadRegistry}=require('./projects.cjs');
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
if(require.main===module){
  const [command,a,b]=process.argv.slice(2);
  if(command==='demo'&&a&&b)console.log(JSON.stringify(demo(path.resolve(a),b),null,2));
  else if(command==='maturity'&&a)console.log(JSON.stringify(measure(acceptance(),fs.readFileSync(a,'utf8')),null,2));
  else{console.error('Gebruik: demo <map> <radar-state.json> | maturity <tap-bestand>');process.exitCode=1;}
}
module.exports={demo,goFor};
