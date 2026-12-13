'use strict';
// Eenmalig de recorderhistorie inlezen (alleen GET). Vult uitsluitend lege kwartieren.
const {QUARTER}=require('./history.cjs');
const DAY=86400000;
const CHANNELS=['net','solar','charger','practice','house','price'];
function quarterValues(rows,from,to,convert){
  const points=rows.map(r=>({t:Date.parse(r.last_changed||r.last_updated||''),state:r.state})).filter(p=>Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);
  const out=[];let i=0,current=null;
  for(let t=Math.ceil(from/QUARTER)*QUARTER;t+QUARTER<=to;t+=QUARTER){
    while(i<points.length&&points[i].t<=t+QUARTER/2)current=points[i++];
    const value=current?convert(current.state):null;
    if(value!==null)out.push({t,value});
  }
  return out;
}
async function backfill({reader,history,config,states,finite,now,days}){
  const wanted=CHANNELS.map(channel=>({channel,id:config.entities[channel]})).filter(x=>x.id&&states[x.id]);
  if(!wanted.length||!days)return {status:'skipped'};
  let samples=0;
  for(let start=now-days*DAY;start<now;start+=DAY){
    const end=Math.min(now,start+DAY);
    const series=await reader.history(wanted.map(x=>x.id),start,end);
    for(const rows of series){
      const item=wanted.find(x=>x.id===rows[0]?.entity_id);
      if(!item)continue;
      const unit=String(states[item.id].attributes?.unit_of_measurement||'').toLowerCase();
      const convert=state=>{const n=finite(state);if(n===null)return null;return item.channel==='price'?n:unit==='kw'?n*1000:unit==='w'?n:null;};
      for(const q of quarterValues(rows,start,end,convert)){history.setQuarter(item.channel,q.t,q.value,{overwrite:false});samples++;}
    }
  }
  return {status:'done',samples,days};
}
module.exports={backfill,quarterValues};
