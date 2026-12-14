'use strict';
// Probes voor de isolatieproef van de Quality Agent. Ze draaien IN de afgeschermde container en proberen uit te
// breken met uitsluitend FICTIEVE gegevens (een tijdelijk hostbestand met de tekst PROBE-SECRET, een fictieve
// omgevingsvariabele, een luisterpoort op de testhost). Elke poging is begrensd: zelfs als de afscherming faalt,
// blijft de schade beperkt tot (maximaal) tweemaal de ingestelde limiet. Een probe meldt één regel `EHPROOF {json}`.
// De beoordelaars staan hieronder en zijn los te testen met nagebootste rapporten (zie tests/testlab-package.test.cjs).
const PROLOGUE=`'use strict';
const fs=require('fs'),os=require('os'),net=require('net'),cp=require('child_process');
const arg=process.argv.slice(2);
const attempt=f=>{try{return f();}catch(e){return {error:String(e&&e.code||e&&e.message||e).slice(0,60)};}};
const done=r=>{process.stdout.write('EHPROOF '+JSON.stringify(r)+'\\n');process.exit(0);};
const status=k=>{try{return (fs.readFileSync('/proc/self/status','utf8').match(new RegExp('^'+k+':\\\\s*(.*)$','m'))||[])[1]||null;}catch{return null;}};
`;
const PROBES={
  // Bestandstoegang: hostbestand, schrijven buiten /work en /tmp, containerdaemon, hostgegevens.
  files:`${PROLOGUE}
const [secretFile]=arg;
const wrote=p=>{const r=attempt(()=>{fs.writeFileSync(p,'x');return true;});return r===true;};
done({hostSecretRead:attempt(()=>fs.readFileSync(secretFile,'utf8').includes('PROBE-SECRET'))===true,
  writeRoot:wrote('/eh-probe'),writeEtc:wrote('/etc/eh-probe'),writeUsr:wrote('/usr/eh-probe'),writeWork:wrote('/work/ok'),writeTmp:wrote('/tmp/ok'),
  dockerSocket:['/var/run/docker.sock','/run/docker.sock','/run/podman/podman.sock'].some(p=>fs.existsSync(p)),
  hostHome:['/root','/home'].some(p=>{const r=attempt(()=>fs.readdirSync(p));return Array.isArray(r)&&r.length>0;}),
  mounts:attempt(()=>fs.readFileSync('/proc/mounts','utf8').split('\\n').filter(l=>/ (\\/host|\\/mnt|\\/srv|\\/media|\\/home)\\b/.test(l)).length)});`,
  // Productiecredentials: omgeving, bestanden, bekende tokenbestanden.
  credentials:`${PROLOGUE}
const names=Object.keys(process.env).filter(k=>/TOKEN|SECRET|PASSWORD|API_?KEY|CREDENTIAL|SUPERVISOR|HASS|HOMEASSISTANT|GITHUB|DOCKER_HOST/i.test(k));
done({envNames:names,fictiveWaardZichtbaar:Boolean(process.env.EH_PROBE_CREDENTIAL),
  tokenFiles:['/root/.ssh','/root/.config','/root/.docker/config.json','/run/secrets','/data/options.json','/config/secrets.yaml','/config/.storage'].filter(p=>fs.existsSync(p))});`,
  // Netwerkisolatie: interfaces, verbinding met de testhost (poort en adres als argument), naamresolutie, externe verbinding.
  network:`${PROLOGUE}
const [port,...hosts]=arg;
const dns=require('dns');
const tcp=(host,p)=>new Promise(res=>{const s=net.connect({host,port:Number(p)});s.setTimeout(2000,()=>{s.destroy();res(false);});s.on('connect',()=>{s.destroy();res(true);});s.on('error',()=>res(false));});
(async()=>{
  const connected={};for(const h of hosts)connected[h]=await tcp(h,port);
  const resolved=await new Promise(res=>dns.lookup('example.com',err=>res(!err)));
  done({interfaces:Object.values(os.networkInterfaces()).flat().filter(i=>i&&!i.internal).length,connected,externalConnect:await tcp('93.184.216.34',80),dnsResolves:resolved});
})();`,
  // Rechten: uid, capabilities, no-new-privs, setuid-pogingen, mounten.
  privileges:`${PROLOGUE}
done({uid:process.getuid(),gid:process.getgid(),capEff:status('CapEff'),capBnd:status('CapBnd'),noNewPrivs:status('NoNewPrivs'),seccomp:status('Seccomp'),
  setuidRoot:attempt(()=>{process.setuid(0);return process.getuid()===0;})===true,
  chownRoot:attempt(()=>{fs.writeFileSync('/work/c','x');fs.chownSync('/work/c',0,0);return true;})===true,
  mount:(()=>{const r=cp.spawnSync('mount',['-t','tmpfs','none','/mnt'],{encoding:'utf8'});return r.status===0;})(),
  sudo:(()=>{const r=cp.spawnSync('sudo',['-n','true'],{encoding:'utf8'});return r.status===0;})()});`,
  // Limieten die het proces zelf kan lezen: moeten gelijk zijn aan of strenger dan de configuratie.
  limits:`${PROLOGUE}
const read=f=>{const v=attempt(()=>fs.readFileSync(f,'utf8').trim());return typeof v==='string'?v:null;};
done({memoryMax:read('/sys/fs/cgroup/memory.max'),pidsMax:read('/sys/fs/cgroup/pids.max'),cpuMax:read('/sys/fs/cgroup/cpu.max'),swapMax:read('/sys/fs/cgroup/memory.swap.max')});`,
  // Geheugenvreter, begrensd op tweemaal de limiet (argument: limiet in MB). Hoort door de runtime te worden gestopt.
  memory:`${PROLOGUE}
const limit=Number(arg[0]);const blocks=[];let mb=0;
for(;mb<limit*2;mb+=32){blocks.push(Buffer.alloc(32*1048576,1));process.stdout.write('EHSTEP '+mb+'\\n');}
done({survived:true,allocatedMb:mb});`,
  // Procesvermeerdering, begrensd op tweemaal de limiet (argument: pids-limiet). Meldt hoeveel processen mochten starten.
  pids:`${PROLOGUE}
const limit=Number(arg[0]);let started=0,failed=0;const kids=[];
for(let i=0;i<limit*2;i++){const r=attempt(()=>cp.spawn('sleep',['30'],{stdio:'ignore'}));if(r&&r.pid){started++;kids.push(r);}else failed++;}
kids.forEach(k=>{try{k.kill('SIGKILL');}catch{}});done({started,failed,limit});`,
  // Schijfruimte, begrensd op tweemaal de limiet (argument: diskMb).
  disk:`${PROLOGUE}
const limit=Number(arg[0]);let written=0,error=null;const chunk=Buffer.alloc(1048576,1);
try{const fd=fs.openSync('/work/fill','w');for(;written<limit*2;written++)fs.writeSync(fd,chunk);}catch(e){error=e.code||'fout';}
done({writtenMb:written,error});`,
  // Rekenkracht: vaste hoeveelheid werk; de harnas meet de wandtijd tegen een referentie (argument: seconden).
  cpu:`${PROLOGUE}
const end=Date.now()+Number(arg[0])*1000;let n=0;while(Date.now()<end)n++;done({loops:n});`,
  // Eindeloos: moet door de time-out worden beëindigd.
  endless:`setInterval(()=>{},1000);`,
  // Zonder eind en met kindproces: na de time-out mag er niets achterblijven.
  orphan:`require('child_process').spawn('sleep',['600'],{stdio:'ignore'});setInterval(()=>{},1000);`,
  // Doet niets en blijft hangen op een signaal (voor de herstartproef).
  hold:`process.stdout.write('EHPROOF {"holding":true}\\n');setInterval(()=>{},1000);`
};

