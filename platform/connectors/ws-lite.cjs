'use strict';
// Minimale WebSocket-server (RFC 6455, alleen tekstframes, geen extensies) zodat de leesproxy geen externe afhankelijkheid nodig heeft.
// Begrensd: maximale framegrootte, alleen gemaskeerde clientframes, geen fragmentatie. Gebruikt door de HA-leesproxy en door tests.
const crypto=require('node:crypto');
const GUID='258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function accept(req,socket,{maxFrame=1<<20}={}){
  const key=req.headers['sec-websocket-key'];
  if(!key||req.headers.upgrade?.toLowerCase()!=='websocket'){socket.destroy();return null;}
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(key+GUID).digest('base64')+'\r\n\r\n');
  const handlers={message:[],close:[]};let buf=Buffer.alloc(0),closed=false;
  const end=()=>{if(closed)return;closed=true;handlers.close.forEach(f=>f());try{socket.destroy();}catch{}};
  const send=text=>{if(closed)return;const p=Buffer.from(String(text),'utf8');let h;
    if(p.length<126)h=Buffer.from([0x81,p.length]);else if(p.length<65536){h=Buffer.alloc(4);h[0]=0x81;h[1]=126;h.writeUInt16BE(p.length,2);}else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(p.length),2);}
    socket.write(Buffer.concat([h,p]));};
  socket.on('data',chunk=>{
    buf=Buffer.concat([buf,chunk]);
    while(buf.length>=2){
      const fin=(buf[0]&0x80)!==0,op=buf[0]&0x0f,masked=(buf[1]&0x80)!==0;let len=buf[1]&0x7f,off=2;
      if(!masked||!fin||(op!==1&&op!==8&&op!==9)){end();return;}
      if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4;}else if(len===127){if(buf.length<10)return;const big=buf.readBigUInt64BE(2);if(big>BigInt(maxFrame)){end();return;}len=Number(big);off=10;}
      if(len>maxFrame){end();return;}
      if(buf.length<off+4+len)return;
      const mask=buf.subarray(off,off+4),data=Buffer.from(buf.subarray(off+4,off+4+len));for(let i=0;i<data.length;i++)data[i]^=mask[i%4];
      buf=buf.subarray(off+4+len);
      if(op===8){end();return;}if(op===9)continue;
      handlers.message.forEach(f=>f(data.toString('utf8')));
    }
  });
  socket.on('close',end);socket.on('error',end);
  return {send,close:end,on:(ev,f)=>handlers[ev].push(f)};
}
module.exports={accept};
