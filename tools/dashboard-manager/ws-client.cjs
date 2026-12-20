'use strict';
// Minimale Home Assistant WebSocket-client met een HARDE allowlist van berichttypen. Het token wordt alleen in het auth-bericht gebruikt en komt nooit in een fout of log.
const READ_TYPES=new Set(['get_states','lovelace/dashboards/list','lovelace/config']);
const WRITE_TYPES=new Set(['lovelace/config/save']);          // alleen toegestaan voor dashboards op de allowlist (zie backends.cjs)
class HaSocket{
  constructor({url,token,WebSocketImpl=globalThis.WebSocket,timeoutMs=15000}){
    if(!/^wss?:\/\//.test(url))throw Error('ws-url verwacht (ws:// of wss://)');
    if(typeof token!=='string'||!token||/\s/.test(token))throw Error('ongeldig token');
    this.url=url;this.token=token;this.WS=WebSocketImpl;this.timeoutMs=timeoutMs;this.id=0;this.pending=new Map();this.sent=[];
  }
  connect(){
    return new Promise((resolve,reject)=>{
      const ws=this.ws=new this.WS(this.url);let done=false;
      const fail=m=>{if(!done){done=true;reject(Error(m));try{ws.close();}catch{}}};
      const timer=setTimeout(()=>fail('verbinding met Home Assistant verliep (time-out)'),this.timeoutMs);
      ws.onerror=()=>fail('verbindingsfout met Home Assistant');
      ws.onclose=()=>{for(const p of this.pending.values())p.reject(Error('verbinding gesloten'));this.pending.clear();fail('verbinding gesloten');};
      ws.onmessage=ev=>{
        let m;try{m=JSON.parse(typeof ev.data==='string'?ev.data:String(ev.data));}catch{return fail('ongeldig bericht van Home Assistant');}
        if(m.type==='auth_required'){ws.send(JSON.stringify({type:'auth',access_token:this.token}));return;}
        if(m.type==='auth_ok'){if(!done){done=true;clearTimeout(timer);resolve(this);}return;}
        if(m.type==='auth_invalid'){clearTimeout(timer);return fail('Home Assistant weigerde het token');}
        const p=this.pending.get(m.id);if(p&&m.type==='result'){this.pending.delete(m.id);m.success?p.resolve(m.result):p.reject(Error('Home Assistant weigerde de opdracht: '+String(m.error?.code||'onbekend')));}
      };
    });
  }
  // `type` moet op de allowlist staan; `writeAllowed` is alleen waar voor een allowlisted dashboard.
  request(type,payload={},{write=false}={}){
    if(!(write?WRITE_TYPES:READ_TYPES).has(type))return Promise.reject(Error(`berichttype niet toegestaan: ${type}`));
    const id=++this.id;this.sent.push(type);
    return new Promise((resolve,reject)=>{
      const t=setTimeout(()=>{this.pending.delete(id);reject(Error('time-out op '+type));},this.timeoutMs);
      this.pending.set(id,{resolve:v=>{clearTimeout(t);resolve(v);},reject:e=>{clearTimeout(t);reject(e);}});
      this.ws.send(JSON.stringify({id,type,...payload}));
    });
  }
  close(){try{this.ws.close();}catch{}}
}
module.exports={HaSocket,READ_TYPES,WRITE_TYPES};
