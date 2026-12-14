'use strict';
// Preflight voor de isolatieproef: controleert vooraf of de omgeving geschikt is, zonder iets te starten.
// Pure functie met injecteerbare opdrachtuitvoering, zodat de beoordeling testbaar is met nagebootste uitvoer.
const os=require('node:os');
const RISKY_ENV=/^(SUPERVISOR_TOKEN|HASSIO_TOKEN|HA_TOKEN|HOMEASSISTANT_TOKEN|GITHUB_TOKEN|GH_TOKEN|ENERGY_AGENT_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)$/;
// run(args) → {status, stdout, stderr, error}
function preflight({isolation,run,dedicated=false,env=process.env,nodeVersion=process.versions.node,uid=process.getuid?process.getuid():null,daemonId=null,platform=process.platform}){
  const checks=[];
  const add=(id,ok,detail,blocking=true)=>checks.push({id,ok:Boolean(ok),detail,blocking});
  add('P1',Number(nodeVersion.split('.')[0])>=22,`Node ${nodeVersion} (22 of nieuwer vereist)`);
  add('P2',platform==='linux',`Besturingssysteem: ${platform} (Linux-testworker vereist)`);
  add('P3',uid!==0,uid===0?'Draait als root: gebruik de aparte testgebruiker zonder sudo':'Draait niet als root');
  const risky=Object.keys(env).filter(k=>RISKY_ENV.test(k));
  add('P4',risky.length===0,risky.length?'Productiegeheimen in de omgeving: '+risky.join(', '):'Geen tokens in de omgeving');
  const hosts=['DOCKER_HOST','CONTAINER_HOST'].map(k=>[k,String(env[k]||'')]).filter(([,v])=>v);
  const remote=hosts.filter(([,v])=>!/^unix:\/\//i.test(v)||/^(tcp|ssh|http|https):/i.test(v));
  add('P5',remote.length===0&&!env.CONTAINER_CONNECTION,remote.length||env.CONTAINER_CONNECTION?`Externe of niet-lokale daemon aangewezen (${[...remote.map(([k])=>k),env.CONTAINER_CONNECTION?'CONTAINER_CONNECTION':null].filter(Boolean).join(', ')}): niet toegestaan`:'Lokale daemon (geen DOCKER_HOST/CONTAINER_HOST naar een andere machine)');
  const version=run(['version','--format','{{json .}}']);
  const daemonUp=version.status===0&&!version.error;
  add('P6',daemonUp,daemonUp?`${isolation.runtime} antwoordt`:`${isolation.runtime} antwoordt niet (${String(version.error||version.stderr||'').slice(0,120).trim()||'onbekende fout'})`);
  let info=null;
  let infoOk=false;
  if(daemonUp){
    const raw=run(['info','--format','{{json .}}']);
    infoOk=raw.status===0&&!raw.error;                                   // een mislukte opdracht met (gedeeltelijke) uitvoer is geen bewijs
    if(infoOk)try{info=JSON.parse(raw.stdout);}catch{}
  }
  // Identiteit: docker levert ID/Name, podman host.hostname. Een willekeurig object of leeg antwoord is geen identiteit.
  const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const pick=(...vals)=>vals.find(v=>typeof v==='string'&&/^[A-Za-z0-9:._-]{6,128}$/.test(v))||null;
  const id=isObj(info)?pick(info.ID,info.host?.hostname,info.Host?.Hostname):null,name=isObj(info)?pick(info.Name,info.host?.hostname,info.Host?.Hostname):null;
  add('P7',infoOk&&Boolean(id||name),infoOk&&(id||name)?`Daemon: ${name||'?'} (id ${String(id||'?').slice(0,12)})`:infoOk?'Daemon-identiteit niet vast te stellen (geen herkenbaar ID/Name/hostname in de runtime-uitvoer)':'info-opdracht mislukt: daemon-identiteit niet vast te stellen');
  // PLATFORM-14: de daemon MOET worden vastgepind en exact overeenkomen; zonder pin geen praktijkproef.
  const pinOk=typeof daemonId==='string'&&daemonId.length>=6;
  // Is er een echt daemon-ID (docker: info.ID), dan MOET de pin dat ID zijn; naam/hostname is aanpasbaar en alleen een noodoplossing (podman).
  const pinMatches=id&&(isObj(info)&&typeof info.ID==='string')?String(id)===daemonId:(String(id)===daemonId||String(name)===daemonId);
  add('P8',pinOk&&infoOk&&pinMatches,!pinOk?'testlabDaemonId ontbreekt of is te kort (≥ 6 tekens): pin de TestLab-daemon; zonder pin kan de proef op een productie-daemon draaien':`Verwacht TestLab-daemon "${daemonId}", gevonden "${name||id||'onbekend'}"`);
  add('P12',dedicated===true,dedicated===true?'Eigenaar verklaart een exclusieve, dedicated TestLab-worker (testlabDedicated: true)':'testlabDedicated: true ontbreekt: de worker moet exclusief voor de TestLab zijn (geen gedeelde daemon)');
  const rootless=isObj(info)?(info.host?.security?.rootless===true||info.Host?.Security?.Rootless===true||(Array.isArray(info.SecurityOptions)&&info.SecurityOptions.some(o=>/rootless/.test(o)))):null;
  add('P9',rootless!==false,rootless===null?'Rootless onbekend':rootless?'Rootless runtime':'Rootful runtime: lidmaatschap van de docker-groep is root-gelijkwaardig; gebruik een wegwerp-VM',false);
  // Docker: de actieve context moet de lokale 'default' zijn (een andere context kan naar een externe/productie-daemon wijzen).
  if(isolation.runtime==='docker'){
    const ctx=daemonUp?run(['context','show']):{status:1};
    const ctxName=String(ctx.stdout||'').trim();
    add('P13',ctx.status===0&&ctxName==='default',ctx.status!==0?'docker context-opdracht mislukt: lokale context niet vast te stellen':ctxName==='default'?'Docker-context: default (lokaal)':`Docker-context "${ctxName}" is niet de lokale default: niet toegestaan`);
  }
  const images=daemonUp?run(['image','inspect',isolation.image,'--format','{{.Id}}']):{status:1};
  add('P10',images.status===0,images.status===0?'Image lokaal aanwezig (digest vastgezet)':`Image ontbreekt lokaal: ${isolation.runtime} pull ${isolation.image}`);
  const others=daemonUp?run(['ps','-q']):{status:1,stdout:''};
  const psOk=others.status===0&&!others.error;
  const running=String(others.stdout||'').split(/\s+/).filter(Boolean).length;
  add('P11',psOk&&running===0,!psOk?'ps-opdracht mislukt: niet vast te stellen of de daemon dedicated is (fail-closed)':running===0?'Geen andere containers actief op deze daemon':`${running} andere container(s) actief: geen dedicated TestLab-daemon; proef geweigerd`);
  const blocking=checks.filter(c=>!c.ok&&c.blocking);
  return {ok:blocking.length===0,checks,blocking:blocking.map(c=>c.id),warnings:checks.filter(c=>!c.ok&&!c.blocking).map(c=>c.id),daemon:{name,id:id?String(id).slice(0,12):null,rootless:typeof rootless==='boolean'?rootless:null}};
}
module.exports={preflight,RISKY_ENV};
