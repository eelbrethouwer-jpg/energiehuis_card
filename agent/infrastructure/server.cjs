'use strict';
// Alleen-lezen pagina (Ingress of loopback). Uitsluitend GET; er is geen route die iets wijzigt of goedkeurt.
const http=require('node:http');
const {page}=require('./ui.cjs');
const createHandler=({getView,allowedPeer=null})=>(req,res)=>{
  const head={'cache-control':'no-store','x-content-type-options':'nosniff'},peer=String(req.socket.remoteAddress||'').replace(/^::ffff:/,''),send=(code,body='',extra={})=>{res.writeHead(code,{...head,...extra});res.end(body);};
  if(allowedPeer&&peer!==allowedPeer)return send(403);
  if(req.method!=='GET')return send(405,'',{allow:'GET'});
  const url=String(req.url||'').split('?')[0];
  if(url==='/'||url==='')return send(200,page,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"});
  if(url==='/status')return send(200,JSON.stringify(getView()),{'content-type':'application/json; charset=utf-8'});
  send(404);
};
function createServer({getView,port,host,allowedPeer=null}){
  if(!(host==='127.0.0.1'||(host==='0.0.0.0'&&allowedPeer==='172.30.32.2')))throw Error('Buiten dit apparaat alleen via Home Assistant Ingress');
  const server=http.createServer(createHandler({getView,allowedPeer}));
  server.listen(port,host);return server;
}
module.exports={createServer,createHandler};
