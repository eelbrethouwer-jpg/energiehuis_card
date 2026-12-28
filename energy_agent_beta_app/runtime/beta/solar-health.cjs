'use strict';
// Gezondheidscheck zonnepanelen (alleen lezen): vergelijkt de beste (zonnigste) dagen van de laatste weken met dezelfde datums in eerdere jaren, uit de uurstatistieken van het PV-vermogen.
// Er is geen weerbron: "zonnig" is daarom de gemiddelde opbrengst van de beste dagen in een blok van drie weken, zodat een bewolkte week niets verandert. Een daling telt pas als
// TWEE opeenvolgende blokken lager zijn en niet door één week te verklaren zijn (zie persists): zonnige dagen vallen niet elk jaar op dezelfde datums,
// en een bewolkte week, ook op de blokgrens, mag geen melding geven. Beoordeeld worden altijd de laatste zes weken, ook in de winter; ontbreken daarvoor metingen, dan is er geen actuele beoordeling. Ontbrekende uren tellen nooit als nul.
const HOUR=3600e3,DAY=24*HOUR;
const BLOCK_DAYS=21,MIN_DAYS=14,BEST_DAYS=3,DROP_PCT=15,YEARS=5,WEEK_DAYS=7;
// Vast venster rond de zonnemiddag in UTC (onafhankelijk van zomertijd). Een dag telt alleen als al deze uren gemeten zijn.
const HOURS=Object.freeze([8,9,10,11,12,13,14]);
const FACTOR=Object.freeze({W:0.001,kW:1});
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Date.parse(v);
const date=t=>new Date(t).toISOString().slice(0,10);
// rows: [{t, kw}] per uur. Uitkomst: dag (UTC) → kWh in het venster, alleen volledige dagen.
function dailyYield(rows){
  const days=new Map();
  for(const {t,kw} of rows){const d=new Date(t),h=d.getUTCHours();if(!HOURS.includes(h)||!Number.isFinite(kw))continue;const key=date(t);if(!days.has(key))days.set(key,new Map());days.get(key).set(h,Math.max(0,kw));}
  return new Map([...days].filter(([,v])=>v.size===HOURS.length).map(([k,v])=>[k,[...v.values()].reduce((a,b)=>a+b,0)]));
}
const shift=(t,years)=>{const d=new Date(t);return Date.UTC(d.getUTCFullYear()-years,d.getUTCMonth(),d.getUTCDate());};
// Einde (exclusief) van de beoordeelde periode: vandaag telt nog niet mee.
const periodEnd=now=>Math.floor(now/DAY)*DAY;
// Begin van de historie die nodig is: het oudste referentieblok.
const historyStart=now=>shift(periodEnd(now)-2*BLOCK_DAYS*DAY,YEARS);
// skip: [van, tot) die niet meetelt; min: minimaal aantal gemeten dagen.
function best(days,from,to,skip=null,min=MIN_DAYS){
  const values=[];for(let t=from;t<to;t+=DAY){if(skip&&t>=skip[0]&&t<skip[1])continue;const v=days.get(date(t));if(v!==undefined)values.push(v);}
  if(values.length<min)return {days:values.length,kwh:null};
  return {days:values.length,kwh:values.sort((a,b)=>b-a).slice(0,BEST_DAYS).reduce((a,b)=>a+b,0)/BEST_DAYS};
}
const median=list=>{const s=[...list].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const r1=x=>Math.round(x*10)/10,nl=x=>String(x).replace('.',',');
// Beste dagen van een blok zonder de eigen zonnigste week: de aaneengesloten week waarvan het weglaten de uitkomst het meest verlaagt.
function withoutSunniestWeek(days,from,to){
  const values=[];
  for(let t=from;t+WEEK_DAYS*DAY<=to;t+=DAY){const v=best(days,from,to,[t,t+WEEK_DAYS*DAY],BEST_DAYS).kwh;if(v!==null)values.push(v);}
  return values.length?Math.min(...values):null;
}
// Gemiddelde van de middelste helft van de dagen: het gewone niveau, ongevoelig voor een paar heel zonnige of sombere dagen.
function typical(days,from,to,skip){
  const values=[];for(let t=from;t<to;t+=DAY){if(t>=skip[0]&&t<skip[1])continue;const v=days.get(date(t));if(v!==undefined)values.push(v);}
  if(values.length<BEST_DAYS)return null;
  const trim=Math.floor(values.length/4),middle=values.sort((a,b)=>a-b).slice(trim,values.length-trim);
  return middle.reduce((a,b)=>a+b,0)/middle.length;
}
const isLow=(current,refs)=>{const known=refs.filter(v=>v!==null&&v>0);return current!==null&&known.length>0&&r1((current/median(known)-1)*100)<=-DROP_PCT;};
// Kan één aaneengesloten week het verschil verklaren? Elke week (ook over de blokgrens) wordt om de beurt in álle jaren op dezelfde datums weggelaten; de maat moet dan in beide blokken laag blijven.
function survivesAnyWeek(days,periods,measure){
  const first=periods[0].from,last=periods[periods.length-1].to;
  for(let start=first;start+WEEK_DAYS*DAY<=last;start+=DAY){
    const week=[start,start+WEEK_DAYS*DAY];
    if(!periods.every(({from,to,years})=>isLow(measure(days,from,to,week),years.map(k=>measure(days,shift(from,k),shift(to,k),week.map(t=>shift(t,k)))))))return false;
  }
  return true;
}
// Zijn zonnige, gewone en sombere dagen allemaal evenveel lager? Dit vergelijkt per jaar de gesorteerde dagen, los van de datum, zodat verschoven zonnige dagen
// niets verbergen. Een bewolkte week maakt alleen enkele dagen somber en laat de rest van de verdeling staan.
const LEVELS=Object.freeze([0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9]);
function levels(days,from,to){
  const values=[];for(let t=from;t<to;t+=DAY){const v=days.get(date(t));if(v!==undefined)values.push(v);}
  values.sort((a,b)=>a-b);
  return LEVELS.map(q=>values.length<MIN_DAYS?null:values[Math.round(q*(values.length-1))]);
}
function lowAtEveryLevel(days,{from,to,years}){
  const current=levels(days,from,to),refs=years.map(k=>levels(days,shift(from,k),shift(to,k)));
  return current.every((v,i)=>isLow(v,refs.map(r=>r[i])));
}
// Een daling is blijvend als de hele verdeling van dagen in beide blokken lager ligt, of als ook het gewone niveau lager is, of als de beste dagen laag blijven zonder de eigen zonnigste week van elk jaar (bijvoorbeeld een begrensde omvormer).
// De laatste twee wegen moeten het weglaten van één willekeurige week doorstaan.
function persists(days,periods){
  if(periods.every(period=>lowAtEveryLevel(days,period)))return true;
  if(survivesAnyWeek(days,periods,typical))return true;
  const bestDays=(d,from,to,skip)=>best(d,from,to,skip,BEST_DAYS).kwh;
  return periods.every(({from,to,years})=>isLow(withoutSunniestWeek(days,from,to),years.map(k=>withoutSunniestWeek(days,shift(from,k),shift(to,k)))))
    &&survivesAnyWeek(days,periods,bestDays);
}
function assess(days,now){
  const end=periodEnd(now),blocks=[],periods=[];
  const base={at:new Date(now).toISOString(),from:date(end-2*BLOCK_DAYS*DAY),to:date(end-DAY),blocks};
  for(const i of [1,0]){
    const to=end-i*BLOCK_DAYS*DAY,from=to-BLOCK_DAYS*DAY,current=best(days,from,to);
    const refs=[];for(let k=1;k<=YEARS;k++){const r=best(days,shift(from,k),shift(to,k));if(r.kwh!==null&&r.kwh>0)refs.push({year:new Date(from).getUTCFullYear()-k,kwh:r.kwh});}
    if(current.kwh===null)return {...base,status:'insufficient',reason:`te weinig volledig gemeten dagen tussen ${date(from)} en ${date(to-DAY)} (${current.days}, minimaal ${MIN_DAYS})`};
    if(!refs.length)return {...base,status:'insufficient',reason:`nog geen eerder jaar met minstens ${MIN_DAYS} gemeten dagen in dezelfde periode (${date(from).slice(5)} t/m ${date(to-DAY).slice(5)})`};
    const reference=median(refs.map(r=>r.kwh));
    periods.push({from,to,years:refs.map(r=>new Date(from).getUTCFullYear()-r.year)});
    blocks.push({from:date(from),to:date(to-DAY),days:current.days,bestKwh:r1(current.kwh),referenceKwh:r1(reference),years:refs.map(r=>r.year),diffPct:r1((current.kwh/reference-1)*100)});
  }
  const low=blocks.filter(b=>b.diffPct<=-DROP_PCT),dropPct=r1(-(blocks[0].diffPct+blocks[1].diffPct)/2);
  const span=`${base.from} t/m ${base.to}`;
  if(low.length===2&&!persists(days,periods))return {...base,status:'ok',text:`De zonnigste dagen liggen lager, maar dat kan door één week weer komen (${span}); dat is nog geen blijvende daling.`};
  // Oktober t/m maart: lage zon en sneeuw maken de uitkomst minder zeker.
  const month=new Date(end-DAY).getUTCMonth(),caveat=month>=9||month<=2?' In de herfst en winter is dit minder zeker: sneeuw of een lange sombere periode kan hetzelfde beeld geven.':'';
  if(low.length===2)return {...base,status:'drop',dropPct,text:`De zonnepanelen leveren op zonnige dagen ongeveer ${nl(dropPct)}% minder dan in dezelfde periode in eerdere jaren (${span}). Controleer op vuil, nieuwe schaduw, een uitgevallen streng of een begrensde omvormer.${caveat}`};
  return {...base,status:'ok',text:low.length?`Eén van de twee periodes ligt ${DROP_PCT}% of meer lager (${span}); dat is nog geen blijvende daling.`:`Geen blijvende daling op zonnige dagen (${span}).`};
}
async function readSolarHealth({socket,entity,now}){
  const stop=reason=>({at:new Date(now).toISOString(),status:'insufficient',reason,entity:entity||null,blocks:[]});
  if(!entity)return stop('geen zonnesensor ingesteld');
  const meta=((await socket.request('recorder/list_statistic_ids',{}))||[]).find(x=>x.statistic_id===entity);
  if(!meta)return stop('geen langetermijnstatistiek voor '+entity);
  const unit=meta.statistics_unit_of_measurement,factor=FACTOR[unit];
  if(!factor)return stop(`eenheid van ${entity} is ${unit||'onbekend'}; verwacht W of kW`);
  const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(historyStart(now)).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[entity],period:'hour',types:['mean']});
  const rows=(res?.[entity]||[]).filter(r=>typeof r.mean==='number').map(r=>({t:ms(r.start),kw:r.mean*factor})).filter(r=>Number.isFinite(r.t));
  return {...assess(dailyYield(rows),now),entity};
}
module.exports={dailyYield,assess,readSolarHealth,BLOCK_DAYS,DROP_PCT};
