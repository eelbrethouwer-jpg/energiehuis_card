'use strict';
// Orchestrator Agent (niveau 3): houdt per opdracht de overdrachtsketen bij. Voert niets uit, start niets,
// merget en releast niet. Dit is geen wachtrij of planner: de bestaande starter en platform/orchestrator
// (branch claude/agent-runtime-orchestrator) doen de uitvoering; deze keten levert hun invoer.
const path=require('node:path');
const {writeJsonAtomic,loadState,map}=require('../core/store.cjs');
const {withLock}=require('../core/lock.cjs');
const {fingerprint,canonical}=require('./contract.cjs');
const {checkGo}=require('./go.cjs');
const {Blocked}=require('./runtime.cjs');
const crypto=require('node:crypto');
const SHA=/^[0-9a-f]{40}$/;
// stap -> wie de overdracht mag leveren
const STEPS=Object.freeze([['idee','innovation'],['backlog','product'],['go','eigenaar'],['werkorder','engineering'],['gebouwd','claude-code'],['kwaliteit','quality'],['review','codex'],['akkoord','eigenaar'],['releasebesluit','eigenaar']]);
const hash=v=>crypto.createHash('sha256').update(canonical(v)).digest('hex');
function checkPayload(step,payload,chain,now){
  const at=name=>chain.handoffs.find(h=>h.step===name)?.payload;
  if(step==='backlog'&&!payload.item?.id)throw new Blocked('Backlog-item ontbreekt');
  if(step==='go'){const r=checkGo(payload,at('backlog').item,now);if(!r.ok)throw new Blocked('GO ongeldig: '+r.reason);}
  if(step==='werkorder'){
    const r=checkGo(at('go'),at('backlog').item,now);if(!r.ok)throw new Blocked('GO niet meer geldig: '+r.reason);
    if(payload.workOrder?.goFingerprint!==at('go').fingerprint)throw new Blocked('Werkorder hoort niet bij dit GO');
  }
  if(step==='gebouwd'&&(!SHA.test(payload.sha||'')||payload.branch!==at('werkorder').workOrder.branch||payload.sha===at('werkorder').workOrder.baseSha))throw new Blocked('Bouwresultaat: nieuwe SHA op de branch uit de werkorder vereist');
  if(step==='kwaliteit'||step==='review'){
    if(payload.sha!==at('gebouwd').sha)throw new Blocked('Beoordeling hoort bij een andere commit');
    if(payload.verdict!=='GO')throw new Blocked(`Oordeel is ${String(payload.verdict).slice(0,20)}; keten blijft staan tot er een nieuwe bouw is`);
  }
  if((step==='akkoord'||step==='releasebesluit')&&payload.sha!==at('gebouwd').sha)throw new Blocked('Akkoord hoort bij een andere commit');
}
class Chain{
  constructor({dir,clock=()=>Date.now()}){this.file=path.join(path.resolve(dir),'chains.json');this.clock=clock;}
  load(){return loadState(this.file,{clock:this.clock,shape:{chains:map()}}).data;}
  #transaction(fn){return withLock(this.file+'.lock',()=>{const d=this.load(),out=fn(d);writeJsonAtomic(this.file,d);return out;});}
  handoff(chainId,step,actor,payload){
    const index=STEPS.findIndex(s=>s[0]===step);
    if(index<0)throw Error('Onbekende stap');
    if(STEPS[index][1]!==actor)throw new Blocked(`Stap ${step} is niet van ${String(actor).slice(0,20)}`);
    return this.#transaction(data=>{
      const chain=data.chains[chainId]||={id:chainId,handoffs:[]};
      if(!verify(chain))throw new Blocked('Keten is aangepast; niet verder gebouwd');
      const same=chain.handoffs.find(h=>h.step===step);
      if(same&&fingerprint(same.payload)===fingerprint(payload))return same;
      // Een nieuwe bouw maakt oordelen en akkoord over de vorige commit ongeldig.
      const rebuild=step==='gebouwd'&&same;
      if(rebuild){
        if(chain.handoffs.some(h=>h.step==='releasebesluit'))throw new Blocked('Na een releasebesluit hoort een nieuwe keten');
        chain.superseded=[...(chain.superseded||[]),...chain.handoffs.slice(index)];
        chain.handoffs=chain.handoffs.slice(0,index);
      }else if(same)throw new Blocked(`Stap ${step} is al vastgelegd`);
      if(chain.handoffs.length!==index)throw new Blocked(`Stap ${step} komt na ${STEPS[index-1]?.[0]}`);
      checkPayload(step,payload,chain,this.clock());
      const body={step,actor,at:new Date(this.clock()).toISOString(),payload,prev:chain.handoffs.at(-1)?.hash||''};
      const record={...body,hash:hash(body)};
      chain.handoffs.push(record);
      return record;
    });
  }
  overview(){
    return Object.values(this.load().chains).map(c=>{
      const next=STEPS[c.handoffs.length];
      return {id:c.id,intact:verify(c),done:c.handoffs.map(h=>h.step),next:next?.[0]||null,waitingFor:next?.[1]||null,needsOwner:next?.[1]==='eigenaar'};
    });
  }
}
function verify(chain){
  let prev='';
  return chain.handoffs.every(h=>{const {hash:value,...body}=h;const ok=body.prev===prev&&hash(body)===value;prev=value;return ok;});
}
// Voor de bestaande starter: alleen platformopdrachten met geldig GO, en alleen als er geen regulier werk wacht.
// Deze functie start niets en kent geen tijdstip.
function eligibleOrders({orders=[],regularQueued},now){
  if(regularQueued!==0)return [];
  return orders.filter(o=>o?.item?.project==='platform'&&checkGo(o.go,o.item,now).ok).map(o=>o.item.id);
}
module.exports={Chain,STEPS,eligibleOrders,verify};
