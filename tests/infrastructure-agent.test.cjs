'use strict';
// Infrastructure Agent. De fixture is opgehaald uit een echte Home Assistant 2026.12.3 met de integratie proxmoxve_custom tegen een nagebootste Proxmox; de meetwaarden zijn verzonnen.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),A=path.join(root,'agent','infrastructure');
const {readInventory,fresh}=require(A+'/inventory.cjs'),{trend,evening,anomaly}=require(A+'/trends.cjs'),{observe,recurring}=require(A+'/events.cjs'),{analyse}=require(A+'/analysis.cjs'),{energyReport}=require(A+'/energy.cjs');
const {toStatus,validateStatus}=require(A+'/contract.cjs'),{InfrastructureAgent,validateConfig}=require(A+'/agent.cjs'),{createServer,createHandler}=require(A+'/server.cjs'),{observeMeters,provenRows}=require(A+'/meters.cjs');
const {HomeAssistantReader}=require('../agent/lib.cjs'),{HaReader}=require(A+'/ha-reader.cjs');
const FIX=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures-agent','infrastructure-states.json'),'utf8')),NOW=Date.parse(FIX.now),H=3600000,D=24*H;
const states=()=>Object.fromEntries(structuredClone(FIX.states).map(s=>[s.entity_id,s]));
const set=(s,part,state,attributes={})=>{const id=Object.keys(s).find(k=>k===part||k.endsWith(part));assert.ok(id,part);s[id].state=String(state);Object.assign(s[id].attributes,attributes);return s;};
const cfg=(x={})=>validateConfig(x),mem=()=>({events:[],vms:{},backups:{},advice:{}});
function run(s=states(),{series={},memory=mem(),config={},now=NOW}={}){const c=cfg(config),inventory=readInventory(s,{vms:c.vms,now});observe(memory,inventory,now);return {inventory,memory,...analyse({inventory,series,memory,config:{...c,evening:{start:'23:40',startMs:Date.parse('2026-12-27T22:40:00Z'),hours:3}},now})};}
const ids=r=>r.advice.map(a=>a.id),hours=(days,f,end=NOW)=>{const e=Math.floor(end/H)*H;return Array.from({length:days*24},(_,i)=>{const t=e-(days*24-i)*H,v=f(t,i);return {t,mean:v,max:v};});};
const MEM='sensor.pve_node_pve_memory_used_perc',LVM='sensor.pve_storage_pve_local_lvm_disk_used_perc',V101='sensor.pve_qemu_101_ai_development_memory_used_perc';

