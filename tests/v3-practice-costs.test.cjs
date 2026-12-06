'use strict';
// Geld › Praktijkruimte: kosten per dag, week, maand en jaar (zuivere motor en pagina in de echte bundel).
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const E=require('../src/engines/practice-cost-engine.cjs');
const H=E.EH_PC_HOUR_MS;
const local=(y,m,d,h=0)=>new Date(y,m,d,h).getTime();

test('periodes: dag in uren, week vanaf maandag, maand in dagen, jaar in maanden',()=>{
 const now=local(2026,11,6,14,0)+20*60000; // zondag 6 december 14:20
 const d=E.ehPcPeriod('day',0,now);
 assert.equal(d.from,local(2026,11,6));assert.equal(d.buckets.length,24);assert.equal(d.until,local(2026,11,6,14));assert.equal(d.expectedHours,14);assert.equal(d.current,true);
 const w=E.ehPcPeriod('week',0,now);
 assert.equal(new Date(w.from).getDay(),1);assert.equal(w.from,local(2026,10,30));assert.equal(w.buckets.length,7);
 const m=E.ehPcPeriod('month',-1,now);
 assert.equal(m.from,local(2026,10,1));assert.equal(m.to,local(2026,11,1));assert.equal(m.buckets.length,30);assert.equal(m.current,false);assert.equal(m.until,m.to);
 const y=E.ehPcPeriod('year',0,now);
 assert.equal(y.buckets.length,12);assert.equal(y.from,local(2026,0,1));
});

test('dag met zomertijdwissel heeft 23 of 25 uren (lokale kalender)',{skip:process.env.TZ!=='Europe/Amsterdam'},()=>{
 assert.equal(E.ehPcPeriod('day',0,local(2026,2,30,12)-24*H).buckets.length,23);
 assert.equal(E.ehPcPeriod('day',0,local(2026,9,25,12)).buckets.length,25);
});

test('kosten = kWh × uurprijs, per dag opgeteld; volledig als elk uur meting en prijs heeft',()=>{
 const now=local(2026,11,2,3)+5*60000;
 const p=E.ehPcPeriod('week',0,now); // ma 30 nov t/m nu (di 2 dec 03:00)
 const en=new Map(),pr=new Map();
 for(let t=p.from;t<p.until;t+=H){en.set(t,0.5);pr.set(t,0.2);}
 const r=E.ehPcCompute(p,en,pr);
 assert.equal(r.expected,51);assert.equal(r.complete,true);
 assert.ok(Math.abs(r.kwh-25.5)<1e-9);assert.ok(Math.abs(r.cost-5.1)<1e-9);assert.ok(Math.abs(r.avgPrice-0.2)<1e-12);
 assert.ok(Math.abs(r.rows[0].cost-2.4)<1e-9);assert.equal(r.rows[0].complete,true);
 assert.equal(r.rows[2].hours,3);assert.equal(r.rows[3].future,true);assert.equal(r.rows[3].cost,null);
});

test('ontbrekende meting, ontbrekende prijs en tellerreset worden niet geschat',()=>{
 const now=local(2026,11,6,5);
 const p=E.ehPcPeriod('day',0,now);
 const en={[p.from]:1,[p.from+H]:-3,[p.from+3*H]:2,[p.from+4*H]:1};
 const pr={[p.from]:0.3,[p.from+H]:0.3,[p.from+2*H]:0.3,[p.from+3*H]:0.25};
 const r=E.ehPcCompute(p,en,pr);
 assert.equal(r.expected,5);assert.equal(r.missing,1);assert.equal(r.bad,1);assert.equal(r.priced,2);assert.equal(r.complete,false);
 assert.ok(Math.abs(r.kwh-4)<1e-9);assert.ok(Math.abs(r.cost-0.8)<1e-9);assert.ok(Math.abs(r.unpricedKwh-1)<1e-9);
 assert.equal(r.rows[2].kwh,null);assert.equal(r.rows[4].cost,null);assert.equal(r.rows[4].kwh,1);
});

test('zonder enige meting: geen bedrag',()=>{
 const p=E.ehPcPeriod('month',0,local(2026,11,6,12));
 const r=E.ehPcCompute(p,new Map(),new Map());
 assert.equal(r.kwh,null);assert.equal(r.cost,null);assert.equal(r.complete,false);
});

