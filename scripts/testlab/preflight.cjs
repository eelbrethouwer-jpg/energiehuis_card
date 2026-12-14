'use strict';
// Preflight voor de isolatieproef: controleert vooraf of de omgeving geschikt is, zonder iets te starten.
// Pure functie met injecteerbare opdrachtuitvoering, zodat de beoordeling testbaar is met nagebootste uitvoer.
const os=require('node:os');
const RISKY_ENV=/^(SUPERVISOR_TOKEN|HASSIO_TOKEN|HA_TOKEN|HOMEASSISTANT_TOKEN|GITHUB_TOKEN|GH_TOKEN|ENERGY_AGENT_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)$/;
// run(args) → {status, stdout, stderr, error}
function preflight({isolation,run,env=process.env,nodeVersion=process.versions.node,uid=process.getuid?process.getuid():null,daemonId=null,platform=process.platform}){
  const checks=[];
  const add=(id,ok,detail,blocking=true)=>checks.push({id,ok:Boolean(ok),detail,blocking});
  add('P1',Number(nodeVersion.split('.')[0])>=22,`Node ${nodeVersion} (22 of nieuwer vereist)`);
  add('P2',platform==='linux',`Besturingssysteem: ${platform} (Linux-testworker vereist)`);
  add('P3',uid!==0,uid===0?'Draait als root: gebruik de aparte testgebruiker zonder sudo':'Draait niet als root');
  const risky=Object.keys(env).filter(k=>RISKY_ENV.test(k));
  add('P4',risky.length===0,risky.length?'Productiegeheimen in de omgeving: '+risky.join(', '):'Geen tokens in de omgeving');
  const host=String(env.DOCKER_HOST||'');
  add('P5',!/^(tcp|ssh|http|https):/i.test(host),host?`DOCKER_HOST wijst naar ${host.replace(/\/\/.*@/,'//')}: een externe daemon is niet toegestaan`:'Lokale daemon (geen DOCKER_HOST)');
  const version=run(['version','--format','{{json .}}']);
  const daemonUp=version.status===0&&!version.error;
  add('P6',daemonUp,daemonUp?`${isolation.runtime} antwoordt`:`${isolation.runtime} antwoordt niet (${String(version.error||version.stderr||'').slice(0,120).trim()||'onbekende fout'})`);
  let info=null;
  if(daemonUp){
    const raw=run(['info','--format','{{json .}}']);
    try{info=JSON.parse(raw.stdout);}catch{}
  }
  const id=info?.ID||info?.Host?.Id||null,name=info?.Name||info?.Host?.Hostname||null;
  add('P7',Boolean(info),info?`Daemon: ${name||'?'} (id ${String(id||'?').slice(0,12)})`:'Daemon-identiteit niet vast te stellen');
  if(daemonId)add('P8',Boolean(id)&&String(id)===String(daemonId)||Boolean(name)&&String(name)===String(daemonId),`Verwachte TestLab-daemon "${daemonId}", gevonden "${name||id||'onbekend'}"`);
  else add('P8',false,'Geen testlabDaemonId in de configuratie: pin de daemon-identiteit om een verkeerde daemon uit te sluiten (aanbevolen)',false);
  const rootless=info?(info.Host?.Security?.Rootless===true||(info.SecurityOptions||[]).some(o=>/rootless/.test(o))):null;
  add('P9',rootless!==false,rootless===null?'Rootless onbekend':rootless?'Rootless runtime':'Rootful runtime: lidmaatschap van de docker-groep is root-gelijkwaardig; gebruik een wegwerp-VM',false);
  const images=daemonUp?run(['image','inspect',isolation.image,'--format','{{.Id}}']):{status:1};
  add('P10',images.status===0,images.status===0?'Image lokaal aanwezig (digest vastgezet)':`Image ontbreekt lokaal: ${isolation.runtime} pull ${isolation.image}`);
  const others=daemonUp?run(['ps','-q']):{status:1,stdout:''};
  const running=String(others.stdout||'').split(/\s+/).filter(Boolean).length;
  add('P11',running===0,running===0?'Geen andere containers actief op deze daemon':`${running} andere container(s) actief: dit lijkt geen dedicated TestLab-daemon`,false);
  const blocking=checks.filter(c=>!c.ok&&c.blocking);
  return {ok:blocking.length===0,checks,blocking:blocking.map(c=>c.id),warnings:checks.filter(c=>!c.ok&&!c.blocking).map(c=>c.id),daemon:{name,id:id?String(id).slice(0,12):null,rootless}};
}
module.exports={preflight,RISKY_ENV};
