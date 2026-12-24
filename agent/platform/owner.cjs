'use strict';
// Voor de eigenaar zelf, niet voor een agent: sleutels maken, voorstellen lezen, GO geven en besluiten.
//   node agent/platform/owner.cjs keys <sleutelmap>
//   node agent/platform/owner.cjs list <map> <config.json>
//   node agent/platform/owner.cjs go <map> <config.json> <id> <prive.pem>
//   node agent/platform/owner.cjs decide <map> <config.json> <id> <afgewezen|uitgesteld|afgerond|open> <prive.pem>
// Wie de privésleutel kan lezen, kan GO geven. Bewaar hem dus niet waar agents of hun tests draaien.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {Chain}=require('./orchestrator.cjs');
const {loadRegistry}=require('./projects.cjs');
const {createTrust}=require('./trust.cjs');
const {signGo}=require('./go.cjs');
const {signBacklogDecision}=require('./attest.cjs');
const {clean}=require('../product/report.cjs');
const {writeJsonAtomic}=require('../core/store.cjs');

function makeKeys(dir,{passphrase=null}={}){
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const priv=path.join(dir,'eigenaar-prive.pem'),pub=path.join(dir,'eigenaar-publiek.pem');
  if(fs.existsSync(priv)||fs.existsSync(pub))throw Error('Er staat al een sleutel in deze map; niets overschreven');
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(priv,privateKey.export({type:'pkcs8',format:'pem',...(passphrase?{cipher:'aes-256-cbc',passphrase}:{})}),{mode:0o600,flag:'wx'});
  fs.writeFileSync(pub,publicKey.export({type:'spki',format:'pem'}),{mode:0o644,flag:'wx'});
  return {priv,pub};
}
function privateKey(file,passphrase){
  const key=fs.readFileSync(file,'utf8');
  try{return crypto.createPrivateKey({key,...(passphrase?{passphrase}:{})});}
  catch{throw Error('Sleutel niet te openen: verkeerde wachtwoordzin of geen privésleutel');}
}
function open(dir,config,base,now){
  const registry=config.registry?loadRegistry(path.resolve(base,config.registry)):loadRegistry();
  const keys=Object.fromEntries(Object.entries(config.publicKeys||{}).map(([role,file])=>[role,fs.readFileSync(path.resolve(base,file),'utf8')]));
  return {registry,chain:new Chain({dir,clock:()=>now,registry,trust:createTrust({keys,revoked:config.revoked||[]})})};
}
// Alles wat ondertekend wordt, in leesbare vorm. Teksten komen uit externe bronnen en worden gezuiverd.
function describe(item,registry=null){
  const lines=[`Id:        ${item.id}`,`Project:   ${clean(item.project,40)}`,`Titel:     ${clean(item.title,160)}`,`Soort:     ${clean(item.kind,30)}`,`Waarom:    ${clean(item.why,300)}`];
  for(const a of [].concat(item.acceptance||[]))lines.push(`Klaar als: ${clean(a,300)}`);
  for(const s of [].concat(item.sources||[]))lines.push(`Bron:      ${String(s?.url??s).replace(/[^\x21-\x7e]/g,'').slice(0,200)}`);
  const project=registry?.projects.find(p=>p.id===item.project);
  if(registry&&!project?.active)lines.push('Let op:    dit project staat nog niet aan; een GO levert nog geen opdracht op');
  return lines.join('\n');
}
const waiting=chain=>chain.overview().filter(c=>(c.next==='go'||c.goExpired)&&c.item).map(c=>c.item).sort((a,b)=>b.priority-a.priority);
const itemOf=(chain,id)=>{
  const found=chain.overview().find(c=>c.id===id);
  if(!found?.item)throw Error('Onbekend voorstel: '+clean(id,60));
  return found;
};
function approve({dir,config,base,id,key,now=Date.now()}){
  const {chain}=open(dir,config,base,now),found=itemOf(chain,id);
  if(found.next!=='go'&&!found.goExpired)throw Error('Dit voorstel wacht niet op een GO');
  const go=signGo(found.item,{privateKey:key,now});
  chain.handoff(id,'go','eigenaar',go);
  return go;
}
function decide({dir,config,base,id,choice,key,now=Date.now()}){
  const {chain}=open(dir,config,base,now),found=itemOf(chain,id);
  const decision=signBacklogDecision(found.item,choice,{privateKey:key,now});
  chain.decide(id,decision);
  // Bewaard voor de volgende cyclus, zodat ook de backlog van de Product Agent meegaat.
  const file=path.join(dir,'besluiten.json');
  const all=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
  writeJsonAtomic(file,[...all,decision].slice(-500));
  return decision;
}
// Vragen op de terminal; bij een wachtwoordzin wordt de invoer niet getoond.
function ask(question,{hidden=false}={}){
  const readline=require('node:readline');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout,terminal:process.stdin.isTTY});
  return new Promise(resolve=>{
    rl.question(question,answer=>{rl.close();if(hidden)process.stdout.write('\n');resolve(answer);});
    if(hidden)rl._writeToOutput=()=>{};
  });
}
async function main([command,...args]){
  if(command==='keys'&&args[0]){
    if(!process.stdin.isTTY)throw Error('Sleutels maken vraagt een terminal voor de wachtwoordzin');
    const passphrase=await ask('Wachtwoordzin (minstens 8 tekens): ',{hidden:true});
    if(passphrase.length<8||passphrase!==await ask('Nog een keer: ',{hidden:true}))throw Error('Te kort of niet gelijk; niets aangemaakt');
    const made=makeKeys(path.resolve(args[0]),{passphrase});
    console.log(`Privé:   ${made.priv} (alleen van jou)\nPubliek: ${made.pub} (in publicKeys.eigenaar van je configuratie)`);return;
  }
  const [dirArg,configArg,...rest]=args;
  if(!['list','go','decide'].includes(command)||!configArg)throw Error('Gebruik: keys <sleutelmap> | list <map> <config> | go <map> <config> <id> <prive.pem> | decide <map> <config> <id> <keuze> <prive.pem>');
  const dir=path.resolve(dirArg),base=path.dirname(path.resolve(configArg)),config=JSON.parse(fs.readFileSync(configArg,'utf8'));
  const {chain,registry}=open(dir,config,base,Date.now());
  if(command==='list'){
    const items=waiting(chain);
    console.log(items.length?items.map(i=>describe(i,registry)).join('\n\n'):'Er wacht niets op jouw GO.');return;
  }
  const id=rest[0],choice=command==='decide'?rest[1]:null,keyFile=rest[command==='decide'?2:1];
  if(!keyFile)throw Error('Pad naar je privésleutel ontbreekt');
  console.log(describe(itemOf(chain,id).item,registry));
  const word=choice?choice.toUpperCase():'GO';
  if((await ask(`\nTyp ${word} om te bevestigen: `))!==word)throw Error('Niet bevestigd; er is niets gewijzigd');
  const encrypted=fs.readFileSync(keyFile,'utf8').includes('ENCRYPTED');
  const key=privateKey(keyFile,encrypted?await ask('Wachtwoordzin: ',{hidden:true}):null);
  if(command==='go'){approve({dir,config,base,id,key});console.log('GO vastgelegd. Draai de cyclus voor de werkorder en de opdracht.');}
  else{decide({dir,config,base,id,choice,key});console.log('Besluit vastgelegd.');}
}
if(require.main===module)main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={makeKeys,privateKey,open,describe,waiting,approve,decide};
