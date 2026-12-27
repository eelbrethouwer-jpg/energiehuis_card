'use strict';
// Weekpiek op de 1×40 A-aansluiting: zuivere berekening en de kaart in de echte bundel met nagebootste data.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const E=require('../src/engines/balance-engine.cjs');
const H=3600000,T=Date.parse('2026-11-16T00:00:00Z');

test('weekpiek: hoogste van afname en teruglevering; ontbrekende uren blijven ontbrekend',()=>{
 const rows=[{t:T,min:-100,max:4000},{t:T+H,min:-6000,max:200},{t:T+2*H,min:null,max:null},{t:T+4*H,min:100,max:5000}];
 const [a,b]=E.ehBalWeekPeaks(rows,[{from:T,to:T+4*H},{from:T+10*H,to:T+12*H}]);
 assert.deepEqual(a.peak,{w:6000,hour:T+H,dir:'teruglevering'});
 assert.deepEqual([a.expected,a.measured,a.missing],[4,2,2]);
 assert.deepEqual([b.peak,b.missing],[null,2]);
 assert.equal(E.ehBalWeekPeaks(rows,[{from:T,to:T+4*H}],{p1Sign:'export_positive'})[0].peak.dir,'afname');
});

test('piekmoment: gelijktijdige waarden, restpost en geschatte zon alleen met zon onder',()=>{
 const series={p1:[{t:T-60000,v:500},{t:T+600000,v:7000},{t:T+900000,v:400}],alfen:[{t:T,v:3600},{t:T+700000,v:0}],pv:[{t:T-3600000,v:12},{t:T,v:null}],sun:[{t:T,v:true}]};
 const m=E.ehBalPeakMoment(series,T);
 assert.deepEqual([m.t,m.w,m.alfen,m.pv,m.pvEstimated,m.rest],[T+600000,7000,3600,0,true,3400]);
 const day=E.ehBalPeakMoment({...series,sun:[{t:T,v:false}]},T);
 assert.deepEqual([day.pv,day.rest],[null,null]);
 assert.equal(E.ehBalPeakMoment({p1:[]},T),null);
 for(const pv of [[{t:T,v:null}],[{t:T-60000,v:400},{t:T,v:null}]]){
  const u=E.ehBalPeakMoment({...series,pv},T);
  assert.deepEqual([u.pv,u.pvEstimated,u.rest],[null,false,null],'zonder bewijs onder 50 W blijft zon onbekend');
 }
});

test('piekmoment: alleen een moment in de richting van de uurpiek',()=>{
 const p1=[{t:T,v:6000},{t:T+60000,v:-6000},{t:T+120000,v:300}];
 assert.equal(E.ehBalPeakMoment({p1},T,{dir:'afname'}).t,T);
 assert.equal(E.ehBalPeakMoment({p1},T,{dir:'teruglevering'}).t,T+60000);
 assert.equal(E.ehBalPeakMoment({p1},T,{dir:'teruglevering',p1Sign:'export_positive'}).t,T);
 assert.equal(E.ehBalPeakMoment({p1:[{t:T,v:-6000}]},T,{dir:'afname'}),null);
});

