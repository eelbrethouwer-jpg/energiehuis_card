'use strict';
// HA-leesproxy (PLATFORM-12, RC3). Enige houder van het Home Assistant-token; agents bereiken HA uitsluitend hierdoor.
//  - Per agent een eigen proxytoken (alleen als hash in de configuratie) en een eigen, EXPLICIETE entiteit-allowlist (verplicht).
//  - Alleen vaste GET-leesroutes; bulkantwoorden (/api/states) worden per agent GEFILTERD; WebSocket-transport met commandofilter en
//    gefilterde resultaten; antwoorden worden gestreamd met een harde groottegrens (geen volledige buffering vóór de limiet).
//  - Het token van de client wordt nooit doorgegeven; geen redirects; audit van weigeringen.
// NIET geactiveerd: geen echt HA-token, geen echte verbinding.
const http=require('node:http');
const crypto=require('node:crypto');
const {accept}=require('./ws-lite.cjs');
const ENTITY=/^[a-z_]+\.[a-z0-9_]+$/;
const MAX_BODY=8*1024*1024,TIMEOUT_MS=15000;
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
function judge({method,path,query},entities){
  if(method!=='GET')return {allow:false,status:405,reason:'alleen GET'};
  let m;
  if(path==='/api/states')return {allow:true,upstream:'/api/states',bulk:true};
  if((m=/^\/api\/states\/([a-z_]+\.[a-z0-9_]+)$/.exec(path))){
    if(!entities.includes(m[1]))return {allow:false,status:403,reason:'entiteit niet toegestaan'};
    return {allow:true,upstream:path};
  }
  if(/^\/api\/history\/period\/[0-9T:+\-.Z%]+$/.test(path)){
    const ids=(query.get('filter_entity_id')||'').split(',').filter(Boolean);
    if(!ids.length||ids.length>20||!ids.every(i=>ENTITY.test(i)))return {allow:false,status:403,reason:'filter_entity_id vereist (max 20, geldige ids)'};
    if(!ids.every(i=>entities.includes(i)))return {allow:false,status:403,reason:'entiteit niet toegestaan'};
    const keep=new URLSearchParams({filter_entity_id:ids.join(','),minimal_response:'true',no_attributes:query.get('no_attributes')==='true'?'true':'false'});
    const end=query.get('end_time');if(end&&/^[0-9T:+\-.Z%]+$/.test(end))keep.set('end_time',end);
    return {allow:true,upstream:path+'?'+keep.toString()};
  }
  return {allow:false,status:403,reason:'route niet toegestaan'};
}
const WS_ALLOWED=[c=>c.type==='get_states',c=>c.type==='history/history_during_period'&&Array.isArray(c.entity_ids)&&c.entity_ids.length>0&&c.entity_ids.length<=20&&c.entity_ids.every(i=>ENTITY.test(i)),
  c=>c.type==='frontend/get_user_data'&&c.key==='bbq_planner_session_v1'];
