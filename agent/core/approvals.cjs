'use strict';
// Shared Agent Core: approval engine. Een goedkeuring registreert alleen een beslissing; ze voert nooit iets uit.
const crypto=require('node:crypto');
const CHOICES=Object.freeze(['approved','rejected','later']);
// Vingerafdruk van de inhoud waarover beslist wordt; 'vervangen door' hoort daar niet bij.
const versionOf=({supersededBy,...content})=>crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0,16);
// De eerder gemaakte definitieve keuze, los van de vraag of het voorstel nog geldt.
const pastChoice=(decision,approvals)=>approvals.find(x=>x.id===decision.id&&x.choice!=='later')?.choice??null;
// De actuele stand: een vervangen of verlopen voorstel is dat, ook als het eerder is goedgekeurd.
function reviewState(decision,approvals,now){
  if(decision.supersededBy)return 'superseded';
  if(decision.expiresAt&&Date.parse(decision.expiresAt)<=now)return 'expired';
  return pastChoice(decision,approvals)??(approvals.some(x=>x.id===decision.id)?'later':'open');
}
// data = {decisions:[], approvals:[]}
function review(data,id,choice,now,{version=null}={}){
  if(!CHOICES.includes(choice))throw Error('Invalid choice');
  const decision=data.decisions.find(x=>x.id===id);
  if(!decision)throw Error('Decision not found');
  // Iedere weg (app, pagina, opdrachtregel) moet zeggen welke versie beoordeeld wordt.
  if(typeof version!=='string'||!version)throw Error('Proposal version required');
  const current=versionOf(decision);
  if(version!==current)throw Error('Proposal changed');
  const expired=decision.expiresAt&&Date.parse(decision.expiresAt)<=now;
  // 'validity' hoort bij het antwoord, niet bij de opgeslagen beslissing: een oude goedkeuring blijft geschiedenis.
  const answer=record=>({...record,validity:decision.supersededBy?'superseded':expired?'expired':'current'});
  const mine=data.approvals.filter(x=>x.id===id),final=mine.find(x=>x.choice!=='later');
  // Dezelfde keuze nogmaals is geen nieuwe beslissing; een andere keuze na een definitieve wordt geweigerd.
  if(final&&final.choice===choice)return answer(final);
  if(final)throw Error('Already reviewed');
  if(decision.supersededBy)throw Error('Decision superseded');
  if(expired)throw Error('Decision expired');
  if(choice==='later'&&mine.length)return answer(mine.at(-1));
  const record={id,choice,at:new Date(now).toISOString(),version:current};
  data.approvals.push(record);
  return answer(record);
}
module.exports={CHOICES,reviewState,pastChoice,review,versionOf};