const NOW=Date.parse('2026-11-20T12:30:00Z');
let clock=NOW;
class FakeDate extends Date{constructor(...a){if(a.length)super(...a);else super(clock);}static now(){return clock;}}
const registry=new Map();
const ctx={console,Date:FakeDate,Math,Map,Set,Array,Object,Number,String,JSON,Intl,
 window:{customCards:[],navigator:{onLine:true},addEventListener(){}},
 customElements:{get:n=>registry.get(n),define:(n,x)=>registry.set(n,x)},
 HTMLElement:class{attachShadow(){this.shadowRoot={innerHTML:'',addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};return this.shadowRoot;}}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8')+'\n;globalThis.API={EnergiehuisCard};',ctx);
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const PEAK=Date.parse('2026-11-18T17:00:00Z');
function card(callWS){
 const c=new ctx.API.EnergiehuisCard(),st=(state,unit)=>({state:String(state),attributes:{unit_of_measurement:unit}});
 c.config={net:'sensor.p1',zonnepanelen:'sensor.pv',laden:'sensor.alfen'};c._view='balance';c._schedule=()=>{};
 c._hass={states:{'sensor.p1':st(500,'W'),'sensor.pv':st(0,'W'),'sensor.alfen':st(0,'kW'),'sun.sun':st('below_horizon')},callWS};
 return c;
}
const stats={'sensor.p1':[{start:PEAK,min:300,max:7360},{start:PEAK-7*24*H,min:100,max:4600}],'sensor.alfen':[{start:PEAK-7*24*H,mean:3.5}]};

test('kaart: weekpiek komt overeen met de meetreeks, met combinatie en ontbrekende uren; alleen lezen',async()=>{
 const calls=[],s=x=>x/1000;
 const c=card(async msg=>{
  calls.push(msg.type);
  if(msg.type==='recorder/statistics_during_period'){assert.equal(msg.period,'hour');return stats;}
  if(msg.end_time===new Date(PEAK).toISOString())return {'sensor.pv':[{s:'0',lu:s(PEAK-6*H)}]};
  if(msg.start_time!==new Date(PEAK).toISOString())return {};
  return {'sensor.p1':[{s:'300',lu:s(PEAK)},{s:'7360',lu:s(PEAK+600000)}],'sensor.alfen':[{s:'3.6',lu:s(PEAK)}],'sensor.pv':[{s:'unavailable',lu:s(PEAK)}],'sun.sun':[{s:'below_horizon',lu:s(PEAK)}]};
 });
 await c._loadPeaks();
 const t=text(c._balanceHtml(c._hass,c.config));
 assert.match(t,/Hoe dicht bij de 40 ampère\? 32,0 A hoogste in 8 weken · 80% van 40 A/);
 assert.match(t,/Auto 3,6 kW · Overig in huis 3,8 kW · Zon 0 W \(geschat, zon onder\)/);
 assert.match(t,/min\. 20,0 A/);
 assert.match(t,/niet \(meer\) bewaard\. Gemiddeld over dat uur \(niet hetzelfde moment\): auto 3,5 kW/);
 assert.match(t,/Geen metingen: 168 uur ontbreekt\./);
 assert.match(t,/1 van \d+ uur gemeten/);
 assert.deepEqual([...new Set(calls)].sort(),['history/history_during_period','recorder/statistics_during_period']);
 const n=calls.length;await c._loadPeaks();assert.equal(calls.length,n,'hooguit eens per uur');
});

const RAW=x=>({s:String(x),lu:PEAK/1000});
async function peakText(row,history,config){
 const c=card(async msg=>msg.type==='recorder/statistics_during_period'?{'sensor.p1':[row]}:msg.start_time===new Date(PEAK).toISOString()?history:{});
 Object.assign(c.config,config);
 if(config?.praktijk)c._hass.states[config.praktijk]={state:'0',attributes:{unit_of_measurement:'W'}};
 await c._loadPeaks();return text(c._balanceHtml(c._hass,c.config));
}

test('kaart: tegengestelde richting levert geen combinatie bij de piek',async()=>{
 const t=await peakText({start:PEAK,min:-5900,max:6000},{'sensor.p1':[RAW(-6000)]});
 assert.match(t,/6,0 kW afname/);
 assert.match(t,/Combinatie op het piekmoment onbekend/);
});

test('kaart: gekoppelde praktijksensor zonder waarde heet onbekend',async()=>{
 const t=await peakText({start:PEAK,min:100,max:6000},{'sensor.p1':[RAW(6000)],'sensor.praktijk':[RAW('unavailable')]},{praktijk:'sensor.praktijk'});
 assert.match(t,/Praktijk onbekend · Overig in huis onbekend · Zon onbekend/);
});

test('kaart: bij teruglevering als hoogste piek komt de ruimte uit de afnamepiek',async()=>{
 const t=await peakText({start:PEAK,min:-8000,max:2300},{});
 assert.match(t,/34,8 A hoogste in 8 weken · 87% van 40 A · teruglevering/);
 assert.match(t,/verlaagt eerst de teruglevering/);
 assert.match(t,/Ruimte voor extra afname bij de hoogste gemeten afname \(10,0 A, 2,3 kW\): ongeveer 30,0 A/);
 const only=await peakText({start:PEAK,min:-8000,max:-100},{});
 assert.match(only,/Geen afname gemeten/);
 assert.doesNotMatch(only,/Ruimte voor extra afname/);
});

test('kaart: zonder statistiek geen verzonnen piek',async()=>{
 for(const callWS of [async()=>({}),async()=>{throw new Error('x');}]){
  const c=card(callWS);await c._loadPeaks();
  const t=text(c._balanceHtml(c._hass,c.config));
  assert.match(t,/Geen langetermijnstatistiek voor het P1-vermogen|weekpieken zijn niet op te halen/);
  assert.doesNotMatch(t,/hoogste in 8 weken/);
 }
});

test('kaart: een lagere ruwe meting levert geen combinatie bij de uurpiek',async()=>{
 const t=await peakText({start:PEAK,min:100,max:8000},{'sensor.p1':[RAW(7850)],'sensor.alfen':[{s:'3.6',lu:PEAK/1000}]});
 assert.match(t,/8,0 kW afname/);
 assert.match(t,/Combinatie op het piekmoment onbekend/);
 assert.doesNotMatch(t,/Op dat moment/);
});

test('kaart: later beschikbare statistiek en mislukte aanvragen worden na korte tijd opnieuw opgehaald',async t=>{
 t.after(()=>{clock=NOW;});
 const last=Math.floor(NOW/H)*H-H,old={start:PEAK,min:100,max:4600};
 let rows=[old],fail=false,rawFail=false,n=0;
 const c=card(async msg=>{
  if(msg.type==='recorder/statistics_during_period'){n++;if(fail)throw new Error('x');return {'sensor.p1':rows};}
  if(rawFail)throw new Error('x');
  return msg.start_time===new Date(last).toISOString()?{'sensor.p1':[{s:'8000',lu:last/1000}]}:{};
 });
 const view=async()=>{await c._loadPeaks();return text(c._balanceHtml(c._hass,c.config));};
 assert.match(await view(),/20,0 A hoogste/);
 await view();assert.equal(n,1,'niet meteen opnieuw');
 clock+=2*60*1000;fail=true;
 assert.match(await view(),/20,0 A hoogste/,'mislukte poging wist niets');
 assert.equal(n,2);
 clock+=2*60*1000;fail=false;rawFail=true;rows=[old,{start:last,min:100,max:8000}];
 assert.match(await view(),/34,8 A hoogste/,'later beschikbare piek verschijnt');
 clock+=2*60*1000;rawFail=false;
 assert.match(await view(),/Op dat moment/,'mislukte meetaanvraag opnieuw');
 clock+=2*60*1000;await view();assert.equal(n,4,'volledig resultaat blijft tot het volgende uur');
});

test('kaart: eerste aanvraag mislukt, volgende poging slaagt binnen hetzelfde uur',async t=>{
 t.after(()=>{clock=NOW;});
 let fail=true;
 const c=card(async msg=>{if(fail)throw new Error('x');return msg.type==='recorder/statistics_during_period'?stats:{};});
 await c._loadPeaks();assert.match(c._balPeaks.error,/niet op te halen/);
 clock+=2*60*1000;fail=false;await c._loadPeaks();
 assert.match(text(c._balanceHtml(c._hass,c.config)),/32,0 A hoogste/);
});
