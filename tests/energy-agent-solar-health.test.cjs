'use strict';
// Gezondheidscheck zonnepanelen met nagebootste uurstatistieken.
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../agent/beta/solar-health.cjs');
const H=3600e3,DAY=24*H;
const NOW=Date.parse('2027-07-15T12:00:00Z');
// Uurvermogen in W: een klokvorm rond 11:30 UTC, maal een factor per dag (weer en eventueel verlies).
function stats(factor,{from=Date.UTC(2025,0,1),to=NOW,hole=()=>false}={}){
  const out=[];
  for(let t=from;t<to;t+=H){const h=new Date(t).getUTCHours(),shape=Math.max(0,Math.cos((h+0.5-11.5)/8*Math.PI/2));if(!hole(t))out.push({start:t,mean:4000*shape*factor(t)});}
  return out;
}
// Wisselvallig weer: elke vierde dag helder, de rest lager.
const weather=t=>[1,0.5,0.3,0.7][Math.floor(t/DAY)%4];
const socket=(rows,unit='W')=>({types:[],async request(type){this.types.push(type);return type==='recorder/list_statistic_ids'?[{statistic_id:'sensor.pv',statistics_unit_of_measurement:unit}]:{'sensor.pv':rows};}});
const read=(rows,now=NOW,unit)=>S.readSolarHealth({socket:socket(rows,unit),entity:'sensor.pv',now});

test('een daling van 20% die aanhoudt wordt gemeld', async () => {
  const since=NOW-60*DAY,r=await read(stats(t=>weather(t)*(t>=since?0.8:1)));
  assert.equal(r.status,'drop');assert.equal(r.dropPct,20);assert.match(r.text,/20% minder/);assert.deepEqual(r.blocks.map(b=>b.years),[[2026,2025],[2026,2025]]);
});
test('zonder daling geen melding; een bewolkte week ook niet', async () => {
  assert.equal((await read(stats(weather))).status,'ok');
  const r=await read(stats(t=>t>=NOW-7*DAY?0.2:weather(t)));
  assert.equal(r.status,'ok');assert.deepEqual(r.blocks.map(b=>b.diffPct),[0,0]);
});
test('een daling in alleen de laatste drie weken is nog niet blijvend', async () => {
  const r=await read(stats(t=>weather(t)*(t>=NOW-21.5*DAY?0.8:1)));
  assert.equal(r.status,'ok');assert.match(r.text,/nog geen blijvende daling/);
});
test('zonder eerder jaar, met gaten of met een onbekende eenheid wordt niets beweerd', async () => {
  assert.match((await read(stats(weather,{from:Date.UTC(2027,0,1)}))).reason,/geen eerder jaar/);
  const gaps=await read(stats(weather,{hole:t=>t>=NOW-30*DAY&&new Date(t).getUTCHours()===12}));
  assert.equal(gaps.status,'insufficient');assert.match(gaps.reason,/te weinig volledig gemeten dagen/);
  assert.match((await read(stats(weather),NOW,'Wh')).reason,/verwacht W of kW/);
  assert.equal((await S.readSolarHealth({socket:socket([]),entity:null,now:NOW})).status,'insufficient');
});
test('buiten maart t/m september blijft de laatste periode van het seizoen staan', () => {
  const end=iso=>new Date(S.seasonEnd(Date.parse(iso))).toISOString().slice(0,10);
  assert.equal(end('2027-12-27T12:00:00Z'),'2027-10-01');assert.equal(end('2027-02-10T12:00:00Z'),'2026-10-01');
  assert.equal(end('2027-04-11T12:00:00Z'),'2026-10-01');assert.equal(end('2027-04-12T12:00:00Z'),'2027-04-12');
});
test('alleen leesopdrachten voor statistieken', async () => {
  const s=socket(stats(weather));await S.readSolarHealth({socket:s,entity:'sensor.pv',now:NOW});
  assert.deepEqual(s.types,['recorder/list_statistic_ids','recorder/statistics_during_period']);
});
