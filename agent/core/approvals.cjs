'use strict';
// Shared Agent Core: approval engine. Een goedkeuring registreert alleen een beslissing; ze voert nooit iets uit.
const CHOICES=Object.freeze(['approved','rejected','later']);
function reviewState(decision,approvals,now){
  const mine=approvals.filter(x=>x.id===decision.id);
  const final=mine.find(x=>x.choice!=='later');
  if(final)return final.choice;
  if(decision.expiresAt&&Date.parse(decision.expiresAt)<=now)return 'expired';
  return mine.length?'later':'open';
}
// data = {decisions:[], approvals:[]}
function review(data,id,choice,now){
  if(!CHOICES.includes(choice))throw Error('Invalid choice');
  const decision=data.decisions.find(x=>x.id===id);
  if(!decision)throw Error('Decision not found');
  if(decision.expiresAt&&Date.parse(decision.expiresAt)<=now)throw Error('Decision expired');
  if(data.approvals.some(x=>x.id===id&&x.choice!=='later'))throw Error('Already reviewed');
  const record={id,choice,at:new Date(now).toISOString()};
  data.approvals.push(record);
  return record;
}
module.exports={CHOICES,reviewState,review};
