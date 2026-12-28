'use strict';
// Stroomverbruik van de server. "measured" komt uitsluitend van een echte meter (bijvoorbeeld een slimme stekker); "estimated" is een rekenmodel op processorbelasting. Ze worden nooit gemengd.
const {dateKey,localParts,zonedToUtc}=require('../energy/time.cjs');
const {fresh}=require('./inventory.cjs');
const HOUR=3600000,finite=Number.isFinite,sum=v=>v.reduce((a,b)=>a+b,0),round=(v,d=2)=>finite(v)?Math.round(v*10**d)/10**d:null;
const byHour=(rows,key)=>new Map((rows||[]).filter(r=>finite(r[key])).map(r=>[r.t,r[key]]));
function period(kwhByHour,price,inside,elapsed){
  const hours=[...kwhByHour].filter(([t])=>inside(t));if(!hours.length)return {kwh:null,eur:null,hours:0,coverage:0,priceCoverage:null};
  const priced=hours.filter(([t])=>price.has(t)),coverage=priced.length/hours.length;
  // Bij te veel ontbrekende prijzen is een bedrag misleidend: dan geen bedrag.
  return {kwh:round(sum(hours.map(([,v])=>v))),eur:coverage>=0.9?round(sum(priced.map(([t,v])=>v*price.get(t)))):null,hours:hours.length,coverage:elapsed>0?Math.floor(Math.min(1,hours.length/elapsed)*100)/100:1,priceCoverage:round(coverage)};
}
// coverage = welk deel van de verstreken uren gemeten is; een meter die halverwege de maand begint geeft geen volledige maand.
const summary=(hours,price,now)=>{const p=localParts(now),today=dateKey(now),month=today.slice(0,7),since=(d)=>Math.floor((now-zonedToUtc(p.year,p.month,d,0,0))/HOUR);
  return {today:period(hours,price,t=>dateKey(t)===today,since(p.day)),month:period(hours,price,t=>dateKey(t).startsWith(month),since(1))};};
// Verband tussen processorbelasting en gemeten vermogen (kleinste kwadraten op uurgemiddelden).
function relation(cpu,watts){
  const pairs=[...watts].filter(([t])=>cpu.has(t)).map(([t,w])=>[cpu.get(t),w]);
  if(pairs.length<72)return {available:false,reason:`te weinig gezamenlijke uren (${pairs.length} van 72)`};
  const mx=sum(pairs.map(p=>p[0]))/pairs.length,my=sum(pairs.map(p=>p[1]))/pairs.length;
  const xx=sum(pairs.map(p=>(p[0]-mx)**2)),xy=sum(pairs.map(p=>(p[0]-mx)*(p[1]-my))),yy=sum(pairs.map(p=>(p[1]-my)**2));
  if(!xx||!yy)return {available:false,reason:'belasting of vermogen verandert niet'};
  const slope=xy/xx,r2=xy*xy/(xx*yy);
  if(slope<=0||r2<0.3)return {available:false,reason:`geen betrouwbaar verband (R² ${round(r2)})`};
  return {available:true,idleW:round(my-slope*mx,1),wattPerPercent:round(slope,2),r2:round(r2),hours:pairs.length};
}
function energyReport({now,power,rows={},model={},hostCpuNow=null,aiGuests=[],guests=[],hostMemoryMib=null,priceNow=null,meterSet=false}){
  const price=byHour(rows.price,'mean'),cpu=byHour(rows.cpu,'mean'),watts=byHour(rows.power,'mean'),change=byHour(rows.energy,'change');
  // Zonder kWh-teller is het uurgemiddelde vermogen ook een meting: 1 uur x gemiddeld W.
  const measuredHours=change.size?change:new Map([...watts].map(([t,w])=>[t,w/1000]));
  const hasMeter=measuredHours.size>0||finite(power);
  const measured=hasMeter?{available:true,nowW:finite(power)?round(power,1):null,source:change.size?'kWh-teller':'gemeten vermogen',...summary(measuredHours,price,now)}:{available:false,reason:meterSet?'de meter meldt niet en er zijn geen aantoonbaar gemeten uren':'geen vermogens- of energiemeter ingesteld'};
  const known=finite(model.idleW)&&finite(model.maxW)&&model.maxW>=model.idleW&&model.idleW>0;
  const at=c=>model.idleW+Math.min(100,Math.max(0,c))/100*(model.maxW-model.idleW);
  const estimated=known?{available:true,method:`${model.idleW} W in rust tot ${model.maxW} W bij volle belasting (ingevuld, niet gemeten)`,nowW:finite(hostCpuNow)?round(at(hostCpuNow),1):null,...summary(new Map([...cpu].map(([t,c])=>[t,at(c)/1000])),price,now)}
    :{available:false,reason:'geen rust- en maximumvermogen ingevuld'};
  const link=hasMeter?relation(cpu,watts):{available:false,reason:'geen gemeten uren'};
  // Aandeel van het AI-platform: altijd een verdeling, dus altijd een schatting. Rustverbruik naar toegewezen geheugen, extra verbruik naar processorgebruik.
  let share={available:false,reason:'vereist een gemeten verband tussen belasting en vermogen'};
  if(link.available&&finite(hostCpuNow)&&hostMemoryMib){
    const on=guests.filter(g=>g.running),complete=on.every(g=>finite(g.memoryTotalMib)&&finite(fresh(g.cpuOfHost))),mem=sum(on.map(g=>g.memoryTotalMib)),mine=on.filter(g=>aiGuests.includes(g.id));
    if(!complete)share={available:false,reason:'niet van elke draaiende VM is er een verse meting'};
    else if(mem>0){const base=link.idleW*sum(mine.map(g=>g.memoryTotalMib))/mem,extra=link.wattPerPercent*sum(mine.map(g=>fresh(g.cpuOfHost))),all=link.idleW+link.wattPerPercent*hostCpuNow;
      share={available:true,estimate:true,nowW:round(base+extra,1),percent:round(Math.min(100,(base+extra)/all*100),0),method:'rustverbruik naar toegewezen geheugen, extra verbruik naar processorgebruik'};}
  }
  // Een Codex-review mag hooguit reviewCpuPercent van de server gebruiken; meer kan hij niet kosten. Cloudbouw draait niet op deze server.
  const orders={cloudBuildEur:0,cloudBuildNote:'Cloudbouw draait niet op deze server en gebruikt hier geen stroom van betekenis.',
    reviewHourMaxEur:link.available&&finite(priceNow)&&finite(model.reviewCpuPercent)?round(link.wattPerPercent*model.reviewCpuPercent/1000*priceNow,3):null,
    note:'Bovengrens per uur review; werkelijke kosten per opdracht zijn niet betrouwbaar toe te rekenen.'};
  return {measured,estimated,relation:link,aiShare:share,orders};
}
module.exports={energyReport,relation,HOUR};
