'use strict';
// Family Agent (niveau 3): signaleert, wijzigt niets. Accepteert uitsluitend fictieve gegevens zolang
// er geen aparte toestemming en alleen-lezen koppeling is. Veldnamen volgen de Familie Planner.
const {Blocked}=require('../runtime.cjs');
const {clean}=require('../../product/report.cjs');
const DAY=86400000;
const day=s=>/^\d{4}-\d{2}-\d{2}/.test(s||'')?Date.parse(s.slice(0,10)+'T00:00:00Z'):NaN;
const todayIn=(now,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
// Familie Planner bewaart maand en dag (GET /api/occasions); een volledige datum mag ook.
function monthDay(b){
  if(Number.isInteger(b?.month)&&Number.isInteger(b?.day))return b.month>=1&&b.month<=12&&b.day>=1&&b.day<=31?[b.month,b.day]:null;
  return Number.isFinite(day(b?.date))?b.date.slice(5,10).split('-').map(Number):null;
}
function nextBirthday(date,today){
  const [m,d]=Array.isArray(date)?date:date.split('-').slice(1).map(Number),year=Number(today.slice(0,4));
  for(const y of [year,year+1]){
    // 29 februari valt in een gewoon jaar op 28 februari.
    const leap=new Date(Date.UTC(y,1,29)).getUTCMonth()===1;
    const t=Date.UTC(y,m-1,m===2&&d===29&&!leap?28:d);
    if(t>=day(today))return t;
  }
  return null;
}
// Zeven dagen op een rij, om te lezen; er wordt niets ingepland of aangepast.
function weekOverview({events,tasks,birthdays,meals},today,timeZone){
  const clock=new Intl.DateTimeFormat('nl-NL',{timeZone,hour:'2-digit',minute:'2-digit'});
  return Array.from({length:7},(_,i)=>{
    const t=day(today)+i*DAY,date=new Date(t).toISOString().slice(0,10);
    // Een afspraak over meer dagen staat op elke dag; een eindtijd om middernacht telt de volgende dag niet mee.
    const starts=e=>Number.isFinite(e?.start_utc)?todayIn(e.start_utc,timeZone):'';
    const on=e=>{const from=starts(e);return from!==''&&from<=date&&(from===date||(e.end_utc>e.start_utc&&todayIn(e.end_utc-1,timeZone)>=date));};
    return {date,
      events:events.filter(on).sort((a,b)=>a.start_utc-b.start_utc).slice(0,20)
        .map(e=>({title:clean(e.title,60),time:e.all_day||starts(e)!==date?null:clock.format(e.start_utc)})),
      tasks:tasks.filter(x=>!x.done&&x.due_date===date).slice(0,20).map(x=>clean(x.title,60)),
      birthdays:birthdays.filter(b=>{const md=monthDay(b);return md&&nextBirthday(md,date)===t;}).map(b=>clean(b.title||'verjaardag',60)),
      dinner:clean(meals.find(m=>m.date===date&&m.slot==='avondeten')?.title||'',60)||null};
  });
}
function run(input,{memory,now}){
  if(input.dataClass!=='fictief')throw new Blocked('Alleen fictieve gegevens; voor echte gezinsgegevens is aparte toestemming nodig');
  const {events=[],pantry=[],meals=[],timeZone='Europe/Amsterdam'}=input;
  // GET /api/tasks nest deeltaken; momenten van een ander soort zijn geen verjaardag.
  const tasks=(input.tasks||[]).flatMap(t=>[t,...(t?.subtasks||[])]);
  const birthdays=(input.birthdays||input.occasions||[]).filter(b=>!b?.kind||b.kind==='birthday');
  const today=todayIn(now,timeZone),feedback=memory.feedback||{},signals=[],invalid=[];
  const add=(kind,refs,text)=>{const id=`${kind}:${[...refs].sort().join('+')}`;if(feedback[id]!=='rejected')signals.push({id,kind,refs,text});};
  // Veldnamen van GET /api/events: member_ids, en per herhaling een eigen 'occ' bij hetzelfde id.
  const timed=events.filter(e=>{
    if(e?.all_day)return false;
    const ok=Number.isFinite(e?.start_utc)&&Number.isFinite(e?.end_utc)&&e.end_utc>=e.start_utc&&Array.isArray(e.member_ids);
    if(!ok)invalid.push(String(e?.id??'?'));
    return ok;
  }).filter(e=>e.end_utc>now).sort((a,b)=>a.start_utc-b.start_utc).slice(0,500);
  const ref=e=>e.recurring?`${e.id}@${e.occ}`:e.id;
  for(let i=0;i<timed.length;i++)for(let j=i+1;j<timed.length;j++){
    const a=timed[i],b=timed[j];
    if(b.start_utc-((b.travel_minutes||0)*60000)>=a.end_utc&&b.start_utc-a.end_utc>12*3600000)break;
    if(!a.member_ids.some(m=>b.member_ids.includes(m)))continue;
    if(b.start_utc<a.end_utc)add('overlap',[ref(a),ref(b)],'Twee afspraken vallen samen');
    else if(b.travel_minutes>0&&b.start_utc-b.travel_minutes*60000<a.end_utc)add('reistijd',[ref(a),ref(b)],'Te weinig reistijd tussen twee afspraken');
  }
  for(const t of tasks){
    if(!t||t.done)continue;
    if(Number.isFinite(day(t.due_date))&&day(t.due_date)<day(today))add('taak_verlopen',[t.id],'Taak is over de datum');
    if(!t.assignee_id&&!t.shared)add('taak_zonder_eigenaar',[t.id],'Taak heeft geen eigenaar');
  }
  for(const p of pantry){
    if(Number.isFinite(p?.min_quantity)&&p.quantity<=p.min_quantity)add('voorraad_laag',[p.id],`${clean(p.name,40)} op of onder het minimum`);
    const best=day(p?.best_before);
    if(Number.isFinite(best)&&p.quantity>0&&best-day(today)<=3*DAY)add('houdbaarheid',[p.id],`${clean(p.name,40)} verloopt of is verlopen`);
  }
  for(const b of birthdays){
    const md=monthDay(b);
    if(!md){invalid.push(String(b?.id??'?'));continue;}
    const next=nextBirthday(md,today),days=next===null?null:Math.round((next-day(today))/DAY);
    if(days!==null&&days<=14)add('verjaardag',[b.id],`Verjaardag over ${days} dag(en)`);
  }
  return {signals,invalid,checkedOn:today,week:weekOverview({events,tasks,birthdays,meals},today,timeZone)};
}
module.exports={id:'family',version:'0.3.0',run,nextBirthday};
