'use strict';
// Gezondheidscheck zonnepanelen met nagebootste uurstatistieken.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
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
const socket=(rows,unit='W')=>({types:[],async request(type,params){this.types.push(type);return type==='recorder/list_statistic_ids'?[{statistic_id:'sensor.pv',statistics_unit_of_measurement:unit}]:{'sensor.pv':rows.filter(r=>r.start>=Date.parse(params.start_time)&&r.start<Date.parse(params.end_time))};}});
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
test('één bewolkte week over de grens van de twee periodes geeft geen melding', async () => {
  // Per blok drie heldere dagen, allemaal rond de grens; de overige dagen 80%. Dit jaar zijn alleen die week de heldere dagen bewolkt.
  const boundary=Date.UTC(2027,6,15)-21*DAY;
  for(let start=boundary-6*DAY;start<=boundary;start+=DAY){
    const clear=t=>{const d=new Date(t),offset=Math.floor((Date.UTC(2027,d.getUTCMonth(),d.getUTCDate())-start)/DAY);return offset>=0&&offset<7&&offset!==3;};
    const clearDays=new Set();for(let t=start;t<start+7*DAY;t+=DAY)if(clear(t))clearDays.add(t<boundary?'eerste':'tweede');
    const r=await read(stats(t=>clear(t)&&!(t>=start&&t<start+7*DAY)?1:0.8));
    assert.equal(r.status,'ok',new Date(start).toISOString());
    if(start===boundary-3*DAY){assert.equal(clearDays.size,2);assert.deepEqual(r.blocks.map(b=>b.diffPct),[-20,-20]);assert.match(r.text,/Zonder één week/);}
  }
});
test('de seizoensbeoordeling houdt gedurende de winter alle vijf referentiejaren', async () => {
  const rows=stats(weather,{from:Date.UTC(2022,0,1),to:Date.UTC(2028,3,1)});
  const autumn=await read(rows,Date.parse('2027-10-01T12:00:00Z'));
  assert.deepEqual(autumn.blocks.map(b=>b.years),[[2026,2025,2024,2023,2022],[2026,2025,2024,2023,2022]]);
  for(const now of ['2027-12-28T12:00:00Z','2028-03-31T12:00:00Z'])assert.deepEqual((await read(rows,Date.parse(now))).blocks,autumn.blocks,now);
});
test('een opgeslagen waarschuwing wordt als verouderd gemarkeerd', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'solar-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config={entities:{solar:'sensor.pv'}};let now=NOW;
  const beta=new BetaPredictive({dir,config,history:{data:{hours:{}}},clock:()=>now});
  beta.state.solarHealth={at:new Date(NOW).toISOString(),status:'drop',entity:'sensor.pv',blocks:[]};
  const view=()=>beta.solarHealthView();
  now=NOW+36*H;assert.equal(view().stale,undefined);
  now=NOW+37*H;assert.match(view().staleReason,/niet meer bijgewerkt/);
  now=NOW;config.entities.solar='sensor.anders';assert.match(view().staleReason,/zonnesensor is sindsdien gewijzigd/);
  config.entities.solar='sensor.pv';config.predictive={importHistory:false};assert.match(view().staleReason,/import staat uit/);assert.equal(view().stale,true);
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
