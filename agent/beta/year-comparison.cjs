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
// Graaddagen (basis 18 °C) uit uurgemiddelden over de opgegeven uren; null als te weinig uren een temperatuur hebben.
function degreeDays(temp,hours){
  let n=0,sum=0;for(const t of hours){const v=temp?.get(t);if(typeof v==='number'&&Number.isFinite(v)){n++;sum+=Math.max(0,18-v)/24;}}
  return hours.length&&n/hours.length>=MIN_COVERAGE?{value:r3(sum),hours:n}:null;
}
function comparePeriod(map,per,now,temp){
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
function compareYears({now,channels={},temperature=null}){
  const out={schema:'year-comparison/1',asOf:new Date(now).toISOString(),channels:{},water:{status:'not_imported',reason:'water is bewust niet geïmporteerd; eerst eigenaar-GO nodig'},notes:[
    'Alleen uren die in BEIDE periodes bekend zijn worden vergeleken; ontbrekende metingen blijven onbekend.','Praktijkruimte is een apart kanaal en zit niet in het stroomverbruik van het huis.','Vandaag en week zijn op weekdag uitgelijnd (364 dagen terug); maand en jaar op kalenderdatum.']};
  for(const [name,unit] of Object.entries(CHANNELS)){
    const map=channels[name];
    if(!map||!map.size){out.channels[name]={unit,available:false,reason:'geen verbruiksgegevens beschikbaar',periods:[]};continue;}
    const periods=PERIODS.map(per=>{
      const r=comparePeriod(map,per,now,temperature);
      if(r.status==='ok'){
        const pct=Math.abs(r.previousValue)>=MIN_BASE[unit]?r1((r.diffValue/r.previousValue)*100):null;
        r.diffPct=pct;if(pct===null)r.pctNote='vorig jaar te klein voor een zinvol percentage';
        if(name==='gasM3'){
          const cur=degreeDays(temperature,r._pairs.map(x=>x.t)),prv=degreeDays(temperature,r._pairs.map(x=>x.p));
          const why=!cur||!prv?'buitentemperatuur ontbreekt voor (een deel van) de vergelijkperiode, vooral vorig jaar'
            :!(cur.value>=MIN_DEGREE_DAYS&&prv.value>=MIN_DEGREE_DAYS)?`te weinig graaddagen (minimaal ${String(MIN_DEGREE_DAYS).replace('.',',')} per periode nodig; nul of bijna nul geeft geen zinvolle correctie)`
            :!(r.currentValue>0&&r.previousValue>0)?'gasverbruik is nul in een van beide periodes':null;
          let adj=null;if(!why){const a=r.currentValue/cur.value,b=r.previousValue/prv.value;adj=r1(((a/b)-1)*100);}
          if(!why&&Number.isFinite(adj))r.weather={status:'ok',degreeDaysCurrent:cur.value,degreeDaysPrevious:prv.value,adjustedDiffPct:adj};
          else r.weather={status:'insufficient',reason:why||'ongeldige uitkomst van de graaddagcorrectie'};
        }
      }
      delete r._pairs;return r;
    });
    out.channels[name]={unit,available:true,periods};
  }
  return out;
}
// Adviesregels: alleen bij voldoende gegevens, een aanzienlijk verschil in procenten én absoluut, en minstens 24 vergeleken uren. Nooit een automatische actie.
function yearAdvice(cmp){
  const notes=[];
  for(const [name,ch] of Object.entries(cmp.channels||{})){
    if(!ch.available)continue;
    for(const p of ch.periods){
      if(p.status!=='ok'||p.diffPct===null||p.pairHours<ADVICE.minPairHours)continue;
      if(Math.abs(p.diffPct)<ADVICE.minPct||Math.abs(p.diffValue)<ADVICE.minAbs[ch.unit])continue;
      const what={gridImportKwh:'Stroomafname',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte',gasM3:'Gas'}[name],up=p.diffValue>0;
      const w=p.weather&&p.weather.status==='ok'?` Gecorrigeerd voor de buitentemperatuur: ${p.weather.adjustedDiffPct>0?'+':''}${String(p.weather.adjustedDiffPct).replace('.',',')}%.`:(name==='gasM3'?' Niet gecorrigeerd voor de buitentemperatuur (vorig jaar onbekend), dus een koudere periode kan het verschil verklaren.':'');
      notes.push({channel:name,period:p.period,severity:name==='gasM3'||name==='gridImportKwh'?(up?'watch':'info'):'info',
        text:`${what} ${p.label}: ${up?'+':'−'}${String(Math.abs(p.diffValue)).replace('.',',')} ${ch.unit} (${p.diffPct>0?'+':'−'}${String(Math.abs(p.diffPct)).replace('.',',')}%) ten opzichte van dezelfde uren vorig jaar${p.partial?` (gedeeltelijke som: ${p.comparedHours} van ${p.elapsedHours} uur vergeleken)`:` (${p.comparedHours} van ${p.elapsedHours} uur vergeleken)`}.${w}`,
        basis:`${p.comparedHours} van ${p.elapsedHours} uur in beide periodes bekend (${Math.round(p.coverage*100)}%)${p.partial?', gedeeltelijk':''}`,automaticAction:false});
    }
  }
  return notes;
}
module.exports={ambiguousHour,MIN_DEGREE_DAYS,hourlyChanges,merge,compareYears,yearAdvice,previousHour,localStart,degreeDays,CHANNELS,PERIODS,MIN_COVERAGE};
