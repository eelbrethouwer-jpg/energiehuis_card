'use strict';
// Orchestrator Agent (niveau 3): houdt per opdracht de overdrachtsketen bij. Voert niets uit, start niets,
// merget en releast niet. Dit is geen wachtrij of planner: de bestaande starter en platform/orchestrator
// (branch claude/agent-runtime-orchestrator) doen de uitvoering; deze keten levert hun invoer.
const path=require('node:path');
const {writeJsonAtomic,loadState,map}=require('../core/store.cjs');
const {withLock}=require('../core/lock.cjs');
const {fingerprint,canonical}=require('./contract.cjs');
const {checkGo,checkGoContent,scope}=require('./go.cjs');
const {verifyStatement,NO_TRUST}=require('./trust.cjs');
const {overall}=require('../quality/verdict.cjs');
const {loadRegistry,findProject}=require('./projects.cjs');
const {Blocked}=require('./runtime.cjs');
const crypto=require('node:crypto');
const SHA=/^[0-9a-f]{40}$/;
// stap -> wie de overdracht mag leveren
const STEPS=Object.freeze([['idee','innovation'],['backlog','product'],['go','eigenaar'],['werkorder','engineering'],['gebouwd','claude-code'],['kwaliteit','quality'],['review','codex'],['akkoord','eigenaar'],['releasebesluit','eigenaar']]);
const hash=v=>crypto.createHash('sha256').update(canonical(v)).digest('hex');
// Stappen die op vertrouwen berusten: wie ondertekent en welk soort verklaring.
const SIGNED=Object.freeze({go:['go','eigenaar'],kwaliteit:['oordeel','quality'],review:['oordeel','codex'],akkoord:['akkoord','eigenaar'],releasebesluit:['releasebesluit','eigenaar']});
const payloadOf=(chain,step)=>chain.handoffs.find(h=>h.step===step)?.payload;
// Echtheid en onderlinge koppeling; geldt bij het vastleggen en bij elke latere controle.
function checkSigned(step,payload,chain,trust){
  if(!SIGNED[step])return {ok:true};
  if(step==='go')return checkGoContent(payload,payloadOf(chain,'backlog')?.item,trust);
  const [type,role]=SIGNED[step],signed=verifyStatement(payload,{type,role},trust);
  if(!signed.ok)return signed;
  if(payload.chainId!==chain.id)return {ok:false,reason:'verklaring hoort bij een andere keten'};
  if(payload.sha!==payloadOf(chain,'gebouwd')?.sha)return {ok:false,reason:'verklaring hoort bij een andere commit'};
  return {ok:true};
}
// Repository en testcommando's komen uit de registratie, niet uit wat de werkorder zelf beweert.
function checkWorkOrder(order,chain,registry){
  const project=findProject(registry,payloadOf(chain,'backlog')?.item?.project);
  if(!project||!project.active||!project.test.length)throw new Blocked('Project niet actief geregistreerd');
  if(order?.repo!==project.repo||canonical(order?.test)!==canonical(project.test))throw new Blocked('Werkorder wijkt af van de projectregistratie');
  return project;
}
function checkPayload(step,payload,chain,{now,trust,registry}){
  const at=name=>payloadOf(chain,name);
  if(step==='backlog'&&!payload.item?.id)throw new Blocked('Backlog-item ontbreekt');
  if(step==='go'){const r=checkGo(payload,at('backlog').item,now,trust);if(!r.ok)throw new Blocked('GO ongeldig: '+r.reason);}
  if(step==='werkorder'){
    const r=checkGo(at('go'),at('backlog').item,now,trust);if(!r.ok)throw new Blocked('GO niet meer geldig: '+r.reason);
    if(payload.workOrder?.goFingerprint!==at('go').fingerprint)throw new Blocked('Werkorder hoort niet bij dit GO');
    checkWorkOrder(payload.workOrder,chain,registry);
  }
  if(step==='gebouwd'&&(!SHA.test(payload.sha||'')||payload.branch!==at('werkorder').workOrder.branch||payload.sha===at('werkorder').workOrder.baseSha))throw new Blocked('Bouwresultaat: nieuwe SHA op de branch uit de werkorder vereist');
  if(SIGNED[step]&&step!=='go'){
    const r=checkSigned(step,payload,chain,trust);if(!r.ok)throw new Blocked(`${step}: ${r.reason}`);
    if((step==='kwaliteit'||step==='review')&&payload.verdict!=='GO')throw new Blocked(`Oordeel is ${String(payload.verdict).slice(0,20)}; keten blijft staan tot er een nieuwe bouw is`);
  }
  if(step==='kwaliteit'){
    const project=checkWorkOrder(at('werkorder').workOrder,chain,registry),results=Array.isArray(payload.results)?payload.results:[];
    if(overall(results)!=='GO')throw new Blocked('Kwaliteit: testresultaten geven geen GO');
    const missing=project.test.filter(command=>!results.some(r=>r.command===command));
    if(missing.length)throw new Blocked('Kwaliteit: verplicht testcommando niet uitgevoerd: '+missing[0]);
  }
}
class Chain{
  constructor({dir,clock=()=>Date.now(),trust=NO_TRUST,registry=loadRegistry()}){this.file=path.join(path.resolve(dir),'chains.json');this.clock=clock;this.trust=trust;this.registry=registry;}
  load(){return loadState(this.file,{clock:this.clock,shape:{chains:map()}}).data;}
  #transaction(fn){return withLock(this.file+'.lock',()=>{const d=this.load(),out=fn(d);writeJsonAtomic(this.file,d);return out;});}
  handoff(chainId,step,actor,payload){
    const index=STEPS.findIndex(s=>s[0]===step);
    if(index<0)throw Error('Onbekende stap');
    if(STEPS[index][1]!==actor)throw new Blocked(`Stap ${step} is niet van ${String(actor).slice(0,20)}`);
    return this.#transaction(data=>{
      const chain=data.chains[chainId]||={id:chainId,handoffs:[]};
      if(!verify(chain,this.trust))throw new Blocked('Keten is aangepast; niet verder gebouwd');
      if(chain.closed)throw new Blocked('Keten is gesloten door de eigenaar');
      // Een verlopen GO mag vernieuwd worden zolang er niets is gebouwd; het oude blijft ongeldig.
      const old=step==='go'?payloadOf(chain,'go'):null;
      if(old&&old.signature!==payload?.signature&&!payloadOf(chain,'gebouwd')&&!(Date.parse(old.expiresAt)>this.clock())){
        chain.voided=[...(chain.voided||[]),old.signature];
        chain.superseded=[...(chain.superseded||[]),...chain.handoffs.slice(2)];
        chain.handoffs=chain.handoffs.slice(0,2);
      }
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
      checkPayload(step,payload,chain,{now:this.clock(),trust:this.trust,registry:this.registry});
      // Eén GO is goed voor één keten.
      if(step==='go'&&Object.values(data.chains).some(c=>c.voided?.includes(payload.signature)||(c.id!==chainId&&c.handoffs.some(h=>h.step==='go'&&h.payload.signature===payload.signature))))throw new Blocked('Dit GO is al gebruikt');
      const body={step,actor,at:new Date(this.clock()).toISOString(),payload,prev:chain.handoffs.at(-1)?.hash||''};
      const record={...body,hash:hash(body)};
      chain.handoffs.push(record);
      return record;
    });
  }
  has(chainId,step){
    const chain=this.load().chains[chainId];
    return Object.prototype.hasOwnProperty.call(this.load().chains,chainId)&&(!step||chain.handoffs.some(h=>h.step===step));
  }
  // Besluit van de eigenaar over een lopende opdracht: afwijzen, afronden of uitstellen sluit de keten,
  // 'open' heropent haar. Geeft false bij een besluit dat al verwerkt of achterhaald is.
  decide(chainId,decision){
    return this.#transaction(data=>{
      const chain=data.chains[chainId],item=chain&&payloadOf(chain,'backlog')?.item;
      if(!item)throw new Blocked('Onbekende keten');
      if(!['afgewezen','afgerond','uitgesteld','open'].includes(decision?.choice))throw new Blocked('Onbekend besluit');
      const signed=verifyStatement(decision,{type:'besluit',role:'eigenaar'},this.trust);
      if(!signed.ok||decision.itemId!==item.id||decision.fingerprint!==fingerprint(scope(item)))throw new Blocked('Besluit niet geldig voor dit item');
      const at=Date.parse(decision.at);
      if(!Number.isFinite(at)||(chain.decidedAt&&at<=Date.parse(chain.decidedAt)))return false;
      chain.decidedAt=decision.at;
      if(decision.choice!=='open'){chain.closed=decision;return true;}
      if(!chain.closed)return true;
      delete chain.closed;
      // Na heropenen is een nieuw GO nodig; het eerdere blijft ongeldig.
      const go=payloadOf(chain,'go');
      if(go)chain.voided=[...(chain.voided||[]),go.signature];
      chain.superseded=[...(chain.superseded||[]),...chain.handoffs.slice(2)];
      chain.handoffs=chain.handoffs.slice(0,2);
      return true;
    });
  }
  // Werk dat klaarstaat voor de bouwer: alleen intacte ketens waarvan het GO nu nog geldt.
  // De bestaande starter haalt dit op; hier wordt niets gestart.
  outbox(){
    const stillAllowed=c=>{
      // Ook nu moet het project nog actief zijn met dezelfde repository en tests.
      try{return !checkWorkOrder(payloadOf(c,'werkorder').workOrder,c,this.registry).onHold;}catch(e){if(e.name==='Blocked')return false;throw e;}
    };
    return Object.values(this.load().chains).filter(c=>!c.closed&&STEPS[c.handoffs.length]?.[0]==='gebouwd'&&verify(c,this.trust)
      &&checkGo(payloadOf(c,'go'),payloadOf(c,'backlog').item,this.clock(),this.trust).ok&&stillAllowed(c))
      .map(c=>({chainId:c.id,...payloadOf(c,'werkorder').workOrder}));
  }
  overview(){
    return Object.values(this.load().chains).map(c=>{
      const next=c.closed?null:STEPS[c.handoffs.length];
      const go=payloadOf(c,'go');
      return {id:c.id,goExpired:Boolean(go&&!c.closed&&!payloadOf(c,'gebouwd')&&!(Date.parse(go.expiresAt)>this.clock())),closed:c.closed?.choice||null,item:payloadOf(c,'backlog')?.item||null,intact:verify(c,this.trust),done:c.handoffs.map(h=>h.step),next:next?.[0]||null,waitingFor:next?.[1]||null,needsOwner:next?.[1]==='eigenaar'};
    });
  }
}
// De hashketen ziet slordig aanpassen; de handtekeningen blijven gelden als iemand alle hashes herberekent.
function verify(chain,trust){
  let prev='';
  return chain.handoffs.every(h=>{const {hash:value,...body}=h;const ok=body.prev===prev&&hash(body)===value&&checkSigned(h.step,h.payload,chain,trust).ok;prev=value;return ok;});
}
// Voor de bestaande starter: alleen platformopdrachten met geldig GO, en alleen als er geen regulier werk wacht.
// Deze functie start niets en kent geen tijdstip.
function eligibleOrders({orders=[],regularQueued},now,trust=NO_TRUST){
  if(regularQueued!==0)return [];
  return orders.filter(o=>o?.item?.project==='platform'&&checkGo(o.go,o.item,now,trust).ok).map(o=>o.item.id);
}
module.exports={Chain,STEPS,eligibleOrders,verify};
