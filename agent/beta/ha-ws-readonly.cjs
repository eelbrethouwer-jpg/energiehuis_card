'use strict';
// Alleen-lezen WebSocket-client voor de LANGETERMIJNSTATISTIEKEN van Home Assistant (de REST-leesclient kan die niet lezen). Harde allowlist: alleen twee leesopdrachten; elk ander berichttype wordt in
// dit proces geweigerd en gaat niet over de draad. Geen servicecalls, geen schrijfopdrachten. Het token staat alleen in het auth-bericht en komt nooit in een fout of log.
const READ_TYPES=new Set(['recorder/list_statistic_ids','recorder/statistics_during_period']);
function wsUrl(haUrl){const u=new URL(haUrl);u.protocol=u.protocol==='https:'?'wss:':'ws:';u.pathname='/api/websocket';u.search='';u.hash='';return u.toString();}
class StatsSocket{
  constructor({url,token,WebSocketImpl=globalThis.WebSocket,timeoutMs=30000}){
    if(!/^wss?:\/\//.test(url))throw Error('ws-url verwacht');if(typeof token!=='string'||!token||/\s/.test(token))throw Error('ongeldig token');
    this.url=url;this.token=token;this.WS=WebSocketImpl;this.timeoutMs=timeoutMs;this.id=0;this.pending=new Map();this.sent=[];
  }
  connect(){return new Promise((resolve,reject)=>{
    const ws=this.ws=new this.WS(this.url);let done=false;const fail=m=>{if(!done){done=true;reject(Error(m));try{ws.close();}catch{}}};
    const timer=setTimeout(()=>fail('verbinding met Home Assistant verliep (time-out)'),this.timeoutMs);
    ws.onerror=()=>fail('verbindingsfout met Home Assistant');ws.onclose=()=>{for(const p of this.pending.values())p.reject(Error('verbinding gesloten'));this.pending.clear();fail('verbinding gesloten');};
    ws.onmessage=ev=>{let m;try{m=JSON.parse(String(ev.data));}catch{return fail('ongeldig bericht van Home Assistant');}
      if(m.type==='auth_required'){ws.send(JSON.stringify({type:'auth',access_token:this.token}));return;}
      if(m.type==='auth_ok'){if(!done){done=true;clearTimeout(timer);resolve(this);}return;}
      if(m.type==='auth_invalid'){clearTimeout(timer);return fail('Home Assistant weigerde het token');}
      const p=this.pending.get(m.id);if(p&&m.type==='result'){this.pending.delete(m.id);m.success?p.resolve(m.result):p.reject(Error('Home Assistant weigerde de opdracht: '+String(m.error?.code||'onbekend')));}};
  });}
  request(type,payload={}){
    if(!READ_TYPES.has(type))return Promise.reject(Error('berichttype niet toegestaan: '+type));
    const id=++this.id;this.sent.push(type);
    return new Promise((resolve,reject)=>{const t=setTimeout(()=>{this.pending.delete(id);reject(Error('time-out op '+type));},this.timeoutMs);
      this.pending.set(id,{resolve:v=>{clearTimeout(t);resolve(v);},reject:e=>{clearTimeout(t);reject(e);}});this.ws.send(JSON.stringify({id,type,...payload}));});
  }
  close(){try{this.ws.close();}catch{}}
}
module.exports={StatsSocket,wsUrl,READ_TYPES};
