'use strict';
// Weekpieken t.o.v. de 40 A-aansluiting (echte bundel in een vm, gesimuleerde statistiek).
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const H=3600000,NOW=new Date(2026,11,9,14,20).getTime(); // woensdag
class FakeDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const registry=new Map();
const ctx={console,Date:FakeDate,Math,Map,Set,Array,Object,Number,String,JSON,Intl,Promise,
 window:{customCards:[],navigator:{onLine:true},addEventListener(){}},
 customElements:{get:n=>registry.get(n),define:(n,x)=>registry.set(n,x)},
 HTMLElement:class{attachShadow(){this.shadowRoot={innerHTML:'',addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};return this.shadowRoot;}}};
vm.runInNewContext(source+'\n;globalThis.API={ehPkWeeks,ehPkFetch,ehPkHtml};',ctx);
const {ehPkWeeks,ehPkFetch,ehPkHtml}=ctx.API;

const c={net:'sensor.net',zonnepanelen:'sensor.pv',laden:'sensor.alfen',praktijk:'',piek_apparaten:[{entity:'sensor.oven',naam:'Oven'}]};
const unit=u=>({attributes:{unit_of_measurement:u}});
const states={'sensor.net':unit('W'),'sensor.pv':unit('W'),'sensor.alfen':unit('kW'),'sensor.oven':unit('W')};
const row=(t,mean,max=mean,min=mean)=>({start:t,mean,max,min});
const PEAK=new Date(2026,11,8,18).getTime();
function ha({hour,fine={},history={}}){
 const calls=[];
 return {calls,states,callWS:async m=>{calls.push(m);return m.type==='history/history_during_period'?history:m.period==='hour'?hour:fine;}};
}
const at=(t,s)=>({s:String(s),lu:t/1000});
const MIN=60000;
// Vakken van 5 minuten voor het uur vanaf t (12 = volledig gemeten).
const full=(t,n=12)=>Array.from({length:n},(_,i)=>row(t+i*5*MIN,500));

test('weken beginnen op maandag; de lopende week telt alleen verstreken uren',()=>{
 const w=ehPkWeeks(NOW);
 assert.equal(w.length,8);
 assert.equal(w[0].from,new Date(2026,11,7).getTime());assert.equal(w[0].expected,62);
 assert.equal(w[1].from,new Date(2026,10,30).getTime());assert.equal(w[1].expected,168);
});

test('weekpiek is de hoogste max uit de meetreeks, met de combinatie uit dezelfde 5 minuten',async()=>{
 const h=ha({
  hour:{'sensor.net':[row(PEAK-H,500,900,400),row(PEAK,3000,8050,200)]},
  fine:{'sensor.net':[row(PEAK,500,900),row(PEAK+600000,7900,8050,7000)],
   'sensor.pv':[row(PEAK+600000,0)],'sensor.alfen':[row(PEAK+600000,5)],'sensor.oven':[row(PEAK+600000,2100)]}
 });
 const weeks=await ehPkFetch(h,c,NOW),w=weeks[0];
 assert.equal(w.peak.w,8050);assert.equal(w.peak.t,PEAK);
 assert.equal(w.hours,2);assert.equal(w.missing,60);
 assert.equal(w.combination.minutes,5);assert.equal(w.combination.rest,800);
 assert.equal(weeks[1].peak,null);
 const html=ehPkHtml({_ehPk:{weeks}});
 assert.match(html,/≈ 35 A · 8,1 kW · 88% van 40 A/);
 assert.match(html,/Combinatie op het piekmoment onbekend\. Gemiddeld in de 5 minuten/);
 assert.match(html,/Auto \(Alfen\) 5,0 kW · Oven 2,1 kW · overig huis 0,8 kW/);
 assert.match(html,/60 van 62 uur zonder meting/);
 assert.match(html,/Ontbreekt: geen metingen/);
 assert.ok(h.calls.every(m=>m.type==='recorder/statistics_during_period'||m.type==='history/history_during_period'));
});

test('zonder 5-minutenreeks geldt het uurgemiddelde; ontbrekende bronnen worden nooit 0',async()=>{
 const h=ha({hour:{'sensor.net':[row(PEAK,3000,8050,200)],'sensor.alfen':[row(PEAK,2)]}});
 const w=(await ehPkFetch(h,c,NOW))[0];
 assert.equal(w.combination.minutes,60);assert.equal(w.combination.rest,null);
 const html=ehPkHtml({_ehPk:{weeks:[w]}});
 assert.match(html,/Combinatie op het piekmoment onbekend\. Gemiddeld over het hele uur/);assert.match(html,/Oven: ontbreekt/);assert.match(html,/Zonnepanelen: ontbreekt/);assert.match(html,/niet te berekenen/);
});

