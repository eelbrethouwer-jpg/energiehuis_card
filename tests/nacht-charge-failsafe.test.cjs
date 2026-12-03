'use strict';
// Failsafe-bewijs voor Slim laden bij ontbrekende data. Alleen rekenen/lezen; geen servicecalls.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,Intl,window:{customCards:[]},customElements:{get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)},HTMLElement:FE};
vm.runInNewContext(src+';globalThis.T={eh17Plan,eh17Charge,eh20ControlStatus,eh24ChargeReading,eh24ChargeLimit,EH_DEFAULTS}',ctx);
const {eh17Plan,eh17Charge,eh20ControlStatus,eh24ChargeReading,eh24ChargeLimit,EH_DEFAULTS}=ctx.T;
const H=3600000,t0=Date.UTC(2026,11,3,22),now=new Date(t0+5*60000),dep=new Date(t0+10*H).toISOString();
const prices=Array.from({length:10},(_,i)=>({t:new Date(t0+i*H).toISOString(),p:.2}));

test('Laadbediening staat standaard uit en blokkeert dan elke actie',()=>{
 assert.equal(EH_DEFAULTS.charge_control_enabled,false);
 for(const a of ['start','pause'])assert.equal(eh20ControlStatus({states:{},callService(){throw new Error('mag niet');}},{...EH_DEFAULTS},a).ready,false);
});
const nowMs=Date.now();
const fresh=()=>new Date().toISOString();
const base=()=>({
 c:{...EH_DEFAULTS,charge_control_enabled:true,charge_start_script:'script.start',charge_pause_script:'script.pause'},
 h:{callService(){},connection:{connected:true},states:{
  'script.start':{state:'off'},'script.pause':{state:'off'}}}});
