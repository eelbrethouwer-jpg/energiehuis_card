'use strict';
// HA-leesproxy (PLATFORM-12). Enige houder van het Home Assistant-token; agents bereiken HA uitsluitend hierdoor.
// Laat alleen vaste leesroutes met GET door, optioneel beperkt tot een entiteit-allowlist. Alles anders: 403/405 + audit.
// Dit is een technische afdwinging buiten de agentcode. NIET geactiveerd: geen echte connector, geen echt token in RC.
const http=require('node:http');
const ENTITY=/^[a-z_]+\.[a-z0-9_]+$/;
const MAX_BODY=8*1024*1024,TIMEOUT_MS=15000;
// Pure beoordeling van een verzoek: {allow, reason, upstreamPath}.
function judge({method,path,query},{entities=null}={}){
  if(method!=='GET')return {allow:false,status:405,reason:'alleen GET'};
  let m;
  if(path==='/api/states')return {allow:true,upstream:'/api/states'};
  if((m=/^\/api\/states\/([a-z_]+\.[a-z0-9_]+)$/.exec(path))){
    if(entities&&!entities.includes(m[1]))return {allow:false,status:403,reason:'entiteit niet toegestaan'};
    return {allow:true,upstream:path};
  }
  if((m=/^\/api\/history\/period\/([0-9T:+\-.Z%]+)$/.exec(path))){
    const ids=(query.get('filter_entity_id')||'').split(',').filter(Boolean);
    if(!ids.length||ids.length>20||!ids.every(i=>ENTITY.test(i)))return {allow:false,status:403,reason:'filter_entity_id vereist (max 20, geldige ids)'};
    if(entities&&!ids.every(i=>entities.includes(i)))return {allow:false,status:403,reason:'entiteit niet toegestaan'};
    const keep=new URLSearchParams({filter_entity_id:ids.join(','),minimal_response:'true',no_attributes:query.get('no_attributes')==='true'?'true':'false'});
    const end=query.get('end_time');if(end&&/^[0-9T:+\-.Z%]+$/.test(end))keep.set('end_time',end);
    return {allow:true,upstream:path+'?'+keep.toString()};
  }
  return {allow:false,status:403,reason:'route niet toegestaan'};
}
// WebSocket-commando's (alleen het filter; het transport volgt bij de bouw): Pitmaster leest get_states en één gebruikersdocument.
const WS_ALLOWED=[c=>c.type==='get_states',c=>c.type==='history/history_during_period'&&Array.isArray(c.entity_ids)&&c.entity_ids.length<=20&&c.entity_ids.every(i=>ENTITY.test(i)),
  c=>c.type==='frontend/get_user_data'&&c.key==='bbq_planner_session_v1'];
const allowWsCommand=c=>Boolean(c&&typeof c==='object'&&WS_ALLOWED.some(f=>f(c)));
function createProxy({upstream,token,entities=null,log=()=>{},fetcher=globalThis.fetch}){
  if(!token)throw Error('Geen Home Assistant-token voor de proxy');
  const base=new URL(upstream);
  return http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://x');
    const verdict=judge({method:req.method,path:url.pathname,query:url.searchParams},{entities});
    if(!verdict.allow){log({type:'denied',method:req.method,path:url.pathname,reason:verdict.reason});res.writeHead(verdict.status,{'content-type':'application/json'});return res.end(JSON.stringify({code:String(verdict.status),message:verdict.reason}));}
    try{
      // Het token van de client (indien aanwezig) wordt NIET doorgegeven; alleen het proxytoken gaat mee. Geen redirects.
      const r=await fetcher(new URL(verdict.upstream,base).toString(),{method:'GET',redirect:'manual',signal:AbortSignal.timeout(TIMEOUT_MS),headers:{authorization:'Bearer '+token,accept:'application/json'}});
      const buf=Buffer.from(await r.arrayBuffer());
      if(buf.length>MAX_BODY){res.writeHead(502);return res.end();}
      log({type:'allowed',path:url.pathname,status:r.status});
      res.writeHead(r.status,{'content-type':r.headers.get('content-type')||'application/json','cache-control':'no-store'});res.end(buf);
    }catch(e){log({type:'error',reason:e.name});res.writeHead(502);res.end();}
  });
}
module.exports={judge,allowWsCommand,createProxy};
