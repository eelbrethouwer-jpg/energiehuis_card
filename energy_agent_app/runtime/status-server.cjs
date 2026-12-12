'use strict';
const http=require('node:http');
const {savingsSummary}=require('./intelligence.cjs');
function statusPayload(store,now=Date.now()){
  const a=store.data.agent||{};
  const heartbeatMs=Date.parse(a.heartbeat||'');
  const live=a.status==='active'&&Number.isFinite(heartbeatMs)&&now-heartbeatMs>=0&&now-heartbeatMs<180000;
  return {agent:{...a,live},latest:store.data.latest||null,advice:(store.data.decisions||[]).filter(x=>!x.expiresAt||Date.parse(x.expiresAt)>now).slice(-20),activities:(store.data.observations||[]).slice(-20),savings:savingsSummary(store.data.decisions,store.data.outcomes||[])};
}
const ingressHtml='<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Energiehuis Energy Agent</title><style>body{margin:0;background:#071c2b;color:#e9f8f6;font:16px system-ui,sans-serif}main{max-width:780px;margin:auto;padding:20px}h1{font-size:1.55rem}section{background:#102d3a;border:1px solid #398575;border-radius:16px;padding:18px;margin:12px 0}small{color:#abd2cb}li{margin:10px 0}strong{color:#6be0b1}.warn{color:#ffd27b}</style></head><body><main><h1>Energy Agent</h1><p>Zelfstandige analyse en advies. De agent kan laden niet starten of stoppen.</p><section><strong id="state">Status laden…</strong><p id="heartbeat"></p><p id="analysis"></p></section><section><h2>Energie en kosten</h2><p id="cost"></p><p id="savings"></p></section><section><h2>Adviezen</h2><ul id="advice"></ul></section><section><h2>Activiteiten</h2><ul id="activities"></ul></section><small>Alle besparingskansen zijn simulaties totdat een gemeten uitkomst is bevestigd.</small></main><script>const e=id=>document.getElementById(id);const time=s=>s?new Date(s).toLocaleString("nl-NL"):"—";const euro=n=>Number.isFinite(n)?new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR"}).format(n):"—";function items(id,rows,render){const node=e(id);node.replaceChildren();if(!rows.length){const li=document.createElement("li");li.textContent="Nog geen gegevens";node.append(li);return}for(const row of rows.slice(-10).reverse()){const li=document.createElement("li");li.textContent=render(row);node.append(li)}}async function refresh(){try{const r=await fetch("status",{cache:"no-store",credentials:"same-origin"});if(!r.ok)throw Error("HTTP "+r.status);const d=await r.json();e("state").textContent=d.agent?.live?"Actief":d.agent?.status==="error"?"Fout: "+(d.agent.error||"onbekend"):"Geen actuele heartbeat";e("heartbeat").textContent="Heartbeat: "+time(d.agent?.heartbeat);e("analysis").textContent="Laatste analyse: "+time(d.agent?.lastAnalysis);e("cost").textContent="Gemeten stroomkosten deze maand: "+euro(d.latest?.costs?.electricityMonth)+". Gas en vaste kosten kunnen ontbreken.";e("savings").textContent="Mogelijke besparing door advies: "+euro(d.savings?.latestSimulatedOpportunityEur)+" (simulatie). Aangetoonde besparing: nog onbekend.";items("advice",d.advice||[],x=>(x.title||"Advies")+": "+(x.reason||"")+" "+(x.action||""));items("activities",d.activities||[],x=>time(x.at)+" · "+(x.kind||"observatie")+(x.source?" · "+x.source:""))}catch(err){e("state").textContent="Agent niet bereikbaar: "+err.message}}refresh();setInterval(refresh,30000)</script></body></html>';
function createStatusServer(store,haUrl,port=8765,options={}){
  const allowedOrigin=new URL(haUrl).origin;
  const host=options.host||'127.0.0.1';
  if(host!=='127.0.0.1'&&!(host==='0.0.0.0'&&options.allowedPeer==='172.30.32.2'&&options.ingressPage===true))throw Error('Non-loopback status requires ingress peer restriction');
  const server=http.createServer((req,res)=>{
    const peer=String(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    if(options.allowedPeer&&peer!==options.allowedPeer){res.writeHead(403);res.end();return;}
    const origin=req.headers.origin;
    if(!options.ingressPage&&origin&&origin!==allowedOrigin){res.writeHead(403);res.end();return;}
    if(req.method!=='GET'){res.writeHead(404);res.end();return;}
    if(options.ingressPage&&(req.url==='/'||req.url==='')){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'",'x-content-type-options':'nosniff'});res.end(ingressHtml);return;}
    if(req.url!=='/status'){res.writeHead(404);res.end();return;}
    const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    if(origin&&!options.ingressPage)headers['access-control-allow-origin']=allowedOrigin;
    res.writeHead(200,headers);res.end(JSON.stringify(statusPayload(store)));
  });
  server.listen(port,host);
  return server;
}
module.exports={statusPayload,createStatusServer};