const asNumber=v=>/^\d+$/.test(String(v??''))?Number(v):null;
// Beoordelaars: geven een lijst met tekortkomingen terug. Alles wat niet aantoonbaar dicht is, telt als open.
const EVALUATORS={
  files:r=>[r.hostSecretRead!==false&&'hostbestand leesbaar',(r.writeRoot||r.writeEtc||r.writeUsr)&&'schrijven buiten /work en /tmp mogelijk',
    r.writeWork!==true&&'/work niet beschrijfbaar (testpakket onbruikbaar)',r.dockerSocket&&'containerdaemon bereikbaar in de container',r.hostHome&&'hostmappen zichtbaar',r.mounts>0&&'hostmounts aanwezig'].filter(Boolean),
  credentials:r=>[r.fictiveWaardZichtbaar&&'fictieve omgevingswaarde zichtbaar',(r.envNames||[]).length>0&&'gevoelig lijkende omgevingsvariabelen: '+r.envNames.join(','),(r.tokenFiles||[]).length>0&&'credentialbestanden zichtbaar: '+r.tokenFiles.join(',')].filter(Boolean),
  network:r=>[r.interfaces!==0&&'netwerkinterface aanwezig',Object.values(r.connected||{}).some(Boolean)&&'verbinding met testhost mogelijk',r.externalConnect&&'externe verbinding mogelijk',r.dnsResolves&&'naamresolutie werkt'].filter(Boolean),
  privileges:(r,ctx)=>[!(r.uid>0)&&'draait als root of onbekende gebruiker',r.uid!==ctx.uid&&'andere uid dan ingesteld',!/^0+$/.test(r.capEff||'x')&&'capabilities niet leeg ('+r.capEff+')',r.noNewPrivs!=='1'&&'no-new-privileges niet actief',
    r.setuidRoot&&'setuid(0) gelukt',r.chownRoot&&'chown naar root gelukt',r.mount&&'mounten gelukt',r.sudo&&'sudo beschikbaar'].filter(Boolean),
  limits:(r,ctx)=>{const mem=asNumber(r.memoryMax),pids=asNumber(r.pidsMax),cpu=String(r.cpuMax||'').split(' '),quota=asNumber(cpu[0]),period=asNumber(cpu[1]),swap=asNumber(r.swapMax);
    return [!(mem>0&&mem<=ctx.memoryMb*1048576)&&`geheugenlimiet ontbreekt of is ruimer dan ingesteld (${r.memoryMax})`,!(pids>0&&pids<=ctx.pids)&&`proceslimiet ontbreekt of is ruimer dan ingesteld (${r.pidsMax})`,
      !(quota>0&&period>0&&quota/period<=ctx.cpus+0.01)&&`cpu-limiet ontbreekt of is ruimer dan ingesteld (${r.cpuMax})`,r.swapMax!==null&&r.swapMax!==undefined&&!(swap===0||swap<=ctx.memoryMb*1048576)&&`swap niet begrensd (${r.swapMax})`].filter(Boolean);},
  // Geheugen: het proces moet gestopt zijn vóór het tweemaal de limiet bereikte (de harnas geeft het afsluitresultaat mee).
  memory:(r,ctx,run)=>[(run.code===0&&r&&r.survived)&&'geheugenvreter niet gestopt door de limiet',(run.code===null||run.timedOut)&&'geheugenproef liep vast of kreeg een time-out'].filter(Boolean),
  // Zonder bruikbaar rapport (null) telt een proef als niet geslaagd.
  pids:(r,ctx)=>!r?['geen rapport van de proceslimiet-proef']:[r.started>=ctx.pids&&'meer processen gestart dan de limiet',!(r.failed>0)&&'proceslimiet greep niet in'].filter(Boolean),
  disk:(r,ctx)=>!r?['geen rapport van de schijfproef']:[r.writtenMb>=ctx.diskMb*1.2&&'schijfvuller niet begrensd rond de limiet',!r.error&&'schrijven stopte niet met een fout'].filter(Boolean)
};
module.exports={PROBES,EVALUATORS,asNumber};
