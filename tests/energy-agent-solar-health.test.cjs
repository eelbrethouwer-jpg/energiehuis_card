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
    if(start===boundary-3*DAY){assert.equal(clearDays.size,2);assert.deepEqual(r.blocks.map(b=>b.diffPct),[-20,-20]);assert.match(r.text,/door één week weer/);}
  }
});
test('verschoven zonnige dagen verbergen een daling van 20% niet', async () => {
  // Eerdere jaren: zonnige dagen in de eerste week van elk blok; dit jaar in de tweede week, en alles 20% lager.
  const first=Date.UTC(2027,6,15)-42*DAY;
  const sunny=(t,week)=>{const d=new Date(t),o=Math.floor((Date.UTC(2027,d.getUTCMonth(),d.getUTCDate())-first)/DAY);return o>=0&&o<42&&Math.floor((o%21)/7)===week&&o%7<3;};
  const r=await read(stats(t=>new Date(t).getUTCFullYear()<2027?(sunny(t,0)?1:0.7):(sunny(t,1)?0.8:0.56)));
  assert.equal(r.status,'drop');assert.equal(r.dropPct,20);
});
// Dagpatroon per blok van drie weken: o = dag binnen de beoordeelde zes weken (in elk jaar dezelfde datums).
const offset=t=>{const d=new Date(t);return Math.floor((Date.UTC(2027,d.getUTCMonth(),d.getUTCDate())-(Date.UTC(2027,6,15)-42*DAY))/DAY);};
const inBlock=(t,list)=>{const o=offset(t);return o>=0&&o<42&&list.includes(o%21);};
test('een bewolkte week op de blokgrens geeft geen melding, ook niet met bijna zo zonnige dagen elders', async () => {
  // Per blok 10 kWh rond de grens, 8 kWh minstens een week verderop, verder 5 kWh. Dit jaar is alleen de week rond de grens bewolkt.
  const cloudy=t=>{const o=offset(t);return o>=18&&o<25;};
  for(const elsewhere of [[8,9,10],[9,11,13]]){
    const normal=t=>{const o=offset(t);return o>=0&&o<42&&[18,19,20,21,22,23].includes(o)?1:inBlock(t,elsewhere)?0.8:0.5;};
    const r=await read(stats(t=>new Date(t).getUTCFullYear()===2027&&cloudy(t)?0.5:normal(t)));
    assert.deepEqual(r.blocks.map(b=>b.diffPct),[-20,-20]);assert.equal(r.status,'ok');
  }
});
test('anders verspreide zonnige dagen filteren een daling van 20% niet weg', async () => {
  // Eerdere jaren: drie zonnige dagen in één week per blok; dit jaar verspreid over drie weken. Alles 20% lager.
  for(const spread of [[2,9,16],[0,10,20],[6,7,14]])for(const together of [[0,1,2],[8,9,10],[18,19,20]]){
    const r=await read(stats(t=>new Date(t).getUTCFullYear()<2027?(inBlock(t,together)?1:0.5):(inBlock(t,spread)?0.8:0.4)));
    assert.equal(r.status,'drop',`${spread} / ${together}`);assert.equal(r.dropPct,20);
  }
});
test('verschoven zonnige dagen met verder gelijke dagen verbergen een daling van 20% niet', async () => {
  // Per blok zes zonnige dagen van 10 (eerdere jaren: eerste week; dit jaar: tweede week, 8), verder 5 (dit jaar 4).
  const r=await read(stats(t=>new Date(t).getUTCFullYear()<2027?(inBlock(t,[0,1,2,3,4,5])?1:0.5):(inBlock(t,[7,8,9,10,11,12])?0.8:0.4)));
  assert.deepEqual(r.blocks.map(b=>b.diffPct),[-20,-20]);assert.equal(r.status,'drop');assert.equal(r.dropPct,20);
});
test('een begrenzing die alleen de zonnigste dagen raakt wordt nog gemeld', async () => {
  const r=await read(stats(t=>Math.min(weather(t),t>=NOW-60*DAY?0.8:1)));
  assert.equal(r.status,'drop');assert.equal(r.dropPct,20);
});
test('ook buiten het zomerseizoen worden de laatste zes weken beoordeeld', async () => {
  const now=Date.parse('2027-12-28T12:00:00Z'),span={from:Date.UTC(2025,0,1),to:now};
  const drop=await read(stats(t=>weather(t)*(t>=now-60*DAY?0.8:1),span),now);
  assert.equal(drop.status,'drop');assert.equal(drop.to,'2027-12-27');assert.match(drop.text,/minder zeker/);
  // Uitval vanaf oktober wordt niet verborgen door een goede zomer, en na herstel blijft er geen oude waarschuwing staan.
  const repaired=await read(stats(t=>weather(t)*(t>=Date.UTC(2027,9,1)&&t<Date.UTC(2027,10,1)?0.8:1),span),now);
  assert.equal(repaired.status,'ok');assert.equal(repaired.to,'2027-12-27');
});
test('zonder recente metingen ontbreekt de actuele beoordeling', async () => {
  const now=Date.parse('2027-12-28T12:00:00Z');
  const r=await read(stats(weather,{from:Date.UTC(2025,0,1),to:Date.UTC(2027,9,1)}),now);
  assert.equal(r.status,'insufficient');assert.match(r.reason,/te weinig volledig gemeten dagen/);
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
test('alleen leesopdrachten voor statistieken', async () => {
  const s=socket(stats(weather));await S.readSolarHealth({socket:s,entity:'sensor.pv',now:NOW});
  assert.deepEqual(s.types,['recorder/list_statistic_ids','recorder/statistics_during_period']);
});
