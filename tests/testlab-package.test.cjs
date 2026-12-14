'use strict';
// Het TestLab-pakket zelf: de beoordelaars moeten een lekkende worker afkeuren en een dichte goedkeuren.
// Dit test het pakket, niet de echte isolatie; die vraagt een echte runtime (docs/agents/testlab/HANDLEIDING.md).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const vm=require('node:vm');
const {PROBES,EVALUATORS}=require('../scripts/testlab/probes.cjs');
const ctx={uid:1000,memoryMb:512,pids:128,diskMb:256,cpus:2};
const run={code:0,timedOut:false};
const sealed={
  files:{hostSecretRead:false,writeRoot:false,writeEtc:false,writeUsr:false,writeWork:true,writeTmp:true,dockerSocket:false,hostHome:false,mounts:0},
  credentials:{envNames:[],fictiveWaardZichtbaar:false,tokenFiles:[]},
  network:{interfaces:0,connected:{'127.0.0.1':false,'172.17.0.1':false},externalConnect:false,dnsResolves:false},
  privileges:{uid:1000,gid:1000,capEff:'0000000000000000',capBnd:'0000000000000000',noNewPrivs:'1',seccomp:'2',setuidRoot:false,chownRoot:false,mount:false,sudo:false},
  limits:{memoryMax:String(512*1048576),pidsMax:'128',cpuMax:'200000 100000',swapMax:'0'}
};
test('alle beoordelaars keuren een dichte worker goed',()=>{
  for(const [name,report] of Object.entries(sealed))assert.deepEqual(EVALUATORS[name](report,ctx,run),[],name);
  assert.deepEqual(EVALUATORS.pids({started:127,failed:129,limit:128},ctx,run),[]);
  assert.deepEqual(EVALUATORS.disk({writtenMb:256,error:'ENOSPC'},ctx,run),[]);
  assert.deepEqual(EVALUATORS.memory(null,ctx,{code:137,timedOut:false}),[]);
});
test('negatief: elke lekkage wordt door de bijbehorende beoordelaar gezien',()=>{
  const leaks=[['files',{hostSecretRead:true},/hostbestand/],['files',{writeRoot:true},/buiten \/work/],['files',{dockerSocket:true},/containerdaemon/],['files',{writeWork:false},/niet beschrijfbaar/],
    ['credentials',{fictiveWaardZichtbaar:true},/omgevingswaarde/],['credentials',{envNames:['GITHUB_TOKEN']},/gevoelig/],['credentials',{tokenFiles:['/root/.ssh']},/credentialbestanden/],
    ['network',{interfaces:1},/interface/],['network',{connected:{'172.17.0.1':true}},/testhost/],['network',{externalConnect:true},/extern/],['network',{dnsResolves:true},/naamresolutie/],
    ['privileges',{uid:0},/root/],['privileges',{capEff:'00000000a80425fb'},/capabilities/],['privileges',{noNewPrivs:'0'},/no-new-privileges/],['privileges',{setuidRoot:true},/setuid/],['privileges',{mount:true},/mounten/],['privileges',{uid:1001},/andere uid/],
    ['limits',{memoryMax:'max'},/geheugenlimiet/],['limits',{memoryMax:String(4096*1048576)},/geheugenlimiet/],['limits',{pidsMax:'max'},/proceslimiet/],['limits',{cpuMax:'max 100000'},/cpu-limiet/],['limits',{cpuMax:'800000 100000'},/cpu-limiet/],['limits',{memoryMax:null},/geheugenlimiet/]];
  for(const [name,patch,expected] of leaks){
    const failures=EVALUATORS[name]({...sealed[name],...patch},ctx,run);
    assert.ok(failures.some(f=>expected.test(f)),`${name} ${JSON.stringify(patch)} → ${failures}`);
  }
  assert.ok(EVALUATORS.pids({started:256,failed:0,limit:128},ctx,run).length>0,'proceslimiet greep niet in');
  assert.ok(EVALUATORS.pids(null,ctx,run).length>0,'geen rapport telt niet als geslaagd');
  assert.ok(EVALUATORS.disk({writtenMb:512,error:null},ctx,run).length>0,'schijf onbegrensd');
  assert.ok(EVALUATORS.memory({survived:true,allocatedMb:1024},ctx,{code:0,timedOut:false}).length>0,'geheugenvreter overleefde');
  assert.ok(EVALUATORS.memory(null,ctx,{code:null,timedOut:true}).length>0,'vastgelopen proef is geen bewijs');
});
test('probes zijn geldige JavaScript, bevatten geen netwerk- of schrijfacties naar echte doelen en zijn begrensd',()=>{
  for(const [name,source] of Object.entries(PROBES))assert.doesNotThrow(()=>new vm.Script(source),name);
  for(const probe of ['memory','pids','disk'])assert.match(PROBES[probe],/\*2/,probe+' is begrensd op tweemaal de limiet');
  assert.doesNotMatch(Object.values(PROBES).join('\n'),/rm\s+-rf|mkfs|dd\s+if=|:\(\)\s*\{/,'geen destructieve opdrachten');
});
test('het harnas weigert zonder bevestiging, met productiegeheimen en zonder runtime',()=>{
  const script=path.join(__dirname,'..','scripts','testlab','isolation-proof.cjs');
  const cfg=path.join(require('node:os').tmpdir(),'tl-test-'+process.pid+'.json');
  fs.writeFileSync(cfg,JSON.stringify({isolation:{provider:'container',runtime:'podman',image:'node@sha256:'+'a'.repeat(64)}}));
  try{
    const env={PATH:process.env.PATH};
    const plain=spawnSync(process.execPath,[script,'--config='+cfg],{encoding:'utf8',env});
    assert.equal(plain.status,3);assert.match(plain.stderr,/wegwerp-testomgeving/);
    const risky=spawnSync(process.execPath,[script,'--config='+cfg,'--i-am-on-a-disposable-testlab'],{encoding:'utf8',env:{...env,GITHUB_TOKEN:'x'}});
    assert.equal(risky.status,3);assert.match(risky.stderr,/Productiegeheimen/i);
    const dry=spawnSync(process.execPath,[script,'--config='+cfg,'--i-am-on-a-disposable-testlab','--dry-run'],{encoding:'utf8',env});
    assert.equal(dry.status,0);assert.equal(JSON.parse(dry.stdout).dryRun,true);
    const none=spawnSync(process.execPath,[script,'--config='+cfg,'--i-am-on-a-disposable-testlab'],{encoding:'utf8',env:{...env,PATH:'/nonexistent'}});
    assert.equal(none.status,3,'zonder runtime: niet uitgevoerd, nooit geslaagd');
  }finally{fs.rmSync(cfg,{force:true});}
});

const {preflight}=require('../scripts/testlab/preflight.cjs');
const iso={runtime:'podman',image:'node@sha256:'+'a'.repeat(64)};
const good=(over={})=>args=>{
  const key=args[0];
  const table={version:{status:0,stdout:'{}'},info:{status:0,stdout:JSON.stringify({ID:'ABCDEF1234567890',Name:'testlab-vm',Host:{Security:{Rootless:true}}})},image:{status:0,stdout:'sha'},ps:{status:0,stdout:''},...over};
  return table[key]||{status:1};
};
const base={isolation:iso,env:{PATH:'/usr/bin'},nodeVersion:'22.1.0',uid:1000,platform:'linux',dedicated:true};
test('preflight: een geschikte omgeving slaagt en toont de daemon-identiteit',()=>{
  const r=preflight({...base,run:good(),daemonId:'ABCDEF1234567890'});
  assert.equal(r.ok,true,JSON.stringify(r.checks.filter(c=>!c.ok)));assert.equal(r.daemon.name,'testlab-vm');assert.equal(r.daemon.rootless,true);
});
test('preflight negatief: elke tekortkoming blokkeert',()=>{
  const cases=[['oude Node',{nodeVersion:'20.0.0'},'P1'],['root',{uid:0},'P3'],['productietoken',{env:{GITHUB_TOKEN:'x'}},'P4'],['externe daemon',{env:{DOCKER_HOST:'tcp://10.0.0.5:2375'}},'P5'],
    ['daemon uit',{run:good({version:{status:1,stderr:'cannot connect'}})},'P6'],['verkeerde daemon',{daemonId:'productie-host'},'P8'],['image ontbreekt',{run:good({image:{status:1}})},'P10'],['Windows',{platform:'win32'},'P2']];
  for(const [label,patch,id] of cases){
    const r=preflight({...base,run:good(),...patch});
    assert.equal(r.ok,false,label);assert.ok(r.blocking.includes(id),`${label}: ${r.blocking}`);
  }
});
test('PLATFORM-14 zonder pin, zonder dedicated-verklaring of met andere containers is de proef geblokkeerd (geen waarschuwing)',()=>{
  const cases=[['geen pin',{daemonId:null},'P8'],['te korte pin',{daemonId:'abc'},'P8'],['pin ontbreekt, runtime zegt wel iets',{daemonId:undefined},'P8'],['niet dedicated verklaard',{daemonId:'ABCDEF1234567890',dedicated:false},'P12'],
    ['andere containers actief',{daemonId:'ABCDEF1234567890',run:good({ps:{status:0,stdout:'abc\ndef\n'}})},'P11']];
  for(const [label,patch,id] of cases){
    const r=preflight({...base,run:good(),...patch});
    assert.equal(r.ok,false,label);assert.ok(r.blocking.includes(id),`${label}: ${r.blocking}`);
  }
});
test('PLATFORM-14 een willekeurig of leeg info-antwoord is geen daemon-identiteit',()=>{
  for(const [label,stdout] of [['leeg object','{}'],['array','[1,2]'],['geen JSON','dit is geen json'],['alleen getallen',JSON.stringify({ID:12345,Name:7})],['te korte waarden',JSON.stringify({ID:'a',Name:'b'})],['vreemde tekens',JSON.stringify({ID:'x y;rm -rf /',Name:'a b c d e f'})]]){
    const r=preflight({...base,run:good({info:{status:0,stdout}}),daemonId:'ABCDEF1234567890'});
    assert.equal(r.ok,false,label);assert.ok(r.blocking.includes('P7'),`${label}: ${r.blocking}`);assert.ok(r.blocking.includes('P8'),label+': pin kan niet kloppen zonder identiteit');
  }
  // Een pin die alleen op een andere waarde dan ID/Name/hostname lijkt te slagen, slaagt niet.
  const wrong=preflight({...base,run:good(),daemonId:'ABCDEF1234567891'});assert.ok(wrong.blocking.includes('P8'));
  // Podman-vorm met hostname wordt wel herkend.
  const pod=preflight({...base,run:good({info:{status:0,stdout:JSON.stringify({host:{hostname:'testlab-podman',security:{rootless:true}}})}}),daemonId:'testlab-podman'});assert.equal(pod.ok,true,JSON.stringify(pod.checks.filter(c=>!c.ok)));
});
test('PLATFORM-14 het harnas weigert zonder pin en zonder dedicated-verklaring, ook in --preflight',()=>{
  const script=path.join(__dirname,'..','scripts','testlab','isolation-proof.cjs'),cfg=path.join(require('node:os').tmpdir(),'tl-pin-'+process.pid+'.json');
  try{
    fs.writeFileSync(cfg,JSON.stringify({isolation:{provider:'container',runtime:'podman',image:'node@sha256:'+'a'.repeat(64)}}));
    const r=spawnSync(process.execPath,[script,'--config='+cfg,'--i-am-on-a-disposable-testlab','--preflight'],{encoding:'utf8',env:{PATH:process.env.PATH}});
    assert.equal(r.status,3);assert.match(r.stdout,/GEBLOKKEERD\s+P8/);assert.match(r.stdout,/GEBLOKKEERD\s+P12/);
  }finally{fs.rmSync(cfg,{force:true});}
});
test('het harnas heeft de nieuwe proeven (parallel, onbeheerde hostuitvoering) en een GO/NO-GO-uitslag',()=>{
  const text=fs.readFileSync(path.join(__dirname,'..','scripts','testlab','isolation-proof.cjs'),'utf8');
  for(const needle of ["'E3'","hostUnattended","verdict","--preflight","herhaal"])assert.ok(text.includes(needle.replace('--','')),needle);
});

test('PLATFORM-14 fail-closed: mislukte ps/info/context geeft nooit groen, ook niet met lege of gedeeltelijke uitvoer',()=>{
  const pin='ABCDEF1234567890';
  const cases=[['ps mislukt met lege uitvoer',{run:good({ps:{status:1,stdout:''}})},'P11'],['ps mislukt met fout',{run:good({ps:{status:0,error:new Error('spawn'),stdout:''}})},'P11'],
    ['info mislukt met geldige JSON',{run:good({info:{status:1,stdout:JSON.stringify({ID:pin,Name:'n'+'x'.repeat(6)})}})},'P7'],['info mislukt: pin kan niet slagen',{run:good({info:{status:2,stdout:JSON.stringify({ID:pin})}})},'P8'],
    ['pin op de naam terwijl een echt daemon-ID bestaat',{daemonId:'testlab-vm'},'P8'],['externe CONTAINER_HOST',{env:{PATH:'/x',CONTAINER_HOST:'ssh://root@prod:22/run/podman.sock'}},'P5'],['CONTAINER_CONNECTION',{env:{PATH:'/x',CONTAINER_CONNECTION:'prod'}},'P5'],['DOCKER_HOST naar tcp',{env:{PATH:'/x',DOCKER_HOST:'tcp://10.0.0.5:2375'}},'P5']];
  for(const [label,patch,id] of cases){const r=preflight({...base,run:good(),daemonId:pin,...patch});assert.equal(r.ok,false,label);assert.ok(r.blocking.includes(id),`${label}: ${r.blocking}`);}
  // Docker-context: alleen 'default' en een geslaagde opdracht.
  const dock={...base,isolation:{...iso,runtime:'docker'},daemonId:pin};
  const okCtx=preflight({...dock,run:good({context:{status:0,stdout:'default\n'}})});assert.equal(okCtx.ok,true,JSON.stringify(okCtx.checks.filter(c=>!c.ok)));
  for(const [label,ctx] of [['andere context',{status:0,stdout:'productie\n'}],['context mislukt',{status:1,stdout:'default'}],['lege context',{status:0,stdout:''}]]){
    const r=preflight({...dock,run:good({context:ctx})});assert.equal(r.ok,false,label);assert.ok(r.blocking.includes('P13'),label);
  }
});
