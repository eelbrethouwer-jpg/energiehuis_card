'use strict';
const http=require('node:http');
const {savingsSummary}=require('./intelligence.cjs');
function statusPayload(store,now=Date.now()){
  const a=store.data.agent||{};
  const heartbeatMs=Date.parse(a.heartbeat||'');
  const live=a.status==='active'&&Number.isFinite(heartbeatMs)&&now-heartbeatMs>=0&&now-heartbeatMs<180000;
  return {agent:{...a,live},latest:store.data.latest||null,advice:(store.data.decisions||[]).filter(x=>!x.expiresAt||Date.parse(x.expiresAt)>now).slice(-20),activities:(store.data.observations||[]).slice(-20),savings:savingsSummary(store.data.decisions,store.data.outcomes||[])};
}
function createStatusServer(store,haUrl,port=8765){
  const allowedOrigin=new URL(haUrl).origin;
  const server=http.createServer((req,res)=>{
    const origin=req.headers.origin;
    if(origin&&origin!==allowedOrigin){res.writeHead(403);res.end();return;}
    if(req.method!=='GET'||req.url!=='/status'){res.writeHead(404);res.end();return;}
    const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    if(origin)headers['access-control-allow-origin']=allowedOrigin;
    res.writeHead(200,headers);res.end(JSON.stringify(statusPayload(store)));
  });
  server.listen(port,'127.0.0.1');
  return server;
}
module.exports={statusPayload,createStatusServer};
