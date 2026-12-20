'use strict';
// Shared Agent Core: approval engine. Een goedkeuring registreert alleen een beslissing; ze voert nooit iets uit.
const crypto=require('node:crypto');
const CHOICES=Object.freeze(['approved','rejected','later']);
// Vingerafdruk van de inhoud waarover beslist wordt; 'vervangen door' hoort daar niet bij.
const versionOf=({supersededBy,...content})=>crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0,16);
function reviewState(decision,approvals,now){
  const mine=approvals.filter(x=>x.id===decision.id);
  const final=mine.find(x=>x.choice!=='later');
  if(final)return final.choice;
  if(decision.supersededBy)return 'superseded';
  if(decision.expiresAt&&Date.parse(decision.expiresAt)<=now)return 'expired';
  return mine.length?'later':'open';
}
// data = {decisions:[], approvals:[]}
function review(data,id,choice,now,{version=null}={}){
  if(!CHOICES.includes(choice))throw Error('Invalid choice');
  const decision=data.decisions.find(x=>x.id===id);
  if(!decision)throw Error('Decision not found');
  const current=versionOf(decision);
  if(version!==null&&version!==current)throw Error('Proposal changed');
  const mine=data.approvals.filter(x=>x.id===id),final=mine.find(x=>x.choice!=='later');
  // Dezelfde keuze nogmaals is geen nieuwe beslissing; een andere keuze na een definitieve wordt geweigerd.
  if(final&&final.choice===choice)return final;
  if(final)throw Error('Already reviewed');
  if(decision.supersededBy)throw Error('Decision superseded');
  if(decision.expiresAt&&Date.parse(decision.expiresAt)<=now)throw Error('Decision expired');
  if(choice==='later'&&mine.length)return mine.at(-1);
  const record={id,choice,at:new Date(now).toISOString(),version:current};
  data.approvals.push(record);
  return record;
}
module.exports={CHOICES,reviewState,review,versionOf};
