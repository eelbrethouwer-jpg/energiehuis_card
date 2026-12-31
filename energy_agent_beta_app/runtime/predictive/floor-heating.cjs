'use strict';
// Elektrische vloerverwarming: temperatuur tegenover stroomverbruik voor badkamer en praktijk. Zuivere functies: geen netwerk, geen opslag, geen bediening.
// Alle reeksen zijn Map(start van 5 minuten → gemiddelde). Een ontbrekende meting blijft ontbreken en wordt nooit 0.
// Badkamer: geen eigen meter. Een cyclus is een temperatuurstijging met kort daarvoor een vermogenssprong in het restvermogen. Vermogen en energie worden uit schone cycli geleerd; het blijft een schatting.
// Praktijk: eigen meter, ook voor andere apparaten. Verwarming wordt alleen apart genoemd als blokken van dezelfde grootte aantoonbaar met een temperatuurstijging samengaan; anders blijft het "praktijk totaal".
const {median}=require('./price-forecast.cjs');
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
const STEP=300e3,HOUR=3600e3,DAY=24*HOUR,KWH=STEP/HOUR/1000;          // KWH: van W over één stap naar kWh
const CFG=Object.freeze({
  minRiseC:0.25,aboveSetC:0.3,maxTempGap:3,                             // temperatuurstijging; niet beginnen ruim boven de instelling; hooguit 15 minuten gat
  searchBack:8,searchAhead:4,minBins:2,maxBins:7,around:3,               // zoekvenster rond het laagste punt en pulslengte, in stappen van 5 minuten
  minW:300,maxW:2500,levelShare:0.25,levelW:80,spreadShare:0.3,learnedShare:0.3,jumpShare:0.6,minClean:5,bandZ:1.64,
  edgeW:500,pairShare:0.15,clusterShare:0.08,minBlocks:5,risenShare:0.6,shareGap:0.25,maxUnmatched:0.2,riseWithin:12,
  minCoverage:0.9,detailDays:45,keepDays:400,hotAboveC:2,hotMinutes:120,
  similarSetC:0.3,similarOutdoorC:2.5,minSimilar:7,minPct:25,minKwh:0.4,noise:1.5,effectDays:14,effectPerSetting:5,effectGain:0.1});