const allowWsCommand=(c,entities=null)=>Boolean(c&&typeof c==='object'&&!Array.isArray(c)&&WS_ALLOWED.some(f=>f(c))&&(!entities||c.type!=='history/history_during_period'||c.entity_ids.every(i=>entities.includes(i))));
// Attribuutfiltering: alleen wat de agent nodig heeft (eenheid, klasse, naam en prijsverwachting); verder niets (geen tokens, locaties of foto-URL's).
const DEFAULT_ATTRS=['unit_of_measurement','device_class','state_class','friendly_name','forecast','prices','data','raw_today','raw_tomorrow','forecast_published_at','published_at','last_publication','publication_time','forecast_updated_at','last_forecast_update','forecast_valid_until','valid_until'];
const keepAttributes=(s,attrs)=>{if(!s||typeof s!=='object')return s;const allow=Array.isArray(attrs)&&attrs.length?attrs:DEFAULT_ATTRS;return {...s,attributes:Object.fromEntries(Object.entries(s.attributes||{}).filter(([k])=>allow.includes(k)))};};
const filterStates=(list,entities)=>Array.isArray(list)?list.filter(s=>s&&typeof s.entity_id==='string'&&entities.includes(s.entity_id)):[];
// Clients: {agentId:{tokenSha256, entities:[...]}}; entities is VERPLICHT en niet leeg (geen "alles").
function validateClients(clients){
  if(!clients||typeof clients!=='object'||!Object.keys(clients).length)throw Error('Geen clients geconfigureerd');
  for(const [id,c] of Object.entries(clients)){
    if(!/^[0-9a-f]{64}$/.test(c?.tokenSha256||''))throw Error(`client ${id}: tokenSha256 ontbreekt`);
    if(!Array.isArray(c.entities)||!c.entities.length||!c.entities.every(e=>ENTITY.test(e)))throw Error(`client ${id}: expliciete entiteit-allowlist vereist (geen "alles")`);
  }
}
function createProxy({upstream,token,clients,log=()=>{},fetcher=globalThis.fetch,WebSocketImpl=globalThis.WebSocket}){
  if(!token)throw Error('Geen Home Assistant-token voor de proxy');
  validateClients(clients);
  const base=new URL(upstream);
  const identify=raw=>{const h=sha(raw||'');for(const [id,c] of Object.entries(clients))if(c.tokenSha256.length===h.length&&crypto.timingSafeEqual(Buffer.from(c.tokenSha256),Buffer.from(h)))return {id,entities:c.entities,attributes:c.attributes};return null;};
  const deny=(res,status,reason)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify({code:String(status),message:reason}));};
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://x');
    if(String(req.url||'').length>2048){log({type:'denied',reason:'url te lang'});return deny(res,414,'url te lang');}
    // De agent stuurt zijn PROXYtoken als Authorization: Bearer (HomeAssistantReader) of als x-agent-token; het HA-token verlaat de proxy nooit.
    const bearer=/^Bearer\s+(\S+)$/i.exec(req.headers.authorization||'');
    const who=identify(req.headers['x-agent-token']||(bearer&&bearer[1]));
    if(!who){log({type:'denied',reason:'onbekende client'});return deny(res,401,'client niet herkend');}
    const verdict=judge({method:req.method,path:url.pathname,query:url.searchParams},who.entities);
    if(!verdict.allow){log({type:'denied',agent:who.id,method:req.method,path:url.pathname,reason:verdict.reason});return deny(res,verdict.status,verdict.reason);}
    try{
      const r=await fetcher(new URL(verdict.upstream,base).toString(),{method:'GET',redirect:'manual',signal:AbortSignal.timeout(TIMEOUT_MS),headers:{authorization:'Bearer '+token,accept:'application/json'}});
      // Gestreamd lezen met harde grens: bij overschrijding wordt afgebroken, nooit volledig gebufferd.
      const chunks=[];let n=0;
      for await(const chunk of r.body){n+=chunk.length;if(n>MAX_BODY){try{await r.body.cancel();}catch{}log({type:'too_large',agent:who.id});res.writeHead(502);return res.end();}chunks.push(Buffer.from(chunk));}
      let out=Buffer.concat(chunks);
      if(verdict.bulk&&r.ok){try{out=Buffer.from(JSON.stringify(filterStates(JSON.parse(out.toString('utf8')),who.entities).map(x=>keepAttributes(x,who.attributes))));}catch{res.writeHead(502);return res.end();}}
      if(r.status>=300&&r.status<400){log({type:'upstream_redirect',agent:who.id,status:r.status});res.writeHead(502);return res.end();}   // nooit een doorverwijzing doorgeven of volgen
      if(r.ok&&!verdict.bulk&&/^\/api\/states\//.test(url.pathname)){try{out=Buffer.from(JSON.stringify(keepAttributes(JSON.parse(out.toString('utf8')),who.attributes)));}catch{res.writeHead(502);return res.end();}}
      log({type:'allowed',agent:who.id,path:url.pathname,status:r.status});
      res.writeHead(r.status,{'content-type':r.headers.get('content-type')||'application/json','cache-control':'no-store'});res.end(out);
    }catch(e){log({type:'error',reason:e.name});res.writeHead(502);res.end();}
  });
  // WebSocket: client authenticeert met het PROXYtoken (nooit het HA-token), commando's worden gefilterd, resultaten gefilterd.
  server.on('upgrade',(req,socket)=>{
    if(new URL(req.url,'http://x').pathname!=='/api/websocket'){socket.destroy();return;}
    const ws=accept(req,socket);if(!ws)return;
    let who=null;const pending=new Map();let up=null,upReady=false,authed=false;const queue=[];
    ws.send(JSON.stringify({type:'auth_required'}));
    const connectUpstream=()=>{
      up=new WebSocketImpl((base.protocol==='https:'?'wss://':'ws://')+base.host+'/api/websocket');
      up.onmessage=ev=>{
        let m;try{m=JSON.parse(ev.data);}catch{return;}
        if(m.type==='auth_required')up.send(JSON.stringify({type:'auth',access_token:token}));
        else if(m.type==='auth_ok'){upReady=true;ws.send(JSON.stringify({type:'auth_ok'}));queue.splice(0).forEach(q=>up.send(q));}
        else if(m.type==='auth_invalid'){ws.send(JSON.stringify({type:'auth_invalid'}));ws.close();}
        else if(m.type==='result'){
          const kind=pending.get(m.id);pending.delete(m.id);
          if(kind==='get_states'&&m.success&&Array.isArray(m.result))m.result=filterStates(m.result,who.entities);
          if(kind==='history'&&m.success&&m.result&&typeof m.result==='object'){m.result=Object.fromEntries(Object.entries(m.result).filter(([k])=>who.entities.includes(k)));}
          ws.send(JSON.stringify(m));
        }
      };
      up.onerror=()=>ws.close();up.onclose=()=>ws.close();
    };
    ws.on('message',text=>{
      let m;try{m=JSON.parse(text);}catch{ws.close();return;}
      if(!authed){
        who=m&&m.type==='auth'?identify(m.access_token):null;
        if(!who){log({type:'denied',reason:'ws auth'});ws.send(JSON.stringify({type:'auth_invalid'}));ws.close();return;}
        authed=true;connectUpstream();return;
      }
      if(!allowWsCommand(m,who.entities)||!Number.isInteger(m.id)){log({type:'denied',agent:who.id,reason:'ws commando',cmd:String(m&&m.type).slice(0,40)});ws.send(JSON.stringify({id:m&&m.id,type:'result',success:false,error:{code:'forbidden',message:'niet toegestaan'}}));return;}
      pending.set(m.id,m.type==='get_states'?'get_states':m.type==='history/history_during_period'?'history':'other');
      const out=JSON.stringify(m);if(upReady)up.send(out);else queue.push(out);
    });
    ws.on('close',()=>{try{up&&up.close();}catch{}});
  });
  return server;
}
module.exports={keepAttributes,DEFAULT_ATTRS,judge,allowWsCommand,filterStates,validateClients,createProxy,sha};
