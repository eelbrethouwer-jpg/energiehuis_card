'use strict';
// Platform-API v1 (zie docs/platform/INTEGRATIECONTRACTEN.md). RC1: zonder echte authenticatie (PLATFORM-04 komt later) is de
// API fail-closed: alles geeft 401 tenzij de aanroeper een `auth`-functie meegeeft (alleen in tests/lokale demo).
// Alle mutaties vragen rol eigenaar + CSRF-header + JSON; alles wat schrijft wordt gelogd.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};
const HEADERS={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','cache-control':'no-store','content-security-policy':"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
function createApi({supervisor,log,auth=null,controlDir=path.join(__dirname,'..','control'),providers:given={}}){
  const src=()=>supervisor.list().some(a=>a.source==='fixture')?'fixture':'live';
  // Standaardbronnen komen uit de supervisor en het centrale log (geen verzonnen gegevens); source zegt of het testdata is.
  const providers={
    planning:async()=>({source:src(),items:supervisor.list().map(a=>({agent:a.name,next:a.state==='online'?'over ±'+Math.round(a.schedule.intervalSec/60)+' min':'niet gepland ('+a.stateLabel+')',every:Math.round(a.schedule.intervalSec/60)+' min'}))}),
    versions:async()=>({source:src(),items:supervisor.list().map(a=>({agent:a.name,version:a.version,note:'kern '+a.coreVersion+(a.commit?' · commit '+a.commit.slice(0,7):'')+' · eigenaar '+(a.owner?a.owner.owner+' (epoch '+a.owner.epoch+')':'nog niet geclaimd')}))}),
    activity:async()=>({source:src(),items:log.recent(30).reverse().map(l=>({agent:l.agent,title:l.message,at:l.at}))}),
    ...given};
  const send=(res,code,body,extra={})=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8',...HEADERS,...extra});res.end(JSON.stringify(body));};
  const fail=(res,code,message)=>send(res,code,{code:String(code),message});
  const agentId=u=>decodeURIComponent(u).replace(/[^a-z0-9-]/g,'');
  const system=()=>({
    dataSource:supervisor.list().some(a=>a.source==='fixture')?'fixture':'live',
    quarantined:supervisor.ownership.quarantined,agents:supervisor.list().length,
    states:supervisor.list().reduce((m,a)=>(m[a.state]=(m[a.state]||0)+1,m),{}),at:new Date().toISOString()});
  // Vergelijk op BYTE-lengte (geen string-lengte); een verschil in lengte is gewoon 403, nooit een uitzondering.
  const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a,'utf8'),y=Buffer.from(b,'utf8');return x.length>=32&&x.length===y.length&&crypto.timingSafeEqual(x,y);};
  const freshConfirm=t=>Number.isFinite(t)&&t<=Date.now()&&Date.now()-t<=120000;
  async function readBody(req,max=16384){return new Promise((resolve,reject)=>{let n=0;const chunks=[];req.on('data',c=>{n+=c.length;if(n>max){reject(Object.assign(Error('te groot'),{status:413}));req.destroy();}else chunks.push(c);});req.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));req.on('error',reject);});}
  async function handle(req,res){
    const url=new URL(req.url,'http://x'),p=url.pathname;
    // Schrijfacties van agents (PLATFORM-16): alleen geauthenticeerd (loopback + geldige epoch/fence + actieve vrijgave). Een ongeldig of
    // onbekend verzoek heeft NOOIT effect op een agent (geen stop, geen blokkade): anders kan iedereen een agent stilleggen.
    if((p==='/agent/v1/report'||p==='/agent/v1/stop')&&req.method==='POST'){
      const loop=a=>a==='127.0.0.1'||a==='::1'||a==='::ffff:127.0.0.1';
      const id=String(req.headers['x-agent-id']||''),epoch=Number(req.headers['x-agent-epoch']),fence=String(req.headers['x-agent-fence']||'');
      const denied=()=>{log.write('warn','platform','Geweigerde agentaanvraag (niet geauthenticeerd)');return fail(res,403,'Niet toegestaan');};
      if(!loop(req.socket.remoteAddress)||!/^[a-z][a-z0-9-]{1,31}$/.test(id)||!Number.isInteger(epoch)||!/^[0-9a-f]{64}$/.test(fence)||!supervisor.agents.has(id))return denied();
      try{supervisor.authorizeWrite(id,epoch,fence);}catch{return denied();}
      let body={};
      if(p==='/agent/v1/report'){
        try{body=JSON.parse(await readBody(req));}catch{return fail(res,400,'Ongeldige JSON');}
        // TOCTOU: na het lezen van de body opnieuw valideren, onmiddellijk vóór de write.
        try{supervisor.authorizeWrite(id,epoch,fence);}catch{return denied();}
        log.write('info',id,String(body&&body.message||'rapport').slice(0,200));return send(res,200,{ok:true});
      }
      log.write('info',id,'Agent vraagt zelf om te stoppen');supervisor.stop(id);return send(res,200,{ok:true});
    }
    if(p.startsWith('/api/v1/')){
      const who=auth?auth(req):null;
      if(!who)return fail(res,401,'Niet aangemeld');
      const route=p.slice(8).split('/').filter(Boolean);
      if(req.method==='GET'){
        if(route[0]==='agents'&&!route[1])return send(res,200,{agents:supervisor.list(),system:system()});
        if(route[0]==='agents'&&route[1]){const id=agentId(route[1]);return supervisor.agents.has(id)?send(res,200,supervisor.status(id)):fail(res,404,'Onbekende agent');}
        if(route[0]==='session')return send(res,200,{role:who.role,csrf:who.csrf});
        if(route[0]==='health')return send(res,200,system());
        if(route[0]==='logs'&&who.role==='eigenaar')return send(res,200,{logs:log.recent(100,{agent:url.searchParams.get('agent')||undefined})});
        if(route[0]==='logs')return fail(res,403,'Alleen de eigenaar mag logs zien');
        for(const name of ['activity','approvals','planning','versions','backups','ai-usage','ai-policy']){
          if(route[0]===name)return send(res,200,providers[name]?await providers[name]():{items:[],note:'Nog geen gegevens (RC1)'});
        }
        return fail(res,404,'Onbekend pad');
      }
      // Mutaties: eigenaar, CSRF, JSON, Origin.
      if(who.role!=='eigenaar')return fail(res,403,'Alleen de eigenaar mag wijzigen');
      if(!equal(req.headers['x-csrf'],who.csrf))return fail(res,403,'CSRF-controle mislukt');
      if(!String(req.headers['content-type']||'').startsWith('application/json'))return fail(res,415,'JSON vereist');
      const origin=req.headers.origin;if(origin&&new URL(origin).host!==req.headers.host)return fail(res,403,'Onverwachte herkomst');
      if(req.method==='POST'&&route[0]==='agents'&&route[1]&&['pause','resume','start','stop'].includes(route[2])){
        const id=agentId(route[1]);if(!supervisor.agents.has(id))return fail(res,404,'Onbekende agent');
        if(!freshConfirm(who.reconfirmedAt))return fail(res,403,'Herbevestiging vereist');
        supervisor[route[2]](id);log.write('info',id,`Actie ${route[2]} door ${who.role}`,{actor:who.role});
        return send(res,200,supervisor.status(id));
      }
      return fail(res,404,'Onbekend pad');
    }
    // Statische Control Center-bestanden (alleen uit controlDir).
    const rel=p==='/'?'index.html':p.slice(1);
    const file=path.join(controlDir,path.normalize(rel));
    if(!file.startsWith(controlDir+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404,HEADERS);return res.end();}
    res.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream',...HEADERS});res.end(fs.readFileSync(file));
  }
  const server=http.createServer((req,res)=>{handle(req,res).catch(e=>{log.write('error','platform','API-fout: '+e.message);fail(res,500,'Interne fout');});});
  return server;
}
module.exports={createApi};