test('alleen zon ontbreekt: overig huis is een ondergrens',async()=>{
 const h=ha({hour:{'sensor.net':[row(PEAK,3000,3500,200)],'sensor.alfen':[row(PEAK,2)],'sensor.oven':[row(PEAK,0)]}});
 const w=(await ehPkFetch(h,c,NOW))[0];
 assert.equal(w.combination.rest,1000);assert.equal(w.combination.restMinimum,true);
});

test('teruglevering belast de aansluiting ook; P1-teken wordt gevolgd',async()=>{
 const hour={'sensor.net':[row(PEAK,0,1000,-6000)]};
 let w=(await ehPkFetch(ha({hour}),c,NOW))[0];
 assert.equal(w.peak.w,6000);assert.equal(w.peak.dir,'teruglevering');
 w=(await ehPkFetch(ha({hour}),{...c,p1_sign:'export_positive'},NOW))[0];
 assert.equal(w.peak.w,6000);assert.equal(w.peak.dir,'afname');
});

test('lager of tegengesteld 5-minutenvermogen is niet het piekmoment: uurgemiddelde',async()=>{
 for(const other of [row(PEAK,7900,7950),row(PEAK,-7900,500,-8000)]){
  const h=ha({hour:{'sensor.net':[row(PEAK,3000,8000,200)],'sensor.oven':[row(PEAK,300)]},
   fine:{'sensor.net':[other],'sensor.oven':[row(PEAK,2100)]}});
  const w=(await ehPkFetch(h,c,NOW))[0];
  assert.equal(w.combination.minutes,60);
  const html=ehPkHtml({_ehPk:{weeks:[w]}});
  assert.match(html,/Combinatie op het piekmoment onbekend/);assert.match(html,/Oven 0,3 kW/);assert.doesNotMatch(html,/Oven 2,1 kW/);
 }
});

test('laadpaal en praktijkmeter ook onder piek_apparaten: elke sensor telt één keer',async()=>{
 const cfg={...c,praktijk:'sensor.praktijk',piek_apparaten:['sensor.alfen',{entity:'sensor.praktijk',naam:'Praktijk dubbel'},'sensor.oven','sensor.oven']};
 const h=ha({hour:{'sensor.net':[row(PEAK,8000)],'sensor.pv':[row(PEAK,0)],'sensor.alfen':[row(PEAK,5)],'sensor.praktijk':[row(PEAK,1000)],'sensor.oven':[row(PEAK,500)]}});
 h.states={...states,'sensor.praktijk':unit('W')};
 const k=(await ehPkFetch(h,cfg,NOW))[0].combination;
 assert.deepEqual(Array.from(k.parts,p=>p.key),['alfen','praktijk','sensor.oven']);
 assert.equal(k.rest,1500);
});

test('precies 40 A is bereikt, pas daarboven is meer dan de aansluiting',async()=>{
 const html=async max=>ehPkHtml({_ehPk:{weeks:await ehPkFetch(ha({hour:{'sensor.net':[row(PEAK,3000,max,200)]}}),c,NOW)}});
 const exact=await html(9200);
 assert.match(exact,/aansluiting van 40 A bereikt/);assert.doesNotMatch(exact,/meer dan/);
 const over=await html(9201);
 assert.match(over,/meer dan de aansluiting van 40 A/);assert.doesNotMatch(over,/bereikt/);
});

test('zonder meetreeks: als ontbrekend getoond',async()=>{
 const weeks=await ehPkFetch(ha({hour:{}}),c,NOW);
 assert.match(ehPkHtml({_ehPk:{weeks}}),/geen meetreeks/);
});

test('gevulde meetreeks met onbekende eenheid: als ontbrekend getoond, niet meegerekend',async()=>{
 const hour={'sensor.net':[row(PEAK,3000,8050,200)]};
 const h=ha({hour});h.states={...states,'sensor.net':unit('VA')};
 const weeks=await ehPkFetch(h,c,NOW);
 assert.ok(weeks.every(w=>w.peak===null&&w.hours===0));
 assert.match(ehPkHtml({_ehPk:{weeks}}),/geen meetreeks/);
});

