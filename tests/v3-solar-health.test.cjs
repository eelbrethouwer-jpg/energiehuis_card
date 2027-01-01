'use strict';
// Gezondheidscheck zonnepanelen (echte bundel in een vm, nagebootste dagstatistiek).
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const NOW=new Date(2026,6,15,10,0).getTime();
class FakeDate extends Date{constructor(...a){if(a.length)super(...a);else super(NOW);}static now(){return NOW;}}
const registry=new Map();
const ctx={console,Date:FakeDate,Math,Map,Set,Array,Object,Number,String,JSON,Intl,Promise,
 window:{customCards:[],navigator:{onLine:true},addEventListener(){}},
 customElements:{get:n=>registry.get(n),define:(n,x)=>registry.set(n,x)},
 HTMLElement:class{attachShadow(){this.shadowRoot={innerHTML:'',addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[]};return this.shadowRoot;}}};
vm.runInNewContext(source+'\n;globalThis.API={ehZgDays,ehZgAssess,ehZgHtml,EnergiehuisCard};',ctx);
const {ehZgDays,ehZgAssess,ehZgHtml,EnergiehuisCard}=ctx.API;

const ID='sensor.pv';
const h={states:{[ID]:{attributes:{unit_of_measurement:'kWh'}}}};
// Drie jaar dagopbrengst met seizoen en wisselend weer; factor past een dag aan (leeftijd in dagen).
function rows(factor=()=>1,now=NOW,years=3){
 const out=[],n=new Date(now);
 for(let age=years*365+70;age>=1;age--){
  const d=new Date(n.getFullYear(),n.getMonth(),n.getDate()-age);
  const season=14-10*Math.cos(2*Math.PI*(d.getMonth()*30.4+d.getDate()+10)/365);
  const weather=[1,.55,.95,.3,.8,.98,.45][age%7];
  const kwh=season*weather*factor(age);
  if(kwh!==null&&factor(age)!==null)out.push({start:d.getTime(),change:kwh});
 }
 return out;
}
const assess=(factor,now=NOW,years)=>ehZgAssess(ehZgDays({[ID]:rows(factor,now,years)},ID,h),new Date(now));
const html=result=>ehZgHtml({_ehZg:{result}});

