'use strict';
// Vergelijking met dezelfde periode vorig jaar (alleen lezen, geen netwerk in de kern). Kanalen blijven gescheiden: stroomafname, teruglevering, praktijkruimte (nooit bij het net opgeteld), gas; water is bewust niet geïmporteerd.
// Regels: uurverschillen komen uit cumulatieve statistieken; een uur is alleen bekend als het vorige uur ook een rij heeft (geen opvullen). Vergeleken wordt UUR VOOR UUR alleen daar waar BEIDE periodes bekend zijn,
// dus nooit een volle periode tegen een gat. Onder 80% overlap: 'onvoldoende gegevens'. Vandaag en week zijn op weekdag uitgelijnd (364 dagen terug), maand en jaar-tot-nu op kalenderdatum.
const {localParts,zonedToUtc}=require('../energy/time.cjs');
const HOUR=3600e3,DAY=24*HOUR,MIN_COVERAGE=0.8,CHANNELS=Object.freeze({gridImportKwh:'kWh',gridExportKwh:'kWh',practiceImportKwh:'kWh',gasM3:'m³'});
const MIN_DEGREE_DAYS=0.5,MIN_BASE=Object.freeze({kWh:1,'m³':0.1}),ADVICE=Object.freeze({minPairHours:24,minPct:15,minAbs:{kWh:20,'m³':5}});
const r3=x=>x===null?null:Math.round(x*1000)/1000,r1=x=>x===null?null:Math.round(x*10)/10;
// lists: één cumulatieve reeks [{t,sum}] per statistiek-id, die samen één kanaal vormen (bv. tarief 1 + 2). Een uur is bekend als ELKE reeks dat uur en het uur ervoor heeft; een dalende teller telt niet.
function hourlyChanges(lists){
  const maps=lists.map(l=>new Map(l.map(r=>[r.t,r.sum]))),out=new Map();
  if(!maps.length)return out;
  for(const t of maps[0].keys()){
    let total=0,ok=true;
    for(const m of maps){const a=m.get(t),b=m.get(t-HOUR);if(typeof a!=='number'||typeof b!=='number'||a<b){ok=false;break;}total+=a-b;}
    if(ok)out.set(t,total);
  }
  return out;
}
const merge=(...maps)=>{const o=new Map();for(const m of maps)for(const [t,v] of m)o.set(t,v);return o;};   // latere kaart wint bij overlap
function localStart(ms,unit){
  const p=localParts(ms),y=p.year,m=p.month,d=p.day;
  if(unit==='day')return zonedToUtc(y,m,d,0,0);
  if(unit==='month')return zonedToUtc(y,m,1,0,0);
  if(unit==='year')return zonedToUtc(y,1,1,0,0);
  const dow=new Date(Date.UTC(y,m-1,d)).getUTCDay(),back=(dow+6)%7,t=new Date(Date.UTC(y,m-1,d-back));   // maandag
  return zonedToUtc(t.getUTCFullYear(),t.getUTCMonth()+1,t.getUTCDate(),0,0);
}
// Een lokaal uur is dubbelzinnig als het bij het terugzetten van de klok twee keer voorkomt (of niet bestaat bij het vooruitzetten): zo'n uur wordt niet gepaard, nooit dubbel geteld.
const sameLocalHour=(a,b)=>a.year===b.year&&a.month===b.month&&a.day===b.day&&a.hour===b.hour;
function ambiguousHour(t){const p=localParts(t);return sameLocalHour(p,localParts(t-HOUR))||sameLocalHour(p,localParts(t+HOUR));}
// Zelfde lokale kloktijd een jaar eerder. 'weekday': 364 dagen terug. 'calendar': zelfde datum vorig jaar (29 feb heeft geen tegenhanger: onbekend).
function previousHour(t,mode){
  const p=localParts(t);
  let d;
  if(mode==='weekday')d=new Date(Date.UTC(p.year,p.month-1,p.day-364));
  else{d=new Date(Date.UTC(p.year-1,p.month-1,p.day));if(d.getUTCMonth()!==p.month-1)return null;}
  const r=zonedToUtc(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),p.hour,0);
  if(!Number.isFinite(r))return null;
  const q=localParts(r);if(q.hour!==p.hour||q.day!==d.getUTCDate())return null;      // het uur bestaat niet (klok vooruit)
  return r;
}
const PERIODS=Object.freeze([{key:'today',label:'vandaag',unit:'day',mode:'weekday'},{key:'week',label:'deze week',unit:'week',mode:'weekday'},{key:'month',label:'deze maand',unit:'month',mode:'calendar'},{key:'year',label:'jaar tot nu',unit:'year',mode:'calendar'}]);
// Graaddagen (basis 18 °C) en gasverbruik over EXACT dezelfde gekoppelde uren: een paar telt alleen als gas EN temperatuur aan beide kanten (nu en vorig jaar) bekend zijn.
// Zo staat er nooit een andere uurselectie in de teller (gas) dan in de noemer (graaddagen). Onder 80% gezamenlijke dekking van de gekoppelde uren: geen correctie.
function jointWeather(map,temp,pairs){
  if(!(temp instanceof Map)||!pairs.length)return null;
  let n=0,gc=0,gp=0,hc=0,hp=0,sc=0,sp=0;
  for(const {t,p} of pairs){
    const tc=temp.get(t),tp=temp.get(p),gcur=map.get(t),gprv=map.get(p);
    if(![tc,tp,gcur,gprv].every(v=>typeof v==='number'&&Number.isFinite(v)))continue;
    n++;gc+=gcur;gp+=gprv;hc+=Math.max(0,18-tc)/24;hp+=Math.max(0,18-tp)/24;sc+=tc;sp+=tp;
  }
  return {hours:n,coverage:n/pairs.length,gasCurrent:gc,gasPrevious:gp,degreeDaysCurrent:hc,degreeDaysPrevious:hp,of:pairs.length,tempCurrent:n?sc/n:null,tempPrevious:n?sp/n:null};
}
// Beide jaren altijd uit dezelfde bron, anders telt een verschil tussen twee meters als weer. De eigen buitensensor gaat voor; dekt die niet beide jaren, dan de landelijke temperatuur.
function bestWeather(map,own,national,pairs){
  const a=jointWeather(map,own,pairs);if(a&&a.coverage>=MIN_COVERAGE)return {...a,source:'eigen buitensensor'};
  const b=jointWeather(map,national,pairs);if(b&&b.coverage>=MIN_COVERAGE)return {...b,source:'landelijke temperatuur (Open-Meteo)'};
  return a||b;
}
function comparePeriod(map,per,now){
  const end=Math.floor(now/HOUR)*HOUR,start=localStart(now,per.unit),total=Math.max(0,Math.round((end-start)/HOUR));
  const pairs=[],usedPrev=new Set();let cur=0,prv=0,skippedAmbiguous=0;
  for(let t=start;t<end;t+=HOUR){
    const p=previousHour(t,per.mode);if(p===null)continue;
    if(ambiguousHour(t)||ambiguousHour(p)){skippedAmbiguous++;continue;}
    if(usedPrev.has(p)){skippedAmbiguous++;continue;}                               // een uur van vorig jaar telt nooit twee keer
    const a=map.get(t),b=map.get(p);if(a===undefined||b===undefined)continue;
    usedPrev.add(p);pairs.push({t,p});cur+=a;prv+=b;}
  const coverage=total?pairs.length/total:0,base={period:per.key,label:per.label,elapsedHours:total,pairHours:pairs.length,comparedHours:pairs.length,skippedAmbiguousHours:skippedAmbiguous,coverage:Math.round(coverage*100)/100,partial:pairs.length<total};
  if(!total)return {...base,status:'insufficient',reason:'de periode is nog geen uur bezig'};
  if(coverage<MIN_COVERAGE)return {...base,status:'insufficient',reason:`slechts ${Math.round(coverage*100)}% van de uren is in beide periodes bekend (minimaal ${MIN_COVERAGE*100}%)`};
  return {...base,status:'ok',currentValue:r3(cur),previousValue:r3(prv),diffValue:r3(cur-prv),scope:pairs.length<total?`gedeeltelijk: ${pairs.length} van ${total} uur vergeleken`:`volledig: ${pairs.length} van ${total} uur vergeleken`,_pairs:pairs};
}
// channels: {kanaal:Map(uur→verbruik)}; temperature: {current?:Map} (uurgemiddelden buiten, ook vorig jaar als beschikbaar: één kaart voor alle uren).
// national: landelijke temperatuur (zelfde vorm), alleen gebruikt als de eigen sensor niet beide jaren dekt.
function compareYears({now,channels={},temperature=null,national=null}){
  const out={schema:'year-comparison/1',asOf:new Date(now).toISOString(),channels:{},water:{status:'not_imported',reason:'water is bewust niet geïmporteerd; eerst eigenaar-GO nodig'},notes:[
    'Alleen uren die in BEIDE periodes bekend zijn worden vergeleken; ontbrekende metingen blijven onbekend.','Praktijkruimte is een apart kanaal en zit niet in het stroomverbruik van het huis.','Vandaag en week zijn op weekdag uitgelijnd (364 dagen terug); maand en jaar op kalenderdatum.']};
  for(const [name,unit] of Object.entries(CHANNELS)){
    const map=channels[name];
    if(!map||!map.size){out.channels[name]={unit,available:false,reason:'geen verbruiksgegevens beschikbaar',periods:[]};continue;}
    const periods=PERIODS.map(per=>{
      const r=comparePeriod(map,per,now);
      if(r.status==='ok'){
        const pct=Math.abs(r.previousValue)>=MIN_BASE[unit]?r1((r.diffValue/r.previousValue)*100):null;
        r.diffPct=pct;if(pct===null)r.pctNote='vorig jaar te klein voor een zinvol percentage';
        const j=name==='gridExportKwh'?null:bestWeather(map,temperature,national,r._pairs);
        if(j&&j.coverage>=MIN_COVERAGE)r.outdoor={current:r1(j.tempCurrent),previous:r1(j.tempPrevious),source:j.source};
        if(name==='gasM3'){
          const why=!j||j.coverage<MIN_COVERAGE?`buitentemperatuur en gas zijn slechts in ${j?Math.round(j.coverage*100):0}% van de vergeleken uren aan beide kanten bekend (minimaal ${MIN_COVERAGE*100}%); vooral vorig jaar ontbreekt de temperatuur`
            :!(j.degreeDaysCurrent>=MIN_DEGREE_DAYS&&j.degreeDaysPrevious>=MIN_DEGREE_DAYS)?`te weinig graaddagen (minimaal ${String(MIN_DEGREE_DAYS).replace('.',',')} per periode nodig; nul of bijna nul geeft geen zinvolle correctie)`
            :!(j.gasCurrent>0&&j.gasPrevious>0)?'gasverbruik is nul in een van beide periodes':null;
          let adj=null;if(!why)adj=r1(((j.gasCurrent/j.degreeDaysCurrent)/(j.gasPrevious/j.degreeDaysPrevious)-1)*100);
          if(!why&&Number.isFinite(adj))r.weather={status:'ok',source:j.source,adjustedDiffPct:adj,hoursUsed:j.hours,hoursOf:j.of,degreeDaysCurrent:r3(j.degreeDaysCurrent),degreeDaysPrevious:r3(j.degreeDaysPrevious),basis:`over dezelfde ${j.hours} van ${j.of} vergeleken uren (gas en temperatuur aan beide kanten bekend)`};
          else r.weather={status:'insufficient',reason:why||'ongeldige uitkomst van de graaddagcorrectie'};
        }
      }
      delete r._pairs;return r;
    });
    out.channels[name]={unit,available:true,periods};
  }
  return out;
}
const c1=v=>v.toFixed(1).replace('.',',').replace('-','−');
const outdoorText=p=>p?.outdoor?` Buiten was het gemiddeld ${c1(p.outdoor.current)} °C, vorig jaar ${c1(p.outdoor.previous)} °C.`:'';
// Wat er in het verschil kan zitten zonder dat er is bespaard. Voor stroom is er geen correctie.
const NOT_CORRECTED=Object.freeze({gridImportKwh:'niet gecorrigeerd voor weer en autoladen',practiceImportKwh:'niet gecorrigeerd voor het weer',gasM3:'niet gecorrigeerd voor de buitentemperatuur'});
// Oordeel over gas: alleen na correctie en alleen bij een duidelijk verschil. Warm water verandert niet met het weer, dus de correctie is een schatting.
function gasVerdict(p){const a=p?.weather?.status==='ok'?p.weather.adjustedDiffPct:null;return a===null||Math.abs(a)<ADVICE.minPct?null:a<0?'lower':'higher';}
// Adviesregels: alleen bij voldoende gegevens, een aanzienlijk verschil in procenten én absoluut, en minstens 24 vergeleken uren. Nooit een automatische actie.
function yearAdvice(cmp){
  const notes=[];
  for(const [name,ch] of Object.entries(cmp.channels||{})){
    if(!ch.available)continue;
    for(const p of ch.periods){
      if(p.status!=='ok'||p.diffPct===null||p.pairHours<ADVICE.minPairHours)continue;
      if(Math.abs(p.diffPct)<ADVICE.minPct||Math.abs(p.diffValue)<ADVICE.minAbs[ch.unit])continue;
      const what={gridImportKwh:'Stroomafname',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte',gasM3:'Gas'}[name],up=p.diffValue>0,not=NOT_CORRECTED[name];
      const w=p.weather&&p.weather.status==='ok'?` Gecorrigeerd voor de buitentemperatuur: ${p.weather.adjustedDiffPct>0?'+':''}${String(p.weather.adjustedDiffPct).replace('.',',')}%.`:(name==='gasM3'?' Niet gecorrigeerd voor de buitentemperatuur (vorig jaar onbekend), dus zachter of kouder weer kan het verschil verklaren.':not?` ${not[0].toUpperCase()+not.slice(1)}.`:'');
      notes.push({channel:name,period:p.period,severity:name==='gasM3'&&gasVerdict(p)==='higher'?'watch':'info',
        text:`${what} ${p.label}: ${up?'+':'−'}${String(Math.abs(p.diffValue)).replace('.',',')} ${ch.unit} (${p.diffPct>0?'+':'−'}${String(Math.abs(p.diffPct)).replace('.',',')}%) ten opzichte van dezelfde uren vorig jaar${p.partial?` (gedeeltelijke som: ${p.comparedHours} van ${p.elapsedHours} uur vergeleken)`:` (${p.comparedHours} van ${p.elapsedHours} uur vergeleken)`}.${w}${outdoorText(p)}`,
        basis:`${p.comparedHours} van ${p.elapsedHours} uur in beide periodes bekend (${Math.round(p.coverage*100)}%)${p.partial?', gedeeltelijk':''}`,automaticAction:false});
    }
  }
  return notes;
}
module.exports={outdoorText,NOT_CORRECTED,gasVerdict,ambiguousHour,MIN_DEGREE_DAYS,hourlyChanges,merge,compareYears,yearAdvice,previousHour,localStart,jointWeather,CHANNELS,PERIODS,MIN_COVERAGE};