test('gedeeltelijk gemeten uur telt niet als volledig; zonder 5-minutenreeks is dekking onbekend',async()=>{
 const hour={'sensor.net':[row(PEAK-H,500),row(PEAK,3000,8050,200)]};
 let weeks=await ehPkFetch(ha({hour,fine:{'sensor.net':full(PEAK-H).concat(full(PEAK,3))}}),c,NOW);
 assert.equal(weeks[0].partial,1);assert.equal(weeks[0].unknown,0);
 assert.match(ehPkHtml({_ehPk:{weeks}}),/60 van 62 uur zonder meting, 1 uur maar gedeeltelijk gemeten; de echte piek kan hoger zijn/);
 weeks=await ehPkFetch(ha({hour}),c,NOW);
 assert.equal(weeks[0].partial,0);assert.equal(weeks[0].unknown,2);
 assert.match(ehPkHtml({_ehPk:{weeks}}),/Van 2 uur is niet vast te stellen of het volledig is gemeten/);
});

test('combinatie op het piekmoment uit ruwe metingen: eerder laden in hetzelfde interval telt niet mee',async()=>{
 const P=PEAK+10*MIN;
 const history={
  'sensor.net':[at(PEAK-5*MIN,500),at(P-4*MIN,7000),at(P-2*MIN,500),at(P,8050),at(P+20000,500)],
  'sensor.alfen':[at(PEAK-5*MIN,0),at(P-4*MIN,11),at(P-2*MIN,0)],
  'sensor.oven':[at(PEAK-5*MIN,0),at(P-90000,2100)],
  'sensor.pv':[at(PEAK-5*MIN,0)]
 };
 const w=(await ehPkFetch(ha({hour:{'sensor.net':[row(PEAK,3000,8050,200)]},history}),c,NOW))[0];
 assert.equal(w.combination.minutes,0);assert.equal(w.combination.at,P);assert.equal(w.combination.rest,5950);
 const html=ehPkHtml({_ehPk:{weeks:[w]}});
 assert.match(html,/Op het piekmoment \([^)]*\): overig huis 6,0 kW \+ Oven 2,1 kW/);
 assert.doesNotMatch(html,/Auto \(Alfen\) \d/);
});

test('apparaat dat vlak rond de piek schakelt is onzeker, niet tegelijk',async()=>{
 const P=PEAK+10*MIN;
 const history={'sensor.net':[at(PEAK-5*MIN,500),at(P,8050)],'sensor.alfen':[at(PEAK-5*MIN,5),at(P-10000,0)],
  'sensor.oven':[at(PEAK-5*MIN,0),at(P-5000,2100)],'sensor.pv':[at(PEAK-5*MIN,0)]};
 const w=(await ehPkFetch(ha({hour:{'sensor.net':[row(PEAK,3000,8050,200)]},history}),c,NOW))[0];
 assert.equal(w.combination.rest,null);
 const html=ehPkHtml({_ehPk:{weeks:[w]}});
 assert.match(html,/Auto \(Alfen\): wisselde rond de piek, onzeker/);assert.match(html,/Oven: wisselde rond de piek, onzeker/);
});

test('lege zonsensor: rest is een ondergrens, tenzij vaststaat dat er geen panelen zijn',async()=>{
 const cfg={...c,zonnepanelen:'',piek_apparaten:[]};
 const data={hour:{'sensor.net':[row(PEAK,3000,3000,200)]},history:{'sensor.net':[at(PEAK,3000)],'sensor.alfen':[at(PEAK,2)]}};
 let w=(await ehPkFetch(ha(data),cfg,NOW))[0];
 assert.equal(w.combination.rest,1000);assert.equal(w.combination.restMinimum,true);
 let html=ehPkHtml({_ehPk:{weeks:[w]}});
 assert.match(html,/overig huis minstens 1,0 kW/);assert.match(html,/Zonnepanelen: geen sensor gekoppeld/);
 w=(await ehPkFetch(ha(data),{...cfg,geen_zonnepanelen:true},NOW))[0];
 assert.equal(w.combination.restMinimum,false);
 assert.doesNotMatch(ehPkHtml({_ehPk:{weeks:[w]}}),/minstens|Zonnepanelen:/);
});