test('Start geblokkeerd bij ontbrekende, onbeschikbare, verouderde of toekomstige P1/Alfen-meting',()=>{
 const mk=(over)=>{const {c,h}=base();h.states[c.net]={state:'500',last_updated:fresh()};h.states[c.laden]={state:'0',last_updated:fresh()};over(h,c);return eh20ControlStatus(h,c,'start');};
 assert.equal(mk(()=>{}).ready,true,'controlegeval: met verse metingen wel gereed');
 assert.equal(mk((h,c)=>{delete h.states[c.net];}).ready,false);
 assert.equal(mk((h,c)=>{h.states[c.laden].state='unavailable';}).ready,false);
 assert.equal(mk((h,c)=>{h.states[c.laden].state='unknown';}).ready,false);
 assert.equal(mk((h,c)=>{h.states[c.net].last_updated=new Date(Date.now()-2*60000).toISOString();}).ready,false);
 assert.equal(mk((h,c)=>{h.states[c.net].last_updated=new Date(Date.now()+10*60000).toISOString();}).ready,false);
 assert.equal(mk((h,c)=>{h.states[c.net].last_updated='kapot';}).ready,false);
 assert.equal(mk((h)=>{h.connection.connected=false;}).ready,false);
 assert.equal(mk((h)=>{h.states['script.start'].state='unavailable';}).ready,false);
 assert.equal(mk((h,c)=>{c.charge_pause_script='script.start';}).ready,false,'start en pauze moeten verschillen');
 assert.equal(mk((h,c)=>{c.charge_start_script='switch.alfen';}).ready,false,'alleen script.*-entiteiten');
});
test('Onbekende huisbelasting: 2000 W aangenomen, gemarkeerd, en nooit boven de 1x40 A-grens van dat scenario',()=>{
 const limit=eh24ChargeLimit({});
 assert.equal(limit.houseKnown,false);
 const p=eh17Plan(prices,now,dep,35,22,'slim',{});
 assert.equal(p.error,null);assert.equal(p.houseKnown,false);
 for(const s of p.selected){assert.ok(s.wallKw<=limit.maxKw+1e-9);assert.ok(s.wallKw*1000/230+2000/230+2<=40+1e-9);}
});
test('Geen aanname dat de auto vol is: ontbrekende SOC valt terug op de configuratie-behoefte (30 kWh), niet op 0',()=>{
 const c={...EH_DEFAULTS};
 for(const soc of [undefined,'unavailable','unknown']){
  const h={states:soc===undefined?{}:{[c.cupra]:{state:soc,attributes:{},last_updated:new Date().toISOString()}}};
  const html=eh17Charge(h,c,{_targetSoc:80,_departure:new Date(Date.now()+10*H).toISOString(),_simNeed:null,_simPower:null});
  assert.match(html,/Nog 30,0 kWh te laden/,'soc='+soc);
  assert.doesNotMatch(html,/Nog 0,0 kWh|0,0 van 0,0/);
 }
 const full=eh17Charge({states:{[c.cupra]:{state:'100',attributes:{},last_updated:new Date().toISOString()}}},c,{_targetSoc:80,_departure:new Date(Date.now()+10*H).toISOString(),_simNeed:null,_simPower:null});
 assert.match(full,/Controleer de gewenste laadbehoefte/,'bereikte doel geeft geen plan');
});
test('Ongeldige behoefte of vermogen (NaN, tekst, negatief, >100 kWh): fout en geen tijdvakken',()=>{
 for(const [need,kw] of [[NaN,7.4],['abc',7.4],[-5,7.4],[0,7.4],[101,7.4],[30,NaN],[30,0],[30,-3]]){
  const p=eh17Plan(prices,now,dep,need,kw,'slim',{houseW:500});
  assert.ok(p.error,JSON.stringify([need,kw]));assert.equal(p.selected.length,0);assert.equal(p.totalKwh,0);
 }
});
test('Ontbrekende prijzen: geen plan op verzonnen prijzen; gedeeltelijke prijzen geven partial met rest',()=>{
 assert.ok(eh17Plan([],now,dep,30,7.4,'slim',{houseW:500}).error);
 assert.ok(eh17Plan(prices.map(p=>({t:p.t,p:null})),now,dep,30,7.4,'slim',{houseW:500}).error);
 const some=eh17Plan(prices.slice(0,2),now,dep,30,7.4,'slim',{houseW:500});
 assert.equal(some.error,null);assert.ok(some.remaining>5,'de rest blijft zichtbaar onbekend/ongeladen');
});
test('Prijseenheid buiten bereik (centen) wordt niet stilzwijgend omgerekend',()=>{
 const p=eh17Plan(prices.map(x=>({t:x.t,p:25})),now,dep,30,7.4,'slim',{houseW:500});
 assert.match(p.error,/prijseenheid/);assert.equal(p.selected.length,0);
});
test('Zonneladen zonder PV-prognose of zonder verkoopprijs: geen plan resp. onbekende kosten, nooit 0',()=>{
 assert.ok(eh17Plan(prices,now,dep,10,7.4,'sun',{houseW:500}).error);
 const solar=prices.map(x=>({t:Date.parse(x.t),pv:6}));
 const p=eh17Plan(prices,now,dep,10,7.4,'sun',{houseW:500,solar});
 assert.equal(p.cost,null);
});
test('Meetkwaliteit van de Alfen/huis-sensor: verouderd, toekomst, negatief, ontbrekend, ongeldig => geen waarde',()=>{
 const mk=(state,age)=>({states:{x:{state,last_updated:new Date(Date.now()-age).toISOString(),attributes:{unit_of_measurement:'W'}}}});
 assert.equal(eh24ChargeReading(mk('3000',0),'x').quality,'measured');
 assert.equal(eh24ChargeReading(mk('3000',20*60000),'x').watts,null);
 assert.equal(eh24ChargeReading(mk('3000',-20*60000),'x').watts,null);
 assert.equal(eh24ChargeReading(mk('-300',0),'x').watts,null);
 assert.equal(eh24ChargeReading(mk('unavailable',0),'x').watts,null);
 assert.equal(eh24ChargeReading({states:{}},'x').quality,'missing');
});
test('Zwaar belaste woning laat geen laadplan boven 1x40 A toe (huis 9 kW => fout)',()=>{
 const p=eh17Plan(prices,now,dep,30,22,'slim',{houseW:9000});
 assert.ok(p.error);assert.equal(p.selected.length,0);
});