test('uurprijzen uit toestandshistorie: geldende prijs halverwege het uur, te oud = onbekend',()=>{
 const t0=Date.UTC(2026,11,6,0);
 const m=E.ehPcPricesFromStates([{t:t0-600000,p:0.2},{t:t0+H+40*60000,p:0.3}],t0,t0+5*H);
 assert.equal(m.get(t0),0.2);assert.equal(m.get(t0+H),0.2);assert.equal(m.get(t0+2*H),0.3);assert.equal(m.get(t0+3*H),0.3);assert.equal(m.has(t0+4*H),false);
});

// ---- Pagina in de bundel ----
const source=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const NOW=new Date(2026,11,6,14,20).getTime();
class FakeDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const registry=new Map();
const ctx={console,Date:FakeDate,Math,Map,Set,Array,Object,Number,String,JSON,Intl,Promise,
 window:{customCards:[],navigator:{onLine:true},addEventListener(){}},
 customElements:{get:n=>registry.get(n),define:(n,x)=>registry.set(n,x)},
 HTMLElement:class{attachShadow(){this.shadowRoot={innerHTML:'',addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};return this.shadowRoot;}}};
vm.runInNewContext(source+'\n;globalThis.API={ehPcHtml,ehPcFetch,ehPcPeriod,ehPcEnergyFromStates,EHNV_SEGMENTS,EnergiehuisCard};',ctx);
const A=ctx.API;
const text=h=>h.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
const states={'sensor.pe':{state:'120',attributes:{unit_of_measurement:'kWh'},last_updated:new Date(NOW-60000).toISOString()},'sensor.prijs':{state:'0.25',attributes:{unit_of_measurement:'€/kWh'}}};

test('segment Praktijkruimte staat in Geld en gebruikt de kostenpagina',()=>{
 const s=A.EHNV_SEGMENTS.money.find(x=>x.id==='practice');
 assert.equal(s.view,'costs');assert.equal(typeof s.inject,'function');assert.equal(s.label,'Praktijk');
});

test('ophalen via langetermijnstatistiek en tonen per dag in de maand',async()=>{
 const calls=[];
 const p=A.ehPcPeriod('month',0,NOW);
 const rows=[],prow=[];
 for(let t=p.from;t<p.until;t+=H){rows.push({start:t,change:0.4});prow.push({start:t,mean:0.25});}
 const h={states,callWS:async q=>{calls.push(q);return {'sensor.pe':rows,'sensor.prijs':prow};}};
 const r=await A.ehPcFetch(h,{praktijk_energie:'sensor.pe',prijs:'sensor.prijs'},p);
 assert.equal(calls.length,1);assert.equal(calls[0].type,'recorder/statistics_during_period');assert.equal(calls[0].period,'hour');
 assert.equal(r.energySource,'statistiek');assert.equal(r.priceSource,'statistiek');
 const card={config:{praktijk_energie:'sensor.pe',prijs:'sensor.prijs'},_hass:h,_ehPcKind:'month',_ehPcOff:0,_ehPc:{'month:0':{loading:false,...r}}};
 const t=text(A.ehPcHtml(card));
 // 5 dagen + 14 uur = 134 uur × 0,4 kWh × € 0,25
 assert.match(t,/December 2026/);assert.match(t,/Kosten € 13,40 tot nu/);assert.match(t,/53,6 kWh/);assert.match(t,/Gemiddeld per dag/);
 assert.doesNotMatch(t,/≥/);assert.match(t,/Per dag \(6\)/);
});

test('zonder energieteller: uitleg, geen bedrag en geen aanroep',()=>{
 const t=text(A.ehPcHtml({config:{},_hass:{states}}));
 assert.match(t,/praktijk_energie/);assert.doesNotMatch(t,/€ \d/);
});

test('fallback naar toestandshistorie als er geen statistiek is',async()=>{
 const p=A.ehPcPeriod('day',0,NOW);
 const hist={'sensor.pe':[{s:'100',lu:(p.from-3600000)/1000},{s:'101',lu:(p.from+2*H)/1000}],'sensor.prijs':[{s:'0.3',lu:(p.from-600000)/1000}]};
 const h={states,callWS:async q=>q.type==='recorder/statistics_during_period'?{}:hist};
 const r=await A.ehPcFetch(h,{praktijk_energie:'sensor.pe',prijs:'sensor.prijs'},p);
 assert.equal(r.energySource,'historie');assert.equal(r.priceSource,'historie');
 assert.equal(r.energy.get(p.from+H),1);assert.equal(r.energy.get(p.from),0);
});

test('alleen lezen: geen servicecalls in het fragment',()=>{
 assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'..','src','legacy','22-practice-costs.js'),'utf8'),/callService/);
});