const RUN=new Date(2026,11,9,14).getTime(); // het lopende uur bij NOW = 14:20
test('piek in het lopende uur telt mee, uit 5-minutenvakken en uit ruwe metingen',async()=>{
 const hour={'sensor.net':[row(PEAK,3000,8050,200)]};
 let weeks=await ehPkFetch(ha({hour,fine:{'sensor.net':[row(RUN+10*MIN,6000,9200,500)]}}),c,NOW),w=weeks[0];
 assert.equal(w.peak.w,9200);assert.equal(w.peak.t,RUN);assert.equal(w.peak.open,true);assert.equal(w.expected,62);assert.equal(w.hours,1);
 assert.equal(weeks[1].peak,null,'alleen de lopende week');
 let html=ehPkHtml({_ehPk:{weeks}});
 assert.match(html,/aansluiting van 40 A bereikt/);assert.match(html,/Het lopende uur telt mee, maar is nog niet compleet/);
 // Nog geen vak verwerkt: de ruwe meting van 14:18 telt al.
 const history={'sensor.net':[at(RUN-5*MIN,500),at(RUN+18*MIN,-9500),at(RUN+19*MIN,500)],'sensor.alfen':[at(RUN-5*MIN,0)],'sensor.oven':[at(RUN-5*MIN,0)],'sensor.pv':[at(RUN-5*MIN,9800)]};
 w=(await ehPkFetch(ha({hour,history}),c,NOW))[0];
 assert.equal(w.peak.w,9500);assert.equal(w.peak.dir,'teruglevering');assert.equal(w.combination.at,RUN+18*MIN);assert.equal(w.combination.rest,300);
 html=ehPkHtml({_ehPk:{weeks:await ehPkFetch(ha({hour}),c,NOW)}});
 assert.match(html,/Het lopende uur heeft nog geen metingen/);
});

test('uitval die twee vakken half raakt: het piekuur is gedeeltelijk gemeten',async()=>{
 const hour={'sensor.net':[row(PEAK-H,500),row(PEAK,3000,8050,200)]},fine={'sensor.net':full(PEAK-H).concat(full(PEAK))};
 const net=[at(PEAK-5*MIN,500),at(PEAK+MIN,'unavailable'),at(PEAK+9*MIN,500),at(PEAK+30*MIN,8050),at(PEAK+31*MIN,500)];
 const h=ha({hour,fine,history:{'sensor.net':net}});
 const weeks=await ehPkFetch(h,c,NOW);
 assert.equal(weeks[0].partial,1);assert.match(ehPkHtml({_ehPk:{weeks}}),/1 uur maar gedeeltelijk gemeten/);
 // Volgende verversing: zelfde piek, dus de ruwe historie niet opnieuw, maar de uitval blijft vermeld.
 const n=h.calls.length,again=await ehPkFetch(h,c,NOW,weeks);
 assert.equal(h.calls.slice(n).filter(m=>m.type==='history/history_during_period').length,1,'alleen het lopende uur');
 assert.equal(again[0].partial,1);assert.deepEqual(again[0].combination,weeks[0].combination);
});

test('twaalf gevulde vakken zijn geen bewijs van volledige dekking',async()=>{
 const from=ehPkWeeks(NOW),hour={'sensor.net':[]},fine={'sensor.net':[]};
 for(const w of from)for(let t=w.from;t<w.until;t+=H){hour['sensor.net'].push(row(t,500));fine['sensor.net'].push(...full(t));}
 const weeks=await ehPkFetch(ha({hour,fine}),c,NOW);
 assert.ok(weeks.every(w=>!w.missing&&!w.partial&&!w.unknown));
 const html=ehPkHtml({_ehPk:{weeks}});
 assert.match(html,/Daarboven bleef hoogstens ≈/);assert.match(html,/Of alles is gemeten, staat niet vast/);assert.doesNotMatch(html,/Er ontbreken metingen/);
});

test('schakelen precies 60 seconden voor of na de piek is onzeker, 61 seconden niet',async()=>{
 const P=PEAK+10*MIN,run=async s=>{
  const history={'sensor.net':[at(PEAK-5*MIN,500),at(P,8050)],'sensor.oven':[at(PEAK-5*MIN,0),at(P+s*1000,2100)],'sensor.alfen':[at(PEAK-5*MIN,0)],'sensor.pv':[at(PEAK-5*MIN,0)]};
  return (await ehPkFetch(ha({hour:{'sensor.net':[row(PEAK,3000,8050,200)]},history}),c,NOW))[0].combination.parts.find(p=>p.key==='sensor.oven');
 };
 for(const s of [-60,60]){const p=await run(s);assert.equal(p.w,null,String(s));assert.equal(p.changing,true);}
 assert.equal((await run(-61)).w,2100);assert.equal((await run(61)).w,0);
});

test('de kaart ververst elke 5 minuten, niet vaker',async()=>{
 const P=registry.get('energiehuis-card').prototype,h=ha({hour:{}}),card={_hass:h,config:c,_schedule(){}};
 const keep=NOW;let clock=keep;const old=FakeDate.now;FakeDate.now=()=>clock;
 try{
  await P._ehPkLoad.call(card);const n=h.calls.length;assert.ok(n>0);
  clock=keep+30000;await P._ehPkLoad.call(card);assert.equal(h.calls.length,n);
  clock=keep+6*MIN;await P._ehPkLoad.call(card);assert.ok(h.calls.length>n);
 }finally{FakeDate.now=old;}
});
