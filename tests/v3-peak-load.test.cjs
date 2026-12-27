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
function ha({hour,fine={}}){
 const calls=[];
 return {calls,states,callWS:async m=>{calls.push(m);return m.period==='hour'?hour:fine;}};
}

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
 assert.match(html,/Auto \(Alfen\) 5,0 kW \+ Oven 2,1 kW \+ overig huis 0,8 kW/);
 assert.match(html,/60 van 62 uur zonder meting/);
 assert.match(html,/Ontbreekt: geen metingen/);
 assert.ok(h.calls.every(m=>m.type==='recorder/statistics_during_period'));
});

test('zonder 5-minutenreeks geldt het uurgemiddelde; ontbrekende bronnen worden nooit 0',async()=>{
 const h=ha({hour:{'sensor.net':[row(PEAK,3000,8050,200)],'sensor.alfen':[row(PEAK,2)]}});
 const w=(await ehPkFetch(h,c,NOW))[0];
 assert.equal(w.combination.minutes,60);assert.equal(w.combination.rest,null);
 const html=ehPkHtml({_ehPk:{weeks:[w]}});
 assert.match(html,/Combinatie op het piekmoment ontbreekt\. Gemiddeld over het hele uur/);assert.match(html,/Oven: ontbreekt/);assert.match(html,/Zonnepanelen: ontbreekt/);assert.match(html,/niet te berekenen/);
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
  assert.match(html,/Combinatie op het piekmoment ontbreekt/);assert.match(html,/Oven 0,3 kW/);assert.doesNotMatch(html,/Oven 2,1 kW/);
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
