'use strict';
// Voordeligste startmoment voor wasmachine en vaatwasser, nagerekend op vaste prijzen (verzonnen).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PROGRAMS,applianceAdvice}=require('../agent/predictive/appliance-advice.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const {page}=require('../agent/beta/beta-ui.cjs');
const {History}=require('../agent/energy/history.cjs');
const {validateConfig}=require('../agent/lib.cjs');
const HOUR=3600e3,at=s=>Date.parse(s);
const NOW=at('2027-01-04T19:00:00Z');                                        // maandag 20:00 in Nederland
// Uurprijzen vanaf NOW: € 0,30, behalve morgen 08:00-09:00 (€ 0,10) en 09:00-10:00 (€ 0,12) Nederlandse tijd.
const price=t=>t===at('2027-01-05T07:00:00Z')?0.10:t===at('2027-01-05T08:00:00Z')?0.12:0.30;
const slots=(hours,f=price)=>Array.from({length:hours},(_,i)=>({start:NOW+i*HOUR,durationMinutes:60,priceEurKwh:f(NOW+i*HOUR)}));
const pick=(r,id)=>r.programs.find(p=>p.id===id);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('voordeligste start morgenochtend en verschil in euro kloppen met de handberekening',()=>{
  const r=applianceAdvice({now:NOW,known:slots(24)});
  assert.equal(r.date,'2027-01-05');assert.equal(r.automaticAction,false);assert.equal(r.programs.length,PROGRAMS.length);
  // Vaatwasser kort: 1,1 kWh in 60 minuten. Start 08:00: 1,1 × 0,10 = € 0,11. Nu: 1,1 × 0,30 = € 0,33. Verschil € 0,22.
  const v=pick(r,'vaat-kort');
  assert.equal(v.startAt,'2027-01-05T07:00:00.000Z');assert.equal(v.readyAt,'2027-01-05T08:00:00.000Z');
  close(v.costEur,0.11);close(v.nowCostEur,0.33);close(v.savingEur,0.22);assert.equal(v.complete,true);
  // Wasmachine kort: 0,35 kWh in 45 minuten, geheel in het uur van € 0,10: € 0,035. Nu € 0,105.
  const w=pick(r,'was-kort');close(w.costEur,0.035);close(w.savingEur,0.07);
  // Wasmachine eco: 0,8 kWh in 195 minuten. Start 08:00: 60 min × 0,10 + 60 min × 0,12 + 75 min × 0,30 = 35,7 ct-minuten.
  // Een start van 06:45 bevat dezelfde twee goedkope uren plus 75 minuten € 0,30: gelijke kosten, dus de vroegste start.
  const e=pick(r,'was-eco');
  assert.equal(e.startAt,'2027-01-05T05:45:00.000Z');close(e.costEur,0.8*(60*0.10+60*0.12+75*0.30)/195);
});

test('een verschil van enkele centen of in het nadeel wordt niet weggerond',()=>{
  const r=applianceAdvice({now:NOW,known:slots(24,t=>t===NOW?0.05:0.08)}),v=pick(r,'vaat-kort');
  close(v.savingEur,1.1*(0.05-0.08));assert.ok(v.savingEur<0,'nu starten is goedkoper');
  assert.equal(v.startAt,'2027-01-05T05:00:00.000Z');
});

test('ontbrekende prijzen worden niet verzonnen',()=>{
  // Bekend tot 00:00: niets over morgenochtend.
  const none=pick(applianceAdvice({now:NOW,known:slots(4)}),'vaat-kort');
  assert.equal(none.status,'prices_missing');assert.equal(none.costEur,undefined);
  // Bekend tot 08:00: alleen starts die helemaal gedekt zijn, met de melding dat de ochtend onvolledig is.
  const part=pick(applianceAdvice({now:NOW,known:slots(12)}),'vaat-kort');
  assert.equal(part.status,'ok');assert.equal(part.complete,false);assert.equal(part.startAt,'2027-01-05T05:00:00.000Z');
  // Geen prijs voor nu: wel een startmoment, geen verschil.
  const later=pick(applianceAdvice({now:NOW,known:slots(24).slice(1)}),'vaat-kort');
  assert.equal(later.status,'ok');assert.equal(later.savingEur,null);
  assert.equal(pick(applianceAdvice({now:NOW,priceProblem:'Sensor ontbreekt.'}),'was-60').reason,'Sensor ontbreekt.');
});

test('voor 06:00 is het de ochtend van vandaag; zomer- en wintertijd tellen in Nederlandse tijd',()=>{
  assert.equal(applianceAdvice({now:at('2027-01-05T01:00:00Z')}).window.from,'2027-01-05T05:00:00.000Z');
  assert.equal(applianceAdvice({now:at('2027-01-05T07:00:00Z')}).window.from,'2027-01-06T05:00:00.000Z');
  assert.equal(applianceAdvice({now:at('2027-03-27T19:00:00Z')}).window.from,'2027-03-28T04:00:00.000Z');
});

test('de Beta levert het advies uit de prijssensor en de pagina toont het zonder iets te schakelen',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-appl-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const beta=new BetaPredictive({dir,config:validateConfig({homeAssistantUrl:'http://homeassistant:8123',entities:{price:'sensor.prijs'}}),history:new History(null),clock:()=>NOW});
  assert.equal(beta.payload().appliances,null);
  const forecast=slots(24).map(s=>({datetime:new Date(s.start).toISOString(),price:s.priceEurKwh}));
  const payload=beta.tick({'sensor.prijs':{state:'0.30',last_updated:new Date(NOW).toISOString(),attributes:{unit_of_measurement:'EUR/kWh',forecast}}});
  close(pick(payload.appliances,'vaat-kort').savingEur,0.22);
  assert.match(page,/Wasmachine en vaatwasser/);assert.match(page,/De app schakelt niets/);assert.match(page,/goedkoper dan nu starten/);
});
