'use strict';
// Onthoudt per meter wanneer hij aantoonbaar meldde. Home Assistant laat uren zonder waarde weg, maar trekt de laatste waarde wel door tot het einde van het uur en bij een meter die stilvalt.
// Een uur telt daarom alleen mee als het buiten elke waargenomen uitval valt, ook nadat de meter weer werkt.
const HOUR=3600000,SILENT=2*HOUR,KEEP=40*24*HOUR;
function observeMeters(memory,meters,now){
  const next={};
  for(const [id,m] of Object.entries(meters)){
    const old=memory[id]||{seen:null,open:null,gaps:[]},gaps=old.gaps.filter(([,to])=>to>now-KEEP),at=Date.parse(m.at||''),known=m.quality!=='unknown'&&Number.isFinite(at);
    let {seen,open}=old;
    if(m.quality==='measured'){
      // Twee uitvallen met minder dan een uur ertussen laten geen heel geldig uur over: samenvoegen.
      if(open!==null){const last=gaps.at(-1);if(last&&open-last[1]<HOUR)last[1]=Math.max(last[1],at);else gaps.push([open,at]);}
      open=null;seen=at;
    }else{
      if(known)seen=Math.max(seen??at,at);
      // Een korte stilte kan bij een gelijkblijvende waarde horen; onbereikbaar of langer dan twee uur stil is uitval.
      if(open===null&&seen!==null&&(!known||now-seen>SILENT))open=seen;
    }
    if(seen!==null)next[id]={seen,open,gaps};
  }
  return next;
}
// Nooit gezien en nu onbereikbaar: geen enkel uur is aantoonbaar. Anders: tot de laatste melding, zonder de uitval.
function provenRows(rows,entry,m){
  if(!entry)return [];
  const end=m.quality==='measured'?Infinity:entry.open??entry.seen;
  return (rows||[]).filter(r=>r.t+HOUR<=end&&entry.gaps.every(([from,to])=>r.t+HOUR<=from||r.t>=to));
}
const isMeter=v=>v!==null&&typeof v==='object'&&Number.isFinite(v.seen)&&(v.open===null||Number.isFinite(v.open))&&Array.isArray(v.gaps)&&v.gaps.every(g=>Array.isArray(g)&&g.length===2&&g.every(Number.isFinite)&&g[0]<=g[1]);
module.exports={observeMeters,provenRows,isMeter};