const fin=v=>typeof v==='number'&&Number.isFinite(v),sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>sum(a)/a.length,r3=v=>fin(v)?Math.round(v*1000)/1000:null;
const known=a=>a.filter(fin),quantile=(a,q)=>{const s=[...a].sort((x,y)=>x-y),i=(s.length-1)*q,l=Math.floor(i);return s[l]+(s[Math.min(l+1,s.length-1)]-s[l])*(i-l);};
const dayStart=(now,back)=>{const p=localParts(now);return zonedToUtc(p.year,p.month,p.day-back,0,0);};
// Zonshoogte midden in Nederland, op een halve graad. Alleen om een omvormer die 's nachts zwijgt als 0 te mogen lezen; overdag blijft een ontbrekende zonmeting ontbreken.
function sunIsDown(t){
  const n=t/DAY-10957.5,rad=Math.PI/180,g=(357.528+0.9856003*n)*rad,l=(280.46+0.9856474*n+1.915*Math.sin(g)+0.02*Math.sin(2*g))*rad,e=23.439*rad;
  const dec=Math.asin(Math.sin(e)*Math.sin(l)),ra=Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l)),sidereal=(280.46062+360.98564737*n+5.2)*rad;
  return Math.sin(52.1*rad)*Math.sin(dec)+Math.cos(52.1*rad)*Math.cos(dec)*Math.cos(sidereal-ra)<Math.sin(-2*rad);
}
// Restvermogen = net (afname positief) + zon - laadpaal - praktijk, gelijk aan de huisberekening in lib.cjs. Ontbreekt één meting, dan is het restvermogen onbekend.
function restPower({net,solar,charger,practice}){
  const out=new Map();
  for(const [t,n] of net||[]){const s=solar?.get(t)??(sunIsDown(t+STEP/2)?0:undefined),c=charger?.get(t),p=practice?.get(t);if([n,s,c,p].every(fin))out.set(t,n+s-c-p);}
  return out;
}
const grid=(map,from,to)=>{const out=[];for(let t=from;t<to;t+=STEP){const v=map?.get(t);out.push(fin(v)?v:null);}return out;};
// Mediaan van drie naast elkaar liggende metingen: haalt losse uitschieters uit de ruisige temperatuur.
const smooth=a=>a.map((v,i)=>v===null?null:median(known([a[i-1],v,a[i+1]])));
// Stijgingen van dal naar top van minstens minRiseC. Bij een gat langer dan maxTempGap begint het zoeken opnieuw.
function rises(temp,cfg=CFG){
  const out=[],s=smooth(temp);let up=false,lo=null,hi=null,gap=0;
  const close=()=>{if(up)out.push({trough:lo,peak:hi});up=false;lo=hi=null;};
  s.forEach((v,i)=>{
    if(v===null){if(++gap>cfg.maxTempGap)close();return;}gap=0;
    if(!up){if(lo===null||v<=s[lo])lo=i;else if(v-s[lo]>=cfg.minRiseC){up=true;hi=i;}}
    else if(v>s[hi])hi=i;
    else if(s[hi]-v>=cfg.minRiseC){close();lo=i;}
  });
  close();return out;
}
// Eén puls van len stappen vanaf s: vermogen boven het niveau ervoor en erna. null als er metingen ontbreken.
function pulse(p,s,len,cfg){
  const e=s+len-1,pre=known(p.slice(Math.max(0,s-cfg.around),s)),post=known(p.slice(e+1,e+1+cfg.around)),on=p.slice(s,e+1);
  if(pre.length<2||post.length<2||on.some(v=>v===null))return null;
  const a=median(pre),b=median(post),base=(a+b)/2,over=on.map(v=>v-base),inner=len>2?over.slice(1,-1):over,w=median(inner);
  if(!(w>=cfg.minW&&w<=cfg.maxW))return null;
  const range=x=>Math.max(...x)-Math.min(...x),drift=Math.abs(a-b),spread=Math.max(range(inner),range(pre),range(post));
  const edges=len>2?[over[0],over.at(-1)]:[],energy=l=>sum(on.map(v=>v-l))*KWH,kwh=energy(base);
  return {s,e,w,kwh,low:Math.max(0,energy(Math.max(a,b))),high:energy(Math.min(a,b)),minutes:kwh*60000/w,score:(drift+spread)/w,
    clean:kwh>0&&drift<=Math.max(cfg.levelW,cfg.levelShare*w)&&spread<=cfg.spreadShare*w&&edges.every(x=>x>=-0.15*w&&x<=1.2*w)};
}
const nearLearned=(w,learned,cfg)=>!learned||Math.abs(w-learned)<=cfg.learnedShare*learned;
// Alle badkamercycli in een venster. kind: clean (gemeten), disturbed (sprong zichtbaar, maar vermengd met andere apparaten) of unknown (stroommeting ontbreekt).
// Een stijging zonder vermogenssprong is geen cyclus: die warmte kwam ergens anders vandaan.
function bathroomCycles({rest,temp,set,from,to,learnedW=null,config={}}){
  const cfg={...CFG,...config},p=grid(rest,from,to),t=grid(temp,from,to),st=grid(set,from,to),sm=smooth(t),out=[];
  let end=p.length;while(end&&p[end-1]===null)end--;                    // na de laatste stroommeting is er nog niets te beoordelen
  for(const r of rises(t,cfg)){
    const goal=st[r.trough];if(goal!==null&&sm[r.trough]>goal+cfg.aboveSetC)continue;
    const a=Math.max(cfg.around,r.trough-cfg.searchBack),b=Math.min(r.trough+cfg.searchAhead,r.peak-1);
    if(b<a||b>=end&&(to-from)/STEP-end<6)continue;                       // te dicht op de rand: volgende keer
    let best=null;
    for(let s=a;s<=b;s++)for(let len=cfg.minBins;len<=cfg.maxBins;len++){const c=pulse(p,s,len,cfg);if(c?.clean&&nearLearned(c.w,learnedW,cfg)&&(!best||c.score<best.score))best=c;}
    if(best){if(!out.some(c=>c.kind==='clean'&&Math.abs(c.i-best.s)<4))out.push({i:best.s,kind:'clean',w:best.w,kwh:best.kwh,low:best.low,high:best.high,minutes:best.minutes});continue;}
    const span=p.slice(a-1,b+2);
    if(span.filter(v=>v===null).length>span.length*0.3){out.push({i:r.trough,kind:'unknown'});continue;}
    let jump=null;for(let i=a;i<=b;i++)if(fin(p[i-1])&&fin(p[i+1])&&(jump===null||p[i+1]-p[i-1]>jump.w))jump={i,w:p[i+1]-p[i-1]};
    if(jump&&jump.w>=cfg.jumpShare*(learnedW||cfg.minW)&&!(end-jump.i<cfg.maxBins+cfg.around))out.push({i:jump.i,kind:'disturbed'});
  }
  return out.map(({i,...c})=>({t:from+i*STEP,...c}));
}
// Wat is een gewone cyclus? Mediaan en spreiding van schone cycli rond één vermogen; null zolang er te weinig zijn.
function learnCycle(cycles,config={}){
  const cfg={...CFG,...config},all=cycles.filter(c=>c.kind==='clean'),seen=all.length;if(seen<cfg.minClean)return {ready:false,seen,needed:cfg.minClean,w:null};
  const centre=median(all.map(c=>c.w)),ok=all.filter(c=>nearLearned(c.w,centre,cfg)),k=ok.map(c=>c.kwh);
  if(ok.length<cfg.minClean)return {ready:false,seen:ok.length,needed:cfg.minClean,w:null};
  return {ready:true,seen:ok.length,needed:cfg.minClean,w:median(ok.map(c=>c.w)),kwh:median(k),sd:Math.sqrt(sum(k.map(v=>(v-mean(k))**2))/(k.length-1)),low:quantile(k,0.1),high:quantile(k,0.9),minutes:median(ok.map(c=>c.minutes))};
}
// ---- Praktijk
// Sprongen in het vermogen, ook als die midden in een stap vallen: vergelijk de stap ervoor met de stap erna en houd per sprong het grootste verschil.
function edges(p,cfg){
  const d=p.map((v,i)=>fin(p[i-1])&&v!==null&&fin(p[i+1])?p[i+1]-p[i-1]:0),out=[];
  for(let i=1;i<p.length-1;i++)if(Math.abs(d[i])>=cfg.edgeW&&Math.abs(d[i])>=Math.abs(d[i-1])&&Math.abs(d[i])>Math.abs(d[i+1]))out.push({i,w:d[i]});
  return out;
}
// Blokken van aan tot uit met dezelfde sprong. risen: liep de gemeten temperatuur tijdens of binnen een uur na het blok op?
function practiceBlocks({practice,temp,from,to,config={}}){
  const cfg={...CFG,...config},p=grid(practice,from,to),t=smooth(grid(temp,from,to)),e=edges(p,cfg),used=new Set(),out=[];
  e.forEach((u,k)=>{
    if(u.w<0||used.has(k))return;
    const j=e.findIndex((d,x)=>x>k&&!used.has(x)&&d.w<0&&d.i-u.i>=2&&Math.abs(-d.w-u.w)<=cfg.pairShare*u.w);
    // Staat het vermogen sindsdien onafgebroken aan, dan loopt het blok nog.
    const open=j<0&&p.length-u.i>3&&p.slice(u.i+1).every(v=>v!==null&&v>=(1-cfg.pairShare)*u.w);
    // Ontbreekt er onderweg een meting, dan is niet te zeggen of het blok doorliep.
    if(!open&&(j<0||p.slice(u.i,e[j].i+1).some(v=>v===null)))return;
    used.add(k);if(!open)used.add(j);
    const d=open?{i:p.length-1,w:-u.w}:e[j],w=(u.w-d.w)/2,before=known(t.slice(Math.max(0,u.i-3),u.i+1)),after=known(t.slice(u.i,d.i+cfg.riseWithin));
    out.push({i:u.i,j:d.i,t:from+u.i*STEP,w,minutes:(d.i-u.i)*5,risen:!open&&before.length&&after.length?Math.max(...after)-median(before)>=cfg.minRiseC:null});
  });
  return {blocks:out,loose:e.filter((_,k)=>!used.has(k)).map(x=>({t:from+x.i*STEP,w:Math.abs(x.w)}))};
}
// Welke blokgrootte is de verwarming? Alleen als blokken van die grootte meestal met een temperatuurstijging samengaan en andere groottes duidelijk minder.
function learnPractice(blocks,config={}){
  const cfg={...CFG,...config},rows=blocks.filter(b=>b.risen!==null&&fin(b.w)),group=w=>rows.filter(b=>Math.abs(b.w-w)<=cfg.clusterShare*w);
  const share=g=>g.filter(b=>b.risen).length/g.length,sets=rows.map(b=>group(b.w)).filter(g=>g.length>=cfg.minBlocks);
  const no=reason=>({ready:false,seen:rows.length,reason});
  if(!sets.length)return no('nog te weinig gelijke blokken met een temperatuurmeting');
  const best=sets.reduce((a,b)=>share(b)*Math.sqrt(b.length)>share(a)*Math.sqrt(a.length)?b:a),w=median(best.map(b=>b.w));
  if(share(best)<cfg.risenShare)return no('geen blokgrootte gaat aantoonbaar samen met een temperatuurstijging');
  if(sets.some(g=>Math.abs(median(g.map(b=>b.w))-w)>2*cfg.clusterShare*w&&share(best)-share(g)<cfg.shareGap))return no('verwarming en andere apparaten zijn niet te onderscheiden');
  return {ready:true,seen:best.length,w,risenShare:share(best)};
}
// ---- Dagen
// Eén dag uit het venster. Alleen ruwe uitkomsten; bedragen en schattingen volgen in dayView, zodat later leren ook eerdere dagen verbetert.
function measureDays({series,now,days,learnedW=null,priceAt=()=>null,outdoor=null,config={}}){
  const cfg={...CFG,...config},from=dayStart(now,days)-6*HOUR,to=Math.floor((now-2*STEP)/STEP)*STEP,rest=restPower(series);
  const find=w=>bathroomCycles({rest,temp:series.bathroomTemp,set:series.bathroomSet,from,to,learnedW:w,config});
  // Zonder eerder geleerd vermogen: eerst zoeken, dan opnieuw met het gevonden vermogen.
  const first=learnedW?null:learnCycle(find(null),config),cycles=find(learnedW||first.w),pr=practiceBlocks({practice:series.practice,temp:series.practiceTemp,from,to,config});
  const out={};
  for(let back=days;back>=0;back--){
    const a=dayStart(now,back),b=Math.min(dayStart(now,back-1),to);if(b<=a)continue;
    const inDay=x=>x.t>=a&&x.t<b,slots=Math.round((b-a)/STEP),count=(...maps)=>{let n=0;for(let t=a;t<b;t+=STEP)if(maps.every(m=>fin(m?.get(t))))n++;return n;},nb=count(rest,series.bathroomTemp),np=count(series.practice);
    const val=m=>known(grid(m,a,b)),sets=val(series.bathroomSet),bt=val(series.bathroomTemp),pt=val(series.practiceTemp),pw=val(series.practice),out24=[];
    for(let t=a;outdoor&&t<b;t+=HOUR)if(fin(outdoor.get(t)))out24.push(outdoor.get(t));
    out[dateKey(a+12*HOUR)]={from:a,complete:back>0,measured:nb+np,
      bathroom:{coverage:r3(nb/slots),setC:sets.length&&Math.max(...sets)-Math.min(...sets)<=0.2?r3(mean(sets)):null,tempC:bt.length?r3(mean(bt)):null,
        cycles:cycles.filter(inDay).map(c=>({t:c.t,kind:c.kind,w:r3(c.w),kwh:r3(c.kwh),low:r3(c.low),high:r3(c.high),minutes:r3(c.minutes),price:priceAt(c.t)}))},
      practice:{coverage:r3(np/slots),kwh:pw.length?r3(sum(pw)*KWH):null,tempC:pt.length?r3(mean(pt)):null,
        blocks:pr.blocks.map(x=>({...x,s:Math.max(x.t,a),e:Math.min(x.t+x.minutes*60000,b)})).filter(x=>x.e>x.s).map(x=>({t:x.s,w:Math.round(x.w),minutes:(x.e-x.s)/60000,risen:x.risen})),loose:pr.loose.filter(inDay).map(x=>({t:x.t,w:Math.round(x.w)}))},
      outdoorC:out24.length>=0.9*(b-a)/HOUR?r3(mean(out24)):null};
  }
  return out;
}
// Minuten in de laatste 24 uur met verwarmingsvermogen terwijl de gemeten temperatuur ruim boven de instelling lag. null als dat niet te beoordelen is.
function heatingWhileWarm({series,now,learned,config={}}){
  const cfg={...CFG,...config};if(!learned?.ready)return null;
  const to=Math.floor((now-2*STEP)/STEP)*STEP,from=to-DAY,t=grid(series.practiceTemp,from,to),s=grid(series.practiceSet,from,to),p=grid(series.practice,from,to);
  const both=t.map((v,i)=>v!==null&&s[i]!==null&&p[i]!==null);if(both.filter(Boolean).length<both.length*cfg.minCoverage)return null;
  const hot=new Set();
  for(const b of practiceBlocks({practice:series.practice,temp:series.practiceTemp,from:from-6*HOUR,to,config}).blocks)
    if(Math.abs(b.w-learned.w)<=2*cfg.clusterShare*learned.w)for(let i=b.i;i<b.j;i++){const x=i-6*HOUR/STEP;if(x>=0&&both[x]&&t[x]-s[x]>=cfg.hotAboveC)hot.add(x);}
  const at=[...hot];return {minutes:hot.size*5,tempC:at.length?mean(at.map(i=>t[i])):null,setC:at.length?mean(at.map(i=>s[i])):null};
}
// Nieuwe uitkomsten VERVANGEN een dag (nooit optellen), behalve als er intussen minder metingen over zijn dan toen: Home Assistant ruimt 5-minutengegevens op.
// Na detailDays blijft alleen het dagtotaal over, berekend met wat dan geleerd is.
function mergeDays(stored,fresh,now,config={}){
  const cfg={...CFG,...config},out={...stored};
  for(const [k,d] of Object.entries(fresh))if(!out[k]||!out[k].total&&d.measured>=out[k].measured)out[k]=d;
  const first=dateKey(now-cfg.keepDays*DAY),detail=dateKey(now-cfg.detailDays*DAY),{learned,practice}=learnedFrom(out,now,cfg);
  for(const k of Object.keys(out)){if(k<first)delete out[k];else if(k<detail&&!out[k].total&&(learned.ready||!out[k].bathroom.cycles.length))out[k]={from:out[k].from,total:dayView(k,out[k],learned,practice,config)};}
  return out;
}
function learnedFrom(stored,now,cfg){
  const recent=Object.values(stored).filter(d=>!d.total&&d.from<=now);
  return {learned:learnCycle(recent.flatMap(d=>d.bathroom.cycles),cfg),practice:learnPractice(recent.flatMap(d=>d.practice.blocks),cfg)};
}
// Dag met verbruik, bandbreedte en kosten. Verstoorde cycli krijgen de mediaan van schone cycli; cycli zonder stroommeting verhogen alleen de bovengrens.
// Bandbreedte (ongeveer 90%) = onzekerheid van het basisniveau per schone cyclus + volle spreiding (p10-p90) per verstoorde cyclus + de gemeten spreiding per keer over alle cycli samen.
function dayView(date,d,learned,practice,config={}){
  if(d.total)return d.total;
  const cfg={...CFG,...config},b=d.bathroom,c=b.cycles,n=k=>c.filter(x=>x.kind===k).length,counted=c.filter(x=>x.kind!=='unknown'),pick=(x,k)=>x.kind==='clean'?x[k]:learned[k];
  const covered=b.coverage>=cfg.minCoverage,ready=learned.ready&&b.coverage>0,priced=counted.every(x=>fin(x.price));
  const own=practice.ready?d.practice.blocks.filter(x=>Math.abs(x.w-practice.w)<=2*cfg.clusterShare*practice.w):[],loose=practice.ready?d.practice.loose.filter(x=>Math.abs(x.w-practice.w)<=2*cfg.clusterShare*practice.w).length:0;
  const swing=ready?cfg.bandZ*learned.sd*Math.sqrt(counted.length):0;
  const heat=practice.ready&&d.practice.coverage>=cfg.minCoverage&&loose<=cfg.maxUnmatched*2*Math.max(own.length,1)?sum(own.map(x=>x.w*x.minutes/60000)):null;
  return {date,complete:d.complete&&covered,coverage:b.coverage,outdoorC:d.outdoorC,setC:b.setC,tempC:b.tempC,cycles:b.coverage>0?counted.length:null,disturbed:n('disturbed'),unknown:n('unknown'),
    kwh:ready?sum(counted.map(x=>pick(x,'kwh'))):null,low:ready?Math.max(0,sum(counted.map(x=>pick(x,'low')))-swing):null,high:ready?sum(counted.map(x=>pick(x,'high')))+swing+n('unknown')*learned.high:null,
    minutes:ready?sum(counted.map(x=>pick(x,'minutes'))):null,costEur:ready&&priced?sum(counted.map(x=>pick(x,'kwh')*x.price)):null,
    practice:{kwh:d.practice.kwh,coverage:d.practice.coverage,heatingKwh:heat===null?null:Math.min(heat,d.practice.kwh)}};
}
// Gisteren tegenover dagen met ongeveer dezelfde instelling en buitentemperatuur.
function compareSimilar(days,config={}){
  const cfg={...CFG,...config},d=days.at(-1);
  if(!d||!fin(d.setC)||!fin(d.outdoorC))return {status:'unavailable',reason:'instelling of buitentemperatuur van gisteren ontbreekt'};
  const like=days.slice(0,-1).filter(x=>fin(x.setC)&&fin(x.outdoorC)&&Math.abs(x.setC-d.setC)<=cfg.similarSetC&&Math.abs(x.outdoorC-d.outdoorC)<=cfg.similarOutdoorC);
  if(like.length<cfg.minSimilar)return {status:'learning',daysUsed:like.length,daysNeeded:cfg.minSimilar};
  const k=like.map(x=>x.kwh),usual=median(k),diff=d.kwh-usual,swing=1.4826*median(k.map(v=>Math.abs(v-usual))),pct=usual>0?100*diff/usual:null;
  const clear=pct!==null&&Math.abs(pct)>=cfg.minPct&&Math.abs(diff)>=cfg.minKwh&&Math.abs(diff)>=cfg.noise*swing&&(diff>0?d.low>usual:d.high<usual);
  return {status:clear?(diff>0?'higher':'lower'):'normal',date:d.date,actual:d.kwh,usual,diffPct:pct,daysUsed:like.length};
}
// Verbruik per graad insteltemperatuur, met de buitentemperatuur ernaast. Alleen als de instelling eerdere dagen aantoonbaar beter verklaart.
function settingEffect(days,config={}){
  const cfg={...CFG,...config},rows=days.filter(d=>fin(d.setC)&&fin(d.outdoorC)),groups={};
  for(const d of rows){const k=Math.round(d.setC*2)/2;(groups[k]||=[]).push(d);}
  const used=Object.entries(groups).filter(([,g])=>g.length>=cfg.effectPerSetting).map(([k])=>Number(k)).sort((a,b)=>a-b);
  if(rows.length<cfg.effectDays||used.length<2)return {status:'learning',settings:used,daysUsed:rows.length};
  const fit=(set,withSet)=>{                                              // kleinste kwadraten op afwijkingen van het gemiddelde
    const m=f=>mean(set.map(f)),ms=m(r=>r.setC),mo=m(r=>r.outdoorC),mk=m(r=>r.kwh),s=(f,g)=>sum(set.map(r=>f(r)*g(r))),x=r=>r.setC-ms,o=r=>r.outdoorC-mo,k=r=>r.kwh-mk;
    const xx=s(x,x),oo=s(o,o),xo=s(x,o),det=xx*oo-xo*xo,flat=!(oo>1e-6),solo=!withSet;
    const b=solo?0:flat?s(x,k)/xx:(s(x,k)*oo-s(o,k)*xo)/det,c=flat?0:solo?s(o,k)/oo:(s(o,k)*xx-s(x,k)*xo)/det;
    return {b,varX:flat?xx:det/oo,predict:r=>mk+b*x(r)+c*o(r)};
  };
  const model=fit(rows,true);if(!(model.varX>0.5))return {status:'unclear',settings:used,reason:'instelling en buitentemperatuur veranderden tegelijk'};
  const error=w=>mean(rows.map((r,i)=>Math.abs(r.kwh-fit(rows.filter((_,j)=>j!==i),w).predict(r)))),a=error(true),z=error(false);
  const se=Math.sqrt(sum(rows.map(r=>(r.kwh-model.predict(r))**2))/(rows.length-3)/model.varX);
  if(!(model.b>2*se&&1-a/z>=cfg.effectGain))return {status:'unclear',settings:used,reason:'nog geen aantoonbaar verschil tussen de instellingen'};
  return {status:'ok',settings:used,perDegreeKwh:model.b,low:model.b-2*se,high:model.b+2*se,daysUsed:rows.length};
}
// Alles samen voor de pagina en de adviezen. stored: dagen uit measureDays, ouder of nieuwer door elkaar.
function floorView({stored,now,warm=null,asOf=null,problems=[],config={}}){
  const cfg={...CFG,...config},today=dateKey(now),yesterday=dateKey(dayStart(now,1)+12*HOUR),keys=Object.keys(stored).filter(k=>k<=today).sort(),{learned,practice}=learnedFrom(stored,now,cfg);
  const all=keys.map(k=>dayView(k,stored[k],learned,practice,config)),full=all.filter(d=>d.complete&&d.kwh!==null),last=full.slice(-14),avg=(a,f)=>a.length?mean(a.map(f)):null,paid=last.filter(d=>d.costEur!==null);
  // Deze maand: alleen volledig gemeten dagen plus vandaag tot nu; ontbrekende dagen worden niet bijgeschat.
  const month=all.filter(d=>d.date.slice(0,7)===today.slice(0,7)&&d.kwh!==null&&(d.complete||d.date===today&&d.coverage>=cfg.minCoverage)),monthPaid=month.filter(d=>d.costEur!==null),add=(a,f)=>a.length?sum(a.map(f)):null;
  const y=all.find(d=>d.date===yesterday)||null,fresh=full.at(-1)?.date===yesterday;
  return {asOf,problems,status:problems.length&&!all.length?'unavailable':learned.ready?'ok':'learning',cyclesSeen:learned.seen,cyclesNeeded:learned.needed,
    cycle:learned.ready?{w:learned.w,kwh:learned.kwh,low:learned.low,high:learned.high,minutes:learned.minutes}:null,
    today:all.find(d=>d.date===today)||null,yesterday:y,
    average:last.length?{days:last.length,kwh:avg(last,d=>d.kwh),low:avg(last,d=>d.low),high:avg(last,d=>d.high),cycles:avg(last,d=>d.cycles),minutes:avg(last,d=>d.minutes),costEur:avg(paid,d=>d.costEur),costDays:paid.length}:null,
    month:{days:month.filter(d=>d.complete).length,elapsedDays:Number(today.slice(8))-1,kwh:add(month,d=>d.kwh),low:add(month,d=>d.low),high:add(month,d=>d.high),costEur:add(monthPaid,d=>d.costEur),costDays:monthPaid.filter(d=>d.complete).length},
    comparison:fresh?compareSimilar(full,config):{status:'unavailable',reason:'gisteren is niet volledig gemeten'},effect:settingEffect(full.slice(-120),config),
    practice:{separated:practice.ready,w:practice.ready?practice.w:null,reason:practice.ready?null:practice.reason,warm:practice.ready?warm:null},days:all.slice(-14).reverse()};
}
const nl=(v,d=1)=>v.toFixed(d).replace('.',',').replace('-','−'),eur=v=>'€ '+nl(v,2),band=(a,b)=>nl(a)===nl(b)?`${nl(a,2)} tot ${nl(b,2)}`:`${nl(a)} tot ${nl(b)}`;
function floorAdvice(v,config={}){
  const cfg={...CFG,...config},at=Date.parse(v?.asOf||'');if(!Number.isFinite(at))return [];
  const out=[],validUntil=new Date(at+3*HOUR).toISOString(),add=(id,channel,tone,title,text,action,basis)=>out.push({id,channel,tone,title,text,action,basis,validUntil});
  const a=v.average,c=v.comparison,e=v.effect,w=v.practice.warm;
  if(w&&w.minutes>=cfg.hotMinutes)add('floor-practice-warm','practice','watch',`Praktijk: ${nl(w.minutes/60)} uur verwarmingsvermogen boven de ingestelde temperatuur`,
    `Gemeten gemiddeld ${nl(w.tempC)} °C bij een instelling van ${nl(w.setC)} °C, in de laatste 24 uur. De oorzaak is niet gemeten.`,'Kijk op de thermostaat of de vloer echt aanstaat en welk programma loopt.','blokken van ongeveer '+Math.round(v.practice.w)+' W op de eigen meter');
  if(v.status==='ok'&&a)add('floor-bathroom-usage','bathroom','info',`Badkamervloer: ongeveer ${nl(a.kwh)} kWh per dag (schatting)`,
    `${a.costEur===null?'Kosten onbekend: de stroomprijs ontbreekt.':`Ongeveer ${eur(a.costEur)} per dag.`} Bandbreedte ${band(a.low,a.high)} kWh, gemiddeld ${nl(a.cycles)} keer aan.`,null,`${a.days} volledige dag${a.days===1?'':'en'}`);
  if(c&&['higher','lower'].includes(c.status))add('floor-bathroom-compare-'+c.date,'bathroom',c.status==='higher'?'watch':'good',`Badkamervloer gisteren ${Math.round(Math.abs(c.diffPct))}% ${c.status==='higher'?'meer':'minder'} dan normaal (schatting)`,
    `Ongeveer ${nl(c.actual)} kWh; normaal is ${nl(c.usual)} kWh bij dezelfde instelling en vergelijkbare buitentemperatuur.`,null,`${c.daysUsed} vergelijkbare dagen`);
  if(e?.status==='ok')add('floor-bathroom-setting','bathroom','info',`Badkamervloer: 1 °C lager scheelt ongeveer ${nl(e.perDegreeKwh)} kWh per dag`,
    `Schatting, tussen ${nl(Math.max(0,e.low))} en ${nl(e.high)} kWh. Gemeten bij instellingen van ${nl(e.settings[0])} tot ${nl(e.settings.at(-1))} °C; daarbuiten onbekend.`,null,`${e.daysUsed} dagen, rekening houdend met de buitentemperatuur`);
  return out;
}
module.exports={CFG,STEP,dayStart,sunIsDown,restPower,rises,bathroomCycles,learnCycle,practiceBlocks,learnPractice,measureDays,mergeDays,learnedFrom,heatingWhileWarm,dayView,compareSimilar,settingEffect,floorView,floorAdvice};