test('een nagebootste daling van 20% over negen weken wordt gemeld',()=>{
 const r=assess(age=>age<=63?.8:1);
 assert.equal(r.status,'drop');
 assert.match(html(r),/role="alert"/);
 assert.match(html(r),/Blijvende daling/);
});
test('een bewolkte week geeft geen melding',()=>{
 const r=assess(age=>age<=7?.2:1);
 assert.equal(r.status,'ok');
 assert.doesNotMatch(html(r),/role="alert"/);
});
test('een bewolkte week over de periodegrens geeft geen vals alarm',()=>{
 // Alle jaren 12 kWh, met in eerdere jaren zeven zonnige dagen (20 kWh) rond de grens; dit jaar was die week bewolkt.
 const n=new Date(NOW),days=new Map();
 for(let y=0;y<=3;y++)for(let age=1;age<=70;age++){
  const d=new Date(n.getFullYear()-y,n.getMonth(),n.getDate()-age);
  days.set(d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate(),y&&age>=26&&age<=32?20:12);
 }
 assert.notEqual(ehZgAssess(days,n).status,'drop');
});
test('waar een bewolkte week ook valt, zij alleen geeft nooit een melding',()=>{
 for(let start=1;start<=70;start++)assert.notEqual(assess(age=>age>=start&&age<start+7?.2:1).status,'drop','week vanaf dag '+start);
});
test('normaal jaar is in orde; een daling van alleen de laatste vier weken is nog niet blijvend',()=>{
 assert.equal(assess().status,'ok');
 const r=assess(age=>age<=28?.8:1);
 assert.equal(r.status,'watch');
 assert.match(html(r),/Nog geen blijvende daling/);
});
test('winter, ontbrekend vorig jaar en ontbrekende metingen geven geen oordeel',()=>{
 assert.equal(assess(age=>age<=56?.8:1,new Date(2026,11,29,10).getTime()).status,'season');
 assert.equal(assess(undefined,NOW,0).status,'history');
 assert.equal(assess(age=>age<=20?null:1).status,'recent');
});
test('de eerste dag na een gat telt niet mee en Wh wordt omgerekend',()=>{
 const day=n=>new Date(2026,5,n).getTime();
 const wh={states:{[ID]:{attributes:{unit_of_measurement:'Wh'}}}};
 const days=ehZgDays({[ID]:[{start:day(1),change:1000},{start:day(2),change:2000},{start:day(5),change:90000},{start:day(6),change:3000}]},ID,wh);
 assert.deepEqual([...days.values()],[2,3]);
});
test('de kaart leest alleen dagstatistiek, één keer per dag, en toont de melding in het zonpaneel',async()=>{
 const calls=[],card=Object.create(EnergiehuisCard.prototype);
 Object.defineProperty(card,'isConnected',{value:true});
 card.config={pv_total_energy:ID};card._schedule=()=>{};
 card._hass={states:h.states,callWS:async m=>{calls.push(m);return {[ID]:rows(age=>age<=63?.8:1)};}};
 await card._ehZgLoad();await card._ehZgLoad();
 assert.equal(calls.length,1);
 assert.equal(calls[0].type,'recorder/statistics_during_period');
 assert.equal(calls[0].period,'day');
 assert.match(ehZgHtml(card),/Blijvende daling/);
 card._ehZg=null;card._hass={states:h.states,callWS:async()=>{throw Error('x');}};
 await card._ehZgLoad();
 assert.match(ehZgHtml(card),/niet beschikbaar/);
});
test('te weinig zonnige dagen in beide perioden geeft geen melding',()=>{
 // Eerdere jaren vijf zonnige dagen (20 kWh) per periode, dit jaar één tot vier; verder bewolkt (12 kWh).
 const n=new Date(NOW);
 // Zonder één zonnige dag is bewolking niet van een defect te onderscheiden; dat geval staat niet in deze test.
 for(let sunny=1;sunny<=4;sunny++){
  const days=new Map();
  for(let y=0;y<=3;y++)for(let age=1;age<=63;age++){
   const d=new Date(n.getFullYear()-y,n.getMonth(),n.getDate()-age),i=(age-1)%35;
   days.set(d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate(),i<(y?5:sunny)?20:12);
  }
  const r=ehZgAssess(days,n);
  assert.equal(r.status,sunny<4?'unsure':'ok',sunny+' zonnige dagen');
  assert.doesNotMatch(html(r),/role="alert"/);
  if(sunny<4)assert.match(html(r),/te weinig zonnige dagen/);
 }
});
test('een tijdelijk ontbrekende eenheid wordt niet als dagresultaat bewaard',async()=>{
 const calls=[],card=Object.create(EnergiehuisCard.prototype);
 Object.defineProperty(card,'isConnected',{value:true});
 card.config={pv_total_energy:ID};card._schedule=()=>{};
 const callWS=async m=>{calls.push(m);return {[ID]:rows(age=>age<=63?.8:1)};};
 const gone={states:{[ID]:{state:'unavailable',attributes:{}}}};
 card._hass={states:gone.states,callWS};
 await card._ehZgLoad();
 assert.equal(calls.length,0);
 assert.match(ehZgHtml(card),/wacht op de zonne-energiesensor/);
 card._hass={states:h.states,callWS};
 await card._ehZgLoad();
 assert.equal(calls.length,1);
 assert.match(ehZgHtml(card),/Blijvende daling/);
 // Valt de sensor daarna even weg, dan blijft het resultaat van vandaag staan.
 card._hass={states:gone.states,callWS};
 await card._ehZgLoad();
 card._hass={states:h.states,callWS};
 await card._ehZgLoad();
 assert.equal(calls.length,1);
 assert.match(ehZgHtml(card),/Blijvende daling/);
});
