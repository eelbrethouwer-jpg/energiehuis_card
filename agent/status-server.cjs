'use strict';
const http=require('node:http');
const {savingsSummary}=require('./intelligence.cjs');
const {health}=require('./core/health.cjs');
const {reviewState,versionOf}=require('./core/approvals.cjs');
const {page}=require('./ui.cjs');
const {buildView}=require('./advice-view.cjs');

function statusPayload(store,now=Date.now(),{approvals=false,agent=null}={}){
  const a=store.data.agent||{};
  const heartbeatMs=Date.parse(a.heartbeat||'');
  const live=a.status==='active'&&Number.isFinite(heartbeatMs)&&now-heartbeatMs>=0&&now-heartbeatMs<180000;
  const reviews=store.data.approvals||[];
  const advice=(store.data.decisions||[]).filter(x=>!x.supersededBy&&(!x.expiresAt||Date.parse(x.expiresAt)>now)).slice(-20).map(x=>({...x,version:versionOf(x),review:reviewState(x,reviews,now)}));
  return {agent:{...a,live},health:health(a,{now}),latest:store.data.latest||null,advice,activities:(store.data.observations||[]).slice(-20),
    savings:savingsSummary(store.data.decisions,store.data.outcomes||[]),outcomes:(store.data.outcomes||[]).slice(-10),
    view:buildView(store.data,now),approvalsEnabled:approvals,permissions:agent?agent.tools.list():[]};
}
const LOCAL_HOST=/^(127\.0\.0\.1|localhost)(:\d+)?$/i;
function createStatusServer(store,haUrl,port=8765,options={}){
  const allowedOrigin=new URL(haUrl).origin;
  const host=options.host||'127.0.0.1';
  if(host!=='127.0.0.1'&&!(host==='0.0.0.0'&&options.allowedPeer==='172.30.32.2'&&options.ingressPage===true))throw Error('Non-loopback status requires ingress peer restriction');
  const approvals=options.approvals===true;
  const reply=(res,code,body)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(body));};
  // Beoordelen is de enige schrijfactie: alleen in het eigen geheugen, standaard uit, nooit een apparaat.
  // De eigen header en JSON-type dwingen bij andere herkomsten een preflight af, die hier niet wordt beantwoord.
  function handleReview(req,res){
    const origin=req.headers.origin;
    if(!options.ingressPage&&((origin&&!LOCAL_HOST.test(origin.replace(/^https?:\/\//i,'')))))return reply(res,403,{error:'forbidden'});
    if(req.headers['sec-fetch-site']==='cross-site')return reply(res,403,{error:'forbidden'});
    if(req.headers['x-energy-agent']!=='review'||!String(req.headers['content-type']||'').startsWith('application/json'))return reply(res,403,{error:'forbidden'});
    let body='';
    req.on('data',chunk=>{body+=chunk;if(body.length>1024)req.destroy();});
    req.on('end',()=>{
      try{
        const {id,choice,version}=JSON.parse(body);
        // De browser beslist altijd over de getoonde versie.
        if(typeof version!=='string')throw Error('Proposal version required');
        const record=store.review(String(id),String(choice),Date.now(),{version});
        options.agent?.audit?.append({type:'review',agent:'energy',id:record.id,choice:record.choice,via:options.ingressPage?'ingress':'loopback'});
        reply(res,200,record);
      }catch(error){reply(res,409,{error:error.message});}
    });
  }
  const server=http.createServer((req,res)=>{
    const peer=String(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    if(options.allowedPeer&&peer!==options.allowedPeer){res.writeHead(403);res.end();return;}
    const origin=req.headers.origin;
    // Loopback: een vreemde Host-header wijst op DNS-rebinding.
    if(!options.ingressPage&&!LOCAL_HOST.test(req.headers.host||'')){res.writeHead(403);res.end();return;}
    if(approvals&&req.method==='POST'&&req.url==='/approvals')return handleReview(req,res);
    if(!options.ingressPage&&origin&&origin!==allowedOrigin&&!(approvals&&LOCAL_HOST.test(origin.replace(/^https?:\/\//i,'')))){res.writeHead(403);res.end();return;}
    if(req.method!=='GET'){res.writeHead(404);res.end();return;}
    if((options.ingressPage||options.localPage)&&(req.url==='/'||req.url==='')){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",'x-content-type-options':'nosniff'});res.end(page);return;}
    // Contract voor de Home Assistant-brug (/api/energiehuis_energy_agent/advice): alleen het weergavemodel, nooit ruwe metingen, activiteiten of rechten.
    // De browser praat nooit rechtstreeks met de agent: Home Assistant (eigen authenticatie) haalt dit op loopback op.
    if(req.url==='/api/energiehuis_energy_agent/advice'){
      const view=buildView(store.data,Date.now()),c=store.data.latest?.costs||null;
      res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
      res.end(JSON.stringify({schema:1,generatedAt:new Date().toISOString(),demo:store.data.demo===true,view,costs:c?{electricityMonth:c.electricityMonth??null,gasMonth:c.gasMonth??null,knownMonthly:c.knownMonthly??null,targetEur:c.targetEur??null,complete:c.complete===true}:null,savings:savingsSummary(store.data.decisions,store.data.outcomes||[])}));return;
    }
    if(req.url!=='/status'){res.writeHead(404);res.end();return;}
    const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    if(origin===allowedOrigin&&!options.ingressPage)headers['access-control-allow-origin']=allowedOrigin;
    res.writeHead(200,headers);res.end(JSON.stringify(statusPayload(store,Date.now(),{approvals,agent:options.agent||null})));
  });
  server.listen(port,host);
  return server;
}
module.exports={statusPayload,createStatusServer};
