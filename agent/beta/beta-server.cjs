'use strict';
// Alleen-lezen HTTP-server van de Beta-app (Ingress). Uitsluitend GET; geen POST/PUT, geen beoordelingsroute, geen schrijfacties.
const http=require('node:http');
const {statusPayload}=require('../status-server.cjs');
const {page}=require('./beta-ui.cjs');
function createBetaServer({store,getBeta,port,host,allowedPeer,agent=null,now=()=>Date.now()}){
  if(!(host==='127.0.0.1'||(host==='0.0.0.0'&&allowedPeer==='172.30.32.2')))throw Error('Non-loopback Beta status requires Home Assistant ingress peer restriction');
  const json=(res,code,body)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(body));};
  const server=http.createServer((req,res)=>{
    const peer=String(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    if(allowedPeer&&peer!==allowedPeer){res.writeHead(403);res.end();return;}
    if(req.method!=='GET'){res.writeHead(405,{allow:'GET'});res.end();return;}
    const url=String(req.url||'').split('?')[0];
    if(url==='/'||url===''){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"});res.end(page);return;}
    if(url==='/beta')return json(res,200,getBeta());
    if(url==='/status')return json(res,200,statusPayload(store,now(),{approvals:false,agent}));
    res.writeHead(404);res.end();
  });
  server.listen(port,host);
  return server;
}
module.exports={createBetaServer};
