'use strict';
// Recorderhistorie inlezen (alleen GET): één keer, en opnieuw als er later een kanaal bij komt. Vult uitsluitend lege kwartieren.
const {QUARTER}=require('./history.cjs');
const DAY=86400000;
const CHANNELS=['net','solar','charger','practice','house','price'];
const stampOf=r=>Date.parse(r.last_changed||r.last_updated||'');
function near(sorted,t,range){
  let lo=0,hi=sorted.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(sorted[mid]<t-range)lo=mid+1;else hi=mid;}
  return lo<sorted.length&&sorted[lo]<=t+range;
}
// De recorder bewaart alleen wijzigingen. Een waarde geldt maxHoldMs als gemeten; daarna alleen als 'vastgehouden'
// zolang andere reeksen aantonen dat de recorder liep. Zonder dat bewijs is het een gat, tot een nieuwe meting.
function quarterValues(rows,from,to,convert,{maxHoldMs=1800000,heartbeats=[]}={}){
  const points=rows.map(r=>({t:stampOf(r),state:r.state})).filter(p=>Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);
  const out=[];let i=0,current=null,broken=false;
  for(let t=Math.ceil(from/QUARTER)*QUARTER;t+QUARTER<=to;t+=QUARTER){
    const middle=t+QUARTER/2;
    while(i<points.length&&points[i].t<=middle){current=points[i++];broken=false;}
    if(!current||broken)continue;
    const held=middle-current.t>maxHoldMs;
    if(held&&!near(heartbeats,middle,maxHoldMs)){broken=true;continue;}
    const value=convert(current.state);
    if(value!==null)out.push({t,value,held});
  }
  return out;
}
async function backfill({reader,history,config,states,finite,now,days}){
  const wanted=CHANNELS.map(channel=>({channel,id:config.entities[channel]})).filter(x=>x.id&&states[x.id]);
  if(!wanted.length||!days)return {status:'skipped'};
  let samples=0;
  // Vensters sluiten op een kwartiergrens aan; anders valt het kwartier op elke overgang in geen van beide vensters.
  for(let start=Math.ceil((now-days*DAY)/QUARTER)*QUARTER;start<now;start+=DAY){
    const end=Math.min(now,start+DAY);
    const series=await reader.history(wanted.map(x=>x.id),start,end);
    // De begintoestand die HA op het startmoment meegeeft, bewijst niet dat de recorder toen liep.
    const heartbeats=series.flat().map(stampOf).filter(t=>Number.isFinite(t)&&t!==start).sort((a,b)=>a-b);
    const maxHoldMs=(config.sensorMaxAgeMinutes||30)*60000;
    for(const rows of series){
      const item=wanted.find(x=>x.id===rows[0]?.entity_id);
      if(!item)continue;
      const unit=String(states[item.id].attributes?.unit_of_measurement||'').toLowerCase();
      const convert=state=>{const n=finite(state);if(n===null)return null;return item.channel==='price'?n:unit==='kw'?n*1000:unit==='w'?n:null;};
      // Ook een korte laadsessie tussen twee kwartierpunten telt als waargenomen laden, in elk kwartier dat zij raakt.
      if(item.channel==='charger'){
        const points=rows.map(r=>({t:stampOf(r),value:convert(r.state)})).filter(p=>Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);
        points.forEach((p,i)=>{if(p.value!==null)history.notePeakSpan(Math.max(p.t,start),points[i+1]?.t??end,p.value);});
      }
      for(const q of quarterValues(rows,start,end,convert,{maxHoldMs,heartbeats})){history.setQuarter(item.channel,q.t,q.value,{overwrite:false,origin:q.held?'recorder_held':'recorder'});samples++;}
    }
  }
  return {status:'done',samples,days,channels:wanted.map(x=>x.channel)};
}
module.exports={BACKFILL_CHANNELS:CHANNELS,backfill,quarterValues};