test('leest server, zes VM’s, opslag en schijf uit de echte sensoren van de integratie',()=>{
  const {inventory:i,verdict}=run();
  assert.deepEqual(i.guests.map(g=>[g.id,g.running]),[[100,true],[101,true],[102,true],[103,true],[104,false],[105,true]]);
  assert.ok(Math.abs(i.host.memoryTotalMib-11391)<25,'servergeheugen '+i.host.memoryTotalMib);assert.ok(Math.abs(i.guests[1].memoryTotalMib-4096)<10);
  assert.deepEqual(i.storages.map(s=>s.name).sort(),['local','local-lvm']);assert.equal(i.disks.length,1);assert.equal(fresh(i.disks[0].temperature),34);assert.deepEqual(i.host.backup.guests,[100,101]);assert.equal(verdict,'ok');
});
test('weggevallen, verouderde en lege waarden worden onbekend, nooit nul',()=>{
  const gone=states();for(const s of Object.values(gone))s.state='unavailable';
  const r=run(gone,{series:{[LVM]:hours(30,t=>75-.4*(NOW-t)/D)}});assert.equal(r.capacity.evening.note,'Geen verse meting van de server.');assert.equal(r.verdict,'unknown');assert.deepEqual(ids(r),['source']);assert.ok(r.facts.every(f=>f.value===null&&f.level==='unknown'));assert.equal(r.capacity.now.review.verdict,'unknown');assert.equal(r.capacity.now.cloudBuild.verdict,'unknown');
  const old=run(states(),{now:NOW+3*H});assert.equal(old.verdict,'unknown');assert.ok(old.facts.some(f=>f.quality==='stale'));assert.ok(!ids(old).some(i=>i.includes('down')));
  assert.equal(run({}).verdict,'unknown');assert.equal(readInventory(set(states(),MEM,''),{now:NOW}).host.memory.value,null);
});
test('alleen een VM die aan hoort te staan geeft bij uitval een dringend advies',()=>{
  const r=run(set(states(),'101_ai_development_status_raw','stopped'));assert.equal(r.verdict,'action');assert.ok(ids(r).includes('vm-101.down'));assert.ok(!ids(r).includes('vm-104.down'));
  assert.equal(r.capacity.now.review.verdict,'no');assert.equal(r.capacity.now.cloudBuild.verdict,'yes');
  assert.ok(!ids(run(set(states(),'105_ai_acceptance_status_raw','stopped'))).some(i=>i.endsWith('.down')));
  assert.equal(run(set(states(),'103_app_hosting_status_raw','stopped')).capacity.now.cloudBuild.verdict,'no');
});
test('te veel uitgedeeld geheugen: noemt de testmachine, met effect en terugweg',()=>{
  const a=run().advice.find(a=>a.id==='memory.overcommit');assert.match(a.title,/108 %/);assert.match(a.proposal.steps[0],/qm shutdown 105/);assert.match(a.proposal.undo,/qm start 105/);assert.match(a.proposal.approval,/akkoord van de eigenaar/);
  assert.ok(!ids(run(set(states(),'105_ai_acceptance_status_raw','stopped'))).includes('memory.overcommit'));
});
const roomy=(s=states())=>set(set(s,'node_pve_memory_used',6),MEM,50.2),alone=()=>set(roomy(),'105_ai_acceptance_status_raw','stopped');
test('capaciteit: "ja" alleen als ook alle draaiende VM’s tegelijk mogen groeien',()=>{
  const now=run().capacity.now;assert.equal(now.review.verdict,'tight');assert.match(now.review.reason,/108 % uitgedeeld/);
  assert.equal(run(roomy()).capacity.now.review.verdict,'tight','genoeg vrij, maar VM 105 kan nog groeien');
  assert.equal(run(alone()).capacity.now.review.verdict,'yes');assert.equal(run(alone()).capacity.now.extraVm.verdict,'yes');assert.equal(run(alone(),{config:{extraVmMib:4096}}).capacity.now.extraVm.verdict,'tight','extra VM telt mee in de uitgifte');
  const inside=set(set(alone(),'101_ai_development_memory_used',3.4),V101,79.2);assert.equal(run(inside).capacity.now.review.verdict,'tight');assert.match(run(inside).capacity.now.review.reason,/binnen VM 101/);
  const blind=alone();set(blind,'102_agent_runtime_status_raw','unavailable');assert.equal(run(blind).capacity.now.review.verdict,'tight','onbekende VM geeft nooit "ja"');assert.equal(run(blind).capacity.allocatedPercent,null);
  const full=set(set(states(),'node_pve_memory_used',11.6),MEM,97.1),r=run(full);assert.equal(r.capacity.now.review.verdict,'no');assert.ok(ids(r).includes('memory.high'));assert.equal(r.verdict,'action');
});
test('avondreview: telt de review altijd bij een drukke avond op (bevinding Codex)',()=>{
  const at=(v,s,inside=45)=>run(s,{series:{[MEM]:hours(20,()=>v),[V101]:hours(20,()=>inside)}}).capacity.evening;
  // Reproductie: 84 % historisch gebruik met 108 % uitgedeeld geheugen gaf "yes".
  assert.equal(at(84,states()).review.verdict,'no');assert.equal(at(84,alone()).review.verdict,'no');assert.equal(at(60,roomy()).review.verdict,'tight');assert.equal(at(75,alone()).review.verdict,'tight');assert.equal(at(60,alone()).review.verdict,'yes');assert.equal(at(60,alone()).basis,'predicted');
  assert.equal(at(60,alone(),75).review.verdict,'tight','VM 101 zelf is op drukke avonden vol');
  assert.equal(at(20,states()).basis,'measured','nu drukker: de stand van nu telt');assert.equal(at(20,states()).review.verdict,'tight');assert.match(at(60,alone()).note,/VM 105 AI Acceptance uit blijft/);
  const few=run(alone(),{series:{[MEM]:hours(3,()=>50)}}).capacity.evening;assert.equal(few.review.verdict,'tight','zonder historie nooit "ja"');assert.match(few.note,/te weinig avonden/);
  // Over het hele bereik: nooit gunstiger bij meer gebruik.
  const rank={no:0,tight:1,yes:2};let last=2;for(let v=40;v<=100;v+=2){const x=rank[at(v,alone()).review.verdict];assert.ok(x<=last,`bij ${v} %`);last=x;}
});
test('avondvenster klopt ook rond de wintertijdwissel',()=>{
  const start=Date.parse('2026-10-27T22:40:00Z'),rows=hours(20,t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',hour:'2-digit',hourCycle:'h23'}).format(t)==='23'?90:10,start);
  const e=evening(rows,start,1);assert.equal(e.available,true);assert.equal(e.typical,90);assert.equal(e.evenings,14);assert.equal(evening(rows.filter(r=>r.t>start-7*D-H),start,1).evenings,7,'gisteren telt mee');
});
test('trend: datum bij aanhoudende groei, geen datum bij ruis, uitschieter of te weinig dagen',()=>{
  const grow=t=>75-.4*(NOW-t)/D,t=trend(hours(30,grow),90);assert.ok(t.daysToLimit>=36&&t.daysToLimit<=40,String(t.daysToLimit));
  assert.ok(Math.abs(trend(hours(30,(x,i)=>i>300&&i<340?99:grow(x)),90).daysToLimit-t.daysToLimit)<=2,'uitschieter verandert de datum niet');
  assert.equal(trend(hours(30,(x,i)=>70+(i%7)),90).daysToLimit,null);assert.equal(trend(hours(10,grow),90).available,false);assert.equal(trend(hours(30,t=>90-grow(t)),90).daysToLimit,null);
  const saw=t=>{const d=Math.floor((NOW-t)/D);return 78-d*.1+(d*7%11-5);};assert.equal(trend(hours(30,saw),90).daysToLimit,null,'wisselend is geen groei');
  const r=run(states(),{series:{[LVM]:hours(30,grow)}});assert.ok(ids(r).includes('storage.local-lvm.growth'));assert.ok(!ids(r).includes('storage.local-lvm.high'),'één tip per opslag');assert.ok(r.predictions.find(p=>p.id==='forecast.storage.local-lvm').available);
});
test('ongewoon druk wordt vergeleken met hetzelfde uur',()=>{
  assert.equal(anomaly(hours(20,()=>10),80,NOW).usual,10);assert.equal(anomaly(hours(20,()=>10),25,NOW),null);assert.equal(anomaly(hours(3,()=>10),80,NOW),null);
});
test('verdeling: alleen na twee weken meten, met eerst controleren in de VM',()=>{
  const V105='sensor.pve_qemu_105_ai_acceptance_memory_used_perc',low=run(states(),{series:{[V105]:hours(20,()=>40)}}).advice.find(a=>a.id==='share.vm-105');assert.match(low.proposal.steps[0],/free -m/);assert.match(low.proposal.steps[1],/2\.560 MiB/);
  assert.ok(!ids(run(states(),{series:{[V101]:hours(20,()=>40)}})).includes('share.vm-101'),'review-VM houdt ruimte voor een volledige review');
  assert.ok(!ids(run(states(),{series:{[V105]:hours(5,()=>40)}})).includes('share.vm-105'));
});
test('herstarts: kleine tijdverschillen tellen niet, serverherstart is geen VM-storing, driemaal is terugkerend',()=>{
  const m=mem(),boot=(s,id,t)=>set(s,id,new Date(t).toISOString()),host=NOW-30*D,go=(t,b,h=host)=>{const s=states();for(const x of Object.values(s))x.last_reported=new Date(t).toISOString();boot(s,'node_pve_uptime',h);boot(s,'102_agent_runtime_uptime',b);observe(m,readInventory(s,{vms:cfg().vms,now:t}),t);};
  const mine=()=>m.events.filter(e=>e.subject==='vm-102');
  go(NOW,NOW-10*D);go(NOW+H,NOW-10*D+40000);assert.equal(mine().length,0);
  for(const k of [1,2,3])go(NOW+k*D+H,NOW+k*D);assert.equal(mine().length,3);
  const r=recurring(m.events,NOW+4*D).find(x=>x.subject==='vm-102');assert.equal(r.count,3);assert.notEqual(r.sameHour,null);
  go(NOW+5*D,NOW+5*D-H,NOW+5*D-H-60000);assert.equal(mine().at(-1).withHost,true);assert.equal(recurring(m.events,NOW+5*D).find(x=>x.subject==='vm-102').count,3);
  assert.equal(recurring(m.events,NOW+30*D).length,0);
});
test('mislukte taken worden één keer geteld en onthouden',()=>{
  const m=mem(),r=run(states(),{memory:m});run(states(),{memory:m});assert.equal(m.events.filter(e=>e.kind==='task').length,1);assert.equal(r.facts.find(f=>f.id==='host.tasks').value,1);
  for(const d of [21,23])m.events.push({key:'x'+d,kind:'task',subject:'vzdump',label:'Taak vzdump',at:Date.parse(`2026-12-${d}T20:00:00Z`)});assert.ok(ids(run(states(),{memory:m})).includes('repeat.task.vzdump'));
});
test('back-up: mislukt, te oud, onbekend en een VM die wegvalt uit de back-up',()=>{
  const id='node_pve_backup_last',at=t=>new Date(t).toISOString();
  assert.ok(ids(run(set(states(),'backup_status','on',{status:'job errors'}))).includes('backup.failed'));
  assert.ok(ids(run(set(states(),id,at(NOW-4*D)))).includes('backup.old'));assert.ok(ids(run(set(states(),id,'unknown'))).includes('backup.none'));
  const m=mem();run(set(states(),id,at(NOW-5*D),{guests:'100,105'}),{memory:m});const r=run(set(states(),id,at(NOW-H),{guests:'100'}),{memory:m});assert.ok(ids(r).includes('backup.vm-105'));assert.ok(!ids(r).includes('backup.vm-100'));
});
test('stroom: gemeten en geschat blijven gescheiden; zonder meter geen gemeten waarde',()=>{
  const cpu=hours(10,(t,i)=>10+i%30),price=hours(10,()=>.25),watts=cpu.map(r=>({t:r.t,mean:20+.5*r.mean})),base={now:NOW,hostCpuNow:20,priceNow:.25,hostMemoryMib:11391};
  const no=energyReport({...base,rows:{cpu,price},model:{}});assert.equal(no.measured.available,false);assert.equal(no.estimated.available,false);assert.equal(no.orders.reviewHourMaxEur,null);
  const est=energyReport({...base,rows:{cpu,price},model:{idleW:20,maxW:70}});assert.equal(est.measured.available,false);assert.equal(est.estimated.nowW,30);assert.ok(est.estimated.today.kwh>0);
  const all=energyReport({...base,power:30,rows:{cpu,price,power:watts},model:{idleW:1,maxW:2,reviewCpuPercent:50}});assert.equal(all.relation.idleW,20);assert.equal(all.relation.wattPerPercent,.5);assert.ok(all.measured.today.kwh>0);assert.notEqual(all.measured.today.kwh,all.estimated.today.kwh);assert.equal(all.orders.reviewHourMaxEur,.006);assert.ok(all.measured.month.coverage<.5,'halve maand wordt gemeld');
  const meter=energyReport({...base,power:30,rows:{cpu,price,power:watts,energy:cpu.map(r=>({t:r.t,change:1}))}}).measured;assert.equal(meter.source,'kWh-teller');assert.equal(meter.today.kwh,meter.today.hours);
  assert.equal(energyReport({...base,power:30,rows:{cpu,power:watts,price:price.slice(0,5)}}).measured.month.eur,null,'zonder prijs geen bedrag');
  assert.equal(energyReport({...base,power:30,rows:{cpu,power:cpu.map((r,i)=>({t:r.t,mean:30+(i*7919%13)}))}}).relation.available,false);
});

// Een nagebootste Home Assistant die elk verzoek bijhoudt.
function fakeHa(rows=[]){const seen=[],s=states(),reader=new HaReader('http://ha.test','geheim-token',async(url,o)=>{seen.push(['http',o.method,new URL(url).pathname]);return {ok:true,status:200,json:async()=>Object.values(s)};});
  return {seen,s,reader,openStats:async()=>({request:async(type,p)=>{seen.push(['ws',type]);return Object.fromEntries(p.statistic_ids.map(id=>[id,rows]));},close(){}})};}
// Sommige testomgevingen staan geen netwerkpoort toe; die twee tests worden dan zichtbaar overgeslagen, niet goedgekeurd.
const noPort=()=>new Promise(r=>{const x=http.createServer().once('error',e=>r(e.code==='EPERM'||e.code==='EACCES'?'netwerkpoort niet toegestaan in deze omgeving ('+e.code+')':false));x.listen(0,'127.0.0.1',()=>x.close(()=>r(false)));});
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'infra-'));
test('agent: leest alleen, publiceert een geldig en klein document en onthoudt adviezen',async()=>{
  const dir=tmp(),ha=fakeHa(),config=cfg({stateFile:path.join(dir,'s.json'),statusFile:path.join(dir,'uit','status.json')});let now=NOW;
  const agent=new InfrastructureAgent({config,...ha,clock:()=>now});const first=await agent.refresh();now+=5*60000;for(const x of Object.values(ha.s))x.last_reported=new Date(now).toISOString();const second=await agent.refresh();
  assert.deepEqual([...new Set(ha.seen.map(String))].sort(),['http,GET,/api/states','ws,recorder/statistics_during_period']);assert.equal(ha.seen.filter(x=>x[0]==='ws').length,1,'historie hooguit eens per uur');
  assert.equal(second.advice[0].since,first.advice[0].since);
  const text=fs.readFileSync(config.statusFile,'utf8'),doc=JSON.parse(text);assert.deepEqual(validateStatus(doc),[]);assert.ok(text.length<16000);
  assert.doesNotMatch(text,/geheim-token|sensor\.|qm |192\.|https?:/);assert.equal(doc.energy.measured.available,false);
  const again=new InfrastructureAgent({config,...ha,clock:()=>now});assert.equal((await again.refresh()).advice[0].since,first.advice[0].since,'geheugen overleeft een herstart');
});
test('agent: fout in de historie of in Home Assistant stopt niets en verzint niets',async()=>{
  const dir=tmp(),ha=fakeHa(),quiet={error(){}},config=cfg({stateFile:path.join(dir,'s.json')});
  const a=new InfrastructureAgent({config,reader:ha.reader,openStats:async()=>{throw Error('kapot');},clock:()=>NOW,logger:quiet}),r=await a.refresh();assert.equal(r.history.error,'kapot');assert.equal(r.capacity.evening.basis,'measured');
  const b=new InfrastructureAgent({config,reader:{states:async()=>{throw Error('weg');}},openStats:ha.openStats,clock:()=>NOW,logger:quiet});await assert.rejects(b.refresh(),/weg/);assert.equal(b.view().latest,null);assert.equal(b.view().error.message,'weg');
  fs.writeFileSync(config.stateFile,'{kapot');const c=new InfrastructureAgent({config,...ha,clock:()=>NOW,logger:quiet});await c.refresh();assert.ok(fs.readdirSync(dir).some(f=>f.includes('.corrupt-')),'beschadigd geheugen blijft bewaard');
});
test('verouderde meter of prijs is nooit "nu", en doorgetrokken uren tellen niet mee (bevinding Codex)',async()=>{
  const P='sensor.stekker_w',T='sensor.tarief',one=(age,price,state='30')=>{const ha=fakeHa(hours(10,()=>30).map(r=>({start:r.t,mean:r.mean,max:r.max,change:.03})));const at=m=>new Date(NOW-m*60000).toISOString();ha.s[P]={entity_id:P,state,attributes:{unit_of_measurement:'W'},last_reported:at(age)};ha.s[T]={entity_id:T,state:'0.25',attributes:{},last_reported:at(price)};
    return new InfrastructureAgent({config:cfg({stateFile:path.join(tmp(),'s.json'),entities:{power:P,price:T}}),...ha,clock:()=>NOW});};
  const go=async(...a)=>{const g=one(...a),r=await g.refresh();assert.deepEqual(validateStatus(g.status()),[]);return {e:r.energy,doc:g.status().energy.measured};};
  const ok=await go(1,30);assert.equal(ok.doc.now_w,30);assert.ok(ok.doc.today_kwh>0);
  const old=await go(11,30);assert.equal(old.doc.now_w,null);assert.equal(old.e.measured.meter.quality,'stale');
  const long=await go(300,30);assert.ok(long.doc.today_kwh<ok.doc.today_kwh,'uren na de laatste melding tellen niet');assert.ok(long.e.measured.today.coverage<1);
  assert.equal((await go(1,300)).e.measured.today.priceCoverage<1,true);assert.equal((await go(1,30,'unavailable')).doc.now_w,null);
});
// Eén vermogensmeter door de tijd: de historie bevat elk uur een (mogelijk doorgetrokken) waarde.
function meterRun(kind='power'){
  const P='sensor.stekker',s=states();let now=NOW;const file=path.join(tmp(),'s.json'),from=Math.floor(NOW/H)*H-24*H;
  const openStats=async()=>({request:async(t,p)=>{const rows=[];for(let h=from;h+H<=now;h+=H)rows.push({start:h,mean:30,max:30,change:.03});return Object.fromEntries(p.statistic_ids.map(id=>[id,rows]));},close(){}});
  const reader={states:async()=>s},make=()=>new InfrastructureAgent({config:cfg({stateFile:file,entities:{[kind]:P}}),reader,openStats,clock:()=>now});let agent=make();
  return {file,restart(){agent=make();},async at(minutes,state,silent=0){now=NOW+minutes*60000;agent.statsAt=0;if(state===null)delete s[P];else s[P]={entity_id:P,state,attributes:{unit_of_measurement:'W'},last_reported:new Date(now-silent*60000).toISOString()};
    const r=await agent.refresh(),doc=agent.status();assert.deepEqual(validateStatus(doc),[]);return {m:r.energy.measured,doc:doc.energy.measured,relation:r.energy.relation};}};
}
test('onbereikbare meter zonder eerdere melding: geen enkel verbruik als gemeten (bevinding Codex, kandidaat 2)',async()=>{
  for(const kind of ['power','energy'])for(const state of ['unavailable','unknown','',null]){
    const r=await meterRun(kind).at(0,state);assert.deepEqual(r.doc,{available:false,now_w:null,today_kwh:null,month_kwh:null,month_eur:null,month_hours_percent:null},`${kind} ${state}`);
    assert.match(r.m.reason,/meldt niet/);assert.equal(r.relation.available,false);
  }
});
test('uitval van de meter: alleen aantoonbaar gemeten uren tellen, ook na herstel en na een herstart van de agent',async()=>{
  for(const kind of ['power','energy']){
    const x=meterRun(kind),kwh=async(...a)=>(await x.at(...a)).doc.month_kwh,start=await kwh(0,'30');assert.ok(start>0);
    // Uit om +5 min; vijf uur later zijn er doorgetrokken uren bij gekomen, maar het verbruik blijft staan.
    const cut=await kwh(5,'unavailable');assert.ok(cut<=start);assert.equal(await kwh(300,'unavailable'),cut);x.restart();assert.equal(await kwh(360,'unavailable'),cut);
    const back=await x.at(365,'30');assert.equal(back.doc.month_kwh,cut,'na herstel tellen de uren van de uitval niet alsnog mee');assert.ok(back.m.month.coverage<1);
    assert.equal(back.doc.now_w,kind==='power'?30:null);
    const later=await kwh(365+180,'30');assert.ok(later>cut&&later<=cut+.03*3+1e-9,'daarna telt hij weer gewoon mee');
  }
});
test('stille meter: korte stilte telt na herstel weer mee, lange stilte niet',async()=>{
  const short=meterRun(),a=(await short.at(0,'30')).doc.month_kwh;await short.at(60,'30',55);assert.ok((await short.at(125,'30')).doc.month_kwh>=a+.03*2-1e-9);
  const long=meterRun(),b=(await long.at(0,'30')).doc.month_kwh;await long.at(240,'30',240);assert.ok((await long.at(245,'30')).doc.month_kwh<=b);
});
test('uitvallen worden samengevoegd, begrensd bewaard en per uur streng toegepast',()=>{
  const m=(quality,at)=>({p:{quality,at:new Date(at).toISOString()}}),t0=Math.floor(NOW/H)*H;let mem={};
  for(let i=0;i<4000;i++){const t=t0+i*15*60000;mem=observeMeters(mem,m(i%2?'unknown':'measured',t),t);}
  assert.ok(mem.p.gaps.length<=2);const t=t0+4000*15*60000;assert.deepEqual(provenRows([{t:t-6*H},{t:t-2*H}],mem.p,{quality:'measured'}),[]);
  let one=observeMeters({},m('measured',t0+30*60000),t0+30*60000);one=observeMeters(one,m('unknown',t0+40*60000),t0+40*60000);one=observeMeters(one,m('measured',t0+90*60000),t0+90*60000);
  assert.deepEqual(provenRows([-1,0,1,2].map(i=>({t:t0+i*H})),one.p,{quality:'measured'}).map(r=>(r.t-t0)/H),[-1,2]);
  assert.deepEqual(observeMeters(one,m('measured',t0+42*D),t0+42*D).p.gaps,[]);assert.deepEqual(observeMeters(one,{},t0),{},'meter uit de instellingen: geheugen weg');
});
test('pagina zonder netwerkpoort: alleen GET, alleen via Ingress, geen onbekende adressen',()=>{
  const call=(method,url,peer,allowedPeer)=>{const out={};createHandler({getView:()=>({latest:null}),allowedPeer})({method,url,socket:{remoteAddress:peer}},{writeHead(c,h){out.code=c;out.head=h;},end(b){out.body=b;}});return out;};
  assert.equal(call('GET','/status','127.0.0.1').code,200);assert.match(call('GET','/','::ffff:172.30.32.2','172.30.32.2').body,/Infrastructure Agent/);assert.match(call('GET','/','127.0.0.1').head['content-security-policy'],/default-src 'none'/);
  for(const method of ['POST','PUT','DELETE','PATCH'])assert.equal(call(method,'/status','127.0.0.1').code,405);assert.equal(call('GET','/x','127.0.0.1').code,404);
  for(const url of ['/','/status'])assert.equal(call('GET',url,'192.0.2.9','172.30.32.2').code,403);
});
test('aandeel AI-platform vraagt een verse meting van elke draaiende VM',()=>{
  const cpu=hours(10,(t,i)=>10+i%30),rows={cpu,power:cpu.map(r=>({t:r.t,mean:20+.5*r.mean}))},g=q=>[{id:101,running:true,memoryTotalMib:4096,cpuOfHost:{value:5,quality:q}}],r=q=>energyReport({now:NOW,power:30,hostCpuNow:20,hostMemoryMib:11391,rows,aiGuests:[101],guests:g(q)}).aiShare.available;
  assert.equal(r('measured'),true);assert.equal(r('stale'),false);
});
test('dashboard: werkt ook zonder agent, in het Nederlands en in lokale tijd',()=>{
  const y=fs.readFileSync(path.join(root,'homeassistant/infrastructuur/infrastructuur_dashboard.yaml'),'utf8');
  // Fase A heeft nog geen agent en geen netwerksensoren: elke kaart daarvan staat achter een zichtbaarheidsvoorwaarde.
  const cards=y.split(/\n(?= +- type: )/).filter(c=>/entity: "sensor\.(infrastructure_agent|vm_\d+_netwerk)/.test(c));assert.equal(cards.length,19);for(const c of cards)assert.match(c,/visibility:/);
  assert.match(y,/as_timestamp\(x\.starttime,0\)\|timestamp_custom/);assert.match(y,/'vzdump':'Back-up'/);assert.match(y,/replace\(' Temperature',''\)/);
});
test('dashboard toont bij een verouderd oordeel geen "ja" meer',()=>{const y=fs.readFileSync(path.join(root,'homeassistant/infrastructuur/infrastructuur_dashboard.yaml'),'utf8');const uses=y.match(/state_attr\('sensor\.infrastructure_agent','(?!as_of)[a-z]+'\)[^}]*/g);assert.equal(uses.length,4);for(const u of uses)assert.match(u,/not in \['Verouderd'/);});
test('contract is gesloten: onbekend veld, verkeerde waarde of ontbrekend deel wordt geweigerd',()=>{
  const r=run(),doc=toStatus({...r,asOf:FIX.now,guests:r.inventory.guests,lastBackupAt:null,lastBackupOk:null,advice:r.advice.map(a=>({...a,since:FIX.now})),energy:energyReport({now:NOW})});assert.deepEqual(validateStatus(doc),[]);
  for(const f of [d=>{d.extra=1;},d=>{d.facts.host='pve';},d=>{d.verdict='groen';},d=>{delete d.capacity.evening;},d=>{d.capacity.advisory_only=false;},d=>{d.vms[0].status='up';},d=>{d.as_of='gisteren';},d=>{d.advice[0].title='x'.repeat(500);}]){const d=structuredClone(doc);f(d);assert.notDeepEqual(validateStatus(d),[]);}
  assert.notDeepEqual(validateStatus(null),[]);
});
test('verborgen adviezen tellen niet mee maar blijven zichtbaar als verborgen',()=>{const r=run(states(),{config:{ignoredAdvice:['memory.overcommit']}});assert.ok(!ids(r).includes('memory.overcommit'));assert.deepEqual(r.ignored,['memory.overcommit']);});
test('ongeldige instellingen worden geweigerd',()=>{for(const c of [{homeAssistantUrl:'ftp://x'},{homeAssistantUrl:'http://a:b@x'},{node:'../x'},{vms:{100:{expected:'soms'}}},{eveningStart:'25:00'},{entities:{power:'switch.server'}},{backupMaxAgeHours:'48'},{idleW:-3}])assert.throws(()=>cfg(c),JSON.stringify(c));});
test('de code bevat geen uitvoeringspad',()=>{
  for(const f of fs.readdirSync(A)){const t=fs.readFileSync(path.join(A,f),'utf8');assert.doesNotMatch(t,/child_process|call_service|api2\/json|\/api\/services|method:\s*'(POST|PUT|DELETE)'/,f);}
});
test('pagina: alleen GET en alleen via Ingress of dit apparaat',async t=>{
  assert.throws(()=>createServer({getView:()=>({}),port:0,host:'0.0.0.0'}),/Ingress/);const blocked=await noPort();if(blocked)return t.skip(blocked);
  const s=createServer({getView:()=>({latest:null,error:null}),port:0,host:'127.0.0.1'});await new Promise(r=>s.once('listening',r));const base=`http://127.0.0.1:${s.address().port}`;
  try{assert.equal((await fetch(base+'/status')).status,200);assert.match(await (await fetch(base+'/')).text(),/Infrastructure Agent/);assert.equal((await fetch(base+'/status',{method:'POST'})).status,405);assert.equal((await fetch(base+'/x')).status,404);}finally{s.close();}
});
test('leesclient gedraagt zich als die van de Energy Agent: alleen GET, geen doorverwijzing, token nooit in een fout',async()=>{
  const T='geheim-token-9',cases=[async()=>({ok:true,status:200,json:async()=>[{entity_id:'sensor.a',state:'1'}]}),async()=>({ok:false,status:401}),async()=>({ok:false,status:302}),async()=>({ok:true,status:200,json:async()=>({})}),async()=>({ok:true,status:200,json:async()=>{throw Error('x');}}),async()=>{throw Error('kapot Bearer '+T);}];
  for(const f of cases){const out=[];for(const C of [HomeAssistantReader,HaReader]){const calls=[],r=new C('http://ha.test/',T,(u,o)=>{calls.push([u,o.method,o.redirect,o.headers.Authorization]);return f();},{retryDelayMs:1});let res;try{res=JSON.stringify(await r.states());}catch(e){res='fout: '+e.message;}out.push([calls,res]);}
    assert.deepEqual(out[1],out[0]);assert.ok(out[1][0].every(c=>c[0]==='http://ha.test/api/states'&&c[1]==='GET'&&c[2]==='manual'));assert.ok(!out[1][1].includes(T));}
  for(const bad of ['','a b','a\nb'])await assert.rejects(new HaReader('http://ha.test',bad,()=>assert.fail('geen verzoek')).states(),/HA_TOKEN/);
});
test('app hangt niet af van de Energy Agent, en de gedeelde modules zijn een korte vaste lijst',()=>{
  const dir=path.join(root,'infrastructure_agent_app/runtime'),shared=fs.readdirSync(dir,{recursive:true}).map(f=>f.split(path.sep).join('/')).filter(f=>f.endsWith('.cjs')&&!f.startsWith('infrastructure/')).sort();
  assert.deepEqual(shared,['beta/ha-ws-readonly.cjs','core/lock.cjs','core/scheduler.cjs','core/store.cjs','energy/time.cjs']);
});
test('VM lijkt vol: één tip en nooit een waarschuwing, want Proxmox telt cache mee (stand van 28 december)',()=>{
  const V100='sensor.pve_qemu_100_homeassistant_memory_used_perc',V103='sensor.pve_qemu_103_app_hosting_memory_used_perc',s=states();
  // Gemeten op de echte server: VM 100 97 % (binnenin 56 %), VM 103 99 % (binnenin 531 van 967 MB beschikbaar), geen gastagent bij VM 100, geen schijfsensoren.
  for(const k of Object.keys(s))if(/pve_disk_|100_homeassistant_guest_agent/.test(k))delete s[k];set(set(set(s,'100_homeassistant_disk_used_perc','unknown'),V100,97.42),V103,99.31);
  const r=run(s,{series:{[V100]:hours(20,()=>97),[V103]:hours(20,()=>101)}}),mem=r.advice.filter(a=>a.id.startsWith('memory.guests')||/^share\.vm-10[03]$/.test(a.id));
  assert.equal(mem.length,1);assert.equal(mem[0].severity,'tip');assert.match(mem[0].title,/VM 100 en VM 103/);assert.match(mem[0].why[0],/100 % volgens/);assert.equal(r.verdict,'ok');
  assert.ok(r.facts.filter(f=>/^vm-10[03]\.memory$/.test(f.id)).every(f=>f.level==='ok'));
  assert.ok(!ids(run(s,{series:{[V100]:hours(20,()=>97)},config:{ignoredAdvice:['memory.guests']}})).includes('memory.guests'));
  assert.ok(!ids(run(s,{series:{[V100]:hours(5,()=>97)}})).includes('memory.guests'),'pas na twee weken meten');
  // Review 53: genoeg uurmetingen is nog geen twee weken. 269 uren achter elkaar is ruim elf dagen.
  const kort=f=>hours(20,f).slice(-269),precies=(n,f)=>hours(20,f).slice(-n);
  assert.ok(!ids(run(s,{series:{[V100]:kort(()=>97)}})).includes('memory.guests'));
  assert.ok(!ids(run(s,{series:{[V100]:precies(336,()=>97)}})).includes('memory.guests'),'één uur te kort');
  assert.ok(ids(run(s,{series:{[V100]:precies(337,()=>97)}})).includes('memory.guests'),'precies veertien dagen');
  assert.ok(!ids(run(states(),{series:{'sensor.pve_qemu_105_ai_acceptance_memory_used_perc':kort(()=>40)}})).includes('share.vm-105'),'ook “te veel geheugen” pas na twee weken');
  // Het dashboard toont alleen titel, reden en effect: daar moet staan wanneer er wél iets moet gebeuren, ook als de reden wordt afgekapt.
  const all=run(s,{series:Object.fromEntries(Object.keys(s).filter(k=>/pve_qemu_.*memory_used_perc$/.test(k)).map(k=>[k,hours(20,()=>97)]))}).advice.find(a=>a.id==='memory.guests');
  assert.match(all.proposal.effect,/minder dan ongeveer 10 % “available”.*meer geheugen nodig/);assert.ok(all.proposal.effect.length<=160,'past in het dashboard');
});
test('app en dashboard zijn gelijk aan hun bron; dashboard bevat geen bediening',()=>{
  for(const s of ['build-infrastructure-app.cjs','build-infrastructure-dashboard.cjs']){const r=spawnSync(process.execPath,[path.join(root,'scripts',s),'--check'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
  const y=fs.readFileSync(path.join(root,'homeassistant/infrastructuur/infrastructuur_dashboard.yaml'),'utf8');assert.doesNotMatch(y,/perform-action|call-service|action: "toggle"|button\.|switch\./);for(const v of [100,101,102,103,104,105])assert.match(y,new RegExp(`navigation_path: "vm-${v}"`));
  const c=fs.readFileSync(path.join(root,'infrastructure_agent_app/config.yaml'),'utf8');assert.match(c,/ingress: true/);assert.doesNotMatch(c,/^ports:|homeassistant_api|hassio_api|privileged|host_network/m);
});
test('elke entiteit van het dashboard bestaat in de echte integratie',()=>{
  const y=fs.readFileSync(path.join(root,'homeassistant/infrastructuur/infrastructuur_dashboard.yaml'),'utf8')+fs.readFileSync(path.join(root,'homeassistant/infrastructuur/infrastructuur_sensoren.yaml'),'utf8'),have=new Set(Object.keys(states()));
  const used=[...new Set([...y.matchAll(/"((?:binary_)?sensor\.pve_[a-z0-9_]+)"/g)].map(m=>m[1]).concat([...y.matchAll(/'(sensor\.pve_[a-z0-9_]+)'/g)].map(m=>m[1])))];
  assert.ok(used.length>60);assert.deepEqual(used.filter(e=>!have.has(e)&&!/104_planner_recovery_ip_address/.test(e)),[]);
});
test('app start met opties, haalt gegevens op en zet het token niet op schijf',async t=>{
  const blocked=await noPort();if(blocked)return t.skip(blocked);
  const dir=tmp(),ha=http.createServer((q,r)=>{r.setHeader('content-type','application/json');const s=states();for(const x of Object.values(s))x.last_reported=new Date().toISOString();r.end(JSON.stringify(Object.values(s)));});await new Promise(r=>ha.listen(0,'127.0.0.1',r));
  const options=JSON.parse(spawnSync('node',['-e',`const y=require('fs').readFileSync(process.argv[1],'utf8'),v=y.match(/vms_json: '(.*)'/)[1];console.log(JSON.stringify({vms_json:v}))`,path.join(root,'infrastructure_agent_app/config.yaml')],{encoding:'utf8'}).stdout);
  fs.writeFileSync(path.join(dir,'options.json'),JSON.stringify({...options,home_assistant_url:`http://127.0.0.1:${ha.address().port}`,ha_token:'proef-token-123',proxmox_node:'pve',publish_status:true,evening_start:'23:40',backup_max_age_hours:48,ignored_advice:'memory.overcommit'}));
  const file=path.join(dir,'share','status.json'),p=spawn(process.execPath,[path.join(root,'infrastructure_agent_app/start.cjs')],{env:{...process.env,INFRA_DATA_DIR:dir,INFRA_STATUS_FILE:file,INFRA_STATUS_PORT:'0'},stdio:'pipe'});let log='';p.stdout.on('data',d=>log+=d);p.stderr.on('data',d=>log+=d);
  try{for(let i=0;i<100&&!fs.existsSync(file);i++)await new Promise(r=>setTimeout(r,100));assert.deepEqual(validateStatus(JSON.parse(fs.readFileSync(file,'utf8'))),[],log);
    for(const f of fs.readdirSync(dir))if(f.endsWith('.json')&&f!=='options.json')assert.doesNotMatch(fs.readFileSync(path.join(dir,f),'utf8'),/proef-token/);assert.doesNotMatch(log,/proef-token/);
  }finally{if(p.exitCode===null){const gone=new Promise(r=>p.once('exit',r));p.kill();await gone;}ha.close();ha.closeAllConnections();}
});
