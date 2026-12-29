'use strict';
// Issue #129: een limiet per soort bron, zodat terecht stilstaande sensoren niet als verouderd gelden.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {validateConfig,analyze}=require('../agent/lib.cjs');
const root=path.resolve(__dirname,'..');
const MIN=60000,HOUR=60*MIN;
const NOW=Date.parse('2026-12-12T14:00:00Z');
const iso=t=>new Date(t).toISOString();
const entities={net:'sensor.net',solar:'sensor.solar',practice:'sensor.practice',price:'sensor.price',charger:'sensor.alfen_actief_vermogen_totaal',gasToday:'sensor.gas_vandaag',electricityCostToday:'sensor.kosten_dag'};
const config=validateConfig({homeAssistantUrl:'http://ha.local:8123',entities});
const s=(state,unit,changed,{updated=changed,reported=updated,...attributes}={})=>({state:String(state),attributes:{unit_of_measurement:unit,...attributes},last_changed:iso(changed),last_updated:iso(updated),last_reported:iso(reported)});
const VOLT='sensor.alfen_spanning_l1';
const base=(now=NOW)=>({'sensor.net':s(1500,'W',now-MIN),'sensor.solar':s(200,'W',now-MIN),'sensor.practice':s(300,'W',now-MIN),'sensor.price':s(0.2,'€/kWh',now-MIN),
  'sensor.alfen_actief_vermogen_totaal':s(0,'W',now-MIN),'sensor.gas_vandaag':s(1.4,'m³',now-MIN),'sensor.kosten_dag':s(2,'€',now-MIN)});
const run=(over={},now=NOW,c=config)=>analyze({...base(now),...over},c,now);
const warned=(result,source)=>result.observations.some(o=>o.kind==='data_quality'&&o.source===source);
const idle=(age=5*HOUR)=>({'sensor.alfen_actief_vermogen_totaal':s(0,'W',NOW-age)});

test('criterium 1: een gasdagteller die 3 uur niet verandert blijft bruikbaar en toont de laatste wijziging',()=>{
  const result=run({'sensor.gas_vandaag':s(1.4,'m³',NOW-3*HOUR),'sensor.kosten_dag':s(2,'€',NOW-3*HOUR)});
  assert.equal(result.readings.gasToday.value,1.4);
  assert.equal(result.readings.gasToday.lastChanged,iso(NOW-3*HOUR));
  assert.equal(result.costs.electricityToday,2);
  assert.equal(warned(result,'gasToday'),false);
  assert.equal(run().readings.gasToday.lastChanged,undefined,'een verse waarde heeft geen extra tijdstip nodig');
});
test('criterium 2: gas van gisteren geldt na middernacht niet als vandaag, ook niet als HA de waarde opnieuw meldt',()=>{
  const midnight=Date.parse('2026-12-12T23:00:00Z'),now=midnight+5*MIN;
  for(const reported of [midnight-5*MIN,now-MIN]){
    const result=run({'sensor.gas_vandaag':s(1.4,'m³',midnight-5*MIN,{updated:reported,reported})},now);
    assert.equal(result.readings.gasToday.quality,'stale');
    assert.equal(result.readings.gasToday.value,null);
    assert.equal(warned(result,'gasToday'),true);
  }
  assert.equal(run({'sensor.gas_vandaag':s(0,'m³',midnight+MIN)},now).readings.gasToday.value,0,'nulstelling na middernacht');
  assert.equal(run({'sensor.gas_vandaag':s(0,'m³',midnight-20*HOUR,{updated:midnight+MIN})},now).readings.gasToday.value,0,'nulstelling van 0 naar 0');
  assert.equal(run({'sensor.gas_vandaag':s(0,'m³',midnight-20*HOUR,{reported:now-MIN})},now).readings.gasToday.quality,'stale','0 zonder nulstelling vandaag');
});
test('criterium 3: een stilstaande, bereikbare laadpaal telt als 0 W en het huisverbruik blijft berekenbaar',()=>{
  const result=run({...idle(),[VOLT]:s(231,'V',NOW-2*MIN)});
  assert.equal(result.powerW.charger,0);
  assert.equal(result.powerW.house,1500+200-0-300);
  assert.equal(result.readings.charger.lastChanged,iso(NOW-5*HOUR));
  assert.equal(warned(result,'charger'),false);
});
test('criterium 4: een onbereikbare laadpaal wordt nooit stilzwijgend 0 W',()=>{
  const cases={
    'geen bewijs':{},
    'laadpaal zelf niet beschikbaar':{'sensor.alfen_actief_vermogen_totaal':s('unavailable','W',NOW-MIN),[VOLT]:s(231,'V',NOW-MIN)},
    'spanning niet beschikbaar':{[VOLT]:s('unavailable','V',NOW-MIN),'sensor.alfen_temperatuur':s(21,'°C',NOW-10*MIN)},
    'spanning onbekend':{[VOLT]:s('unknown','V',NOW-MIN)},
    'spanning te oud':{[VOLT]:s(231,'V',NOW-31*MIN)},
    'alleen een afgeleide kosten- of energiesensor':{'sensor.alfen_kosten_vandaag':s(1,'€',NOW-MIN),'sensor.alfen_energie_dag':s(3,'kWh',NOW-MIN)},
    'spanning van een ander apparaat':{'sensor.p1_spanning_l1':s(231,'V',NOW-MIN),'sensor.garage_cupra_born_temperatuur':s(12,'°C',NOW-MIN)}
  };
  for(const [name,over] of Object.entries(cases)){
    const result=run({...idle(),...over});
    assert.equal(result.powerW.charger,null,name);
    assert.equal(result.powerW.house,null,name);
    assert.equal(warned(result,'charger'),true,name);
  }
  // Een laadvermogen boven 0 W houdt 30 minuten, ook als de laadpaal bereikbaar is.
  const charging=run({'sensor.alfen_actief_vermogen_totaal':s(7000,'W',NOW-31*MIN),[VOLT]:s(231,'V',NOW-MIN)});
  assert.equal(charging.readings.charger.quality,'stale');
});
test('criterium 5: een netmeter die ruim 30 minuten niets meldt blijft verouderd; de prijs mag twee uur oud zijn',()=>{
  const old=NOW-31*MIN;
  const result=run({'sensor.net':s(1500,'W',old),'sensor.solar':s(200,'W',old),'sensor.practice':s(300,'W',old),'sensor.price':s(0.2,'€/kWh',NOW-119*MIN)});
  for(const key of ['net','solar','practice'])assert.equal(result.readings[key].quality,'stale',key);
  assert.equal(result.powerW.net,null);
  assert.equal(result.readings.price.value,0.2);
  assert.equal(run({'sensor.price':s(0.2,'€/kWh',NOW-121*MIN)}).readings.price.quality,'stale');
});
test('criterium 6: een eigen sensorMaxAgeMinutes blijft werken',()=>{
  const wide=validateConfig({homeAssistantUrl:'http://ha.local:8123',entities,sensorMaxAgeMinutes:240});
  const result=run({'sensor.net':s(1500,'W',NOW-3*HOUR),'sensor.price':s(0.2,'€/kWh',NOW-3*HOUR)},NOW,wide);
  assert.equal(result.powerW.net,1500);assert.equal(result.readings.price.value,0.2);
});
// De Beta vult alleen een ontbrekende praktijkmeter aan; elke eigen keuze blijft staan.
const METER={practice:'sensor.praktijkruimte_kwh_meter_vermogen'};
for(const [app,file,extra,filled] of [['energy_agent_app','runtime-config.json',{},{}],['energy_agent_beta_app','beta-runtime-config.json',{},METER],['energy_agent_beta_app','beta-runtime-config.json',{practice:'sensor.eigen_praktijk'},{}]])test(`criterium 6: ${app} gebruikt de dagteller als standaard, maar overschrijft een eigen keuze niet${extra.practice?' (eigen praktijkmeter)':''}`,async()=>{
  const yaml=fs.readFileSync(path.join(root,app,'config.yaml'),'utf8');
  assert.equal(JSON.parse(/^  entities_json: '(.*)'$/m.exec(yaml)[1]).gasToday,'sensor.gas_vandaag');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-129-'));
  const own={gasToday:'sensor.gas_vandaag_2',net:'sensor.eigen_net',...extra};
  fs.writeFileSync(path.join(dir,'options.json'),JSON.stringify({ha_token:'synthetisch',home_assistant_url:'http://127.0.0.1:9',entities_json:JSON.stringify(own)}));
  const child=spawn(process.execPath,[path.join(root,app,'start.cjs')],{env:{...process.env,EH_APP_DATA_DIR:dir},stdio:'ignore'});
  const exited=new Promise(resolve=>child.once('exit',resolve));
  try{
    let written=null;
    for(let i=0;i<100&&!written;i++){await new Promise(resolve=>setTimeout(resolve,50));try{written=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));}catch{}}
    assert.deepEqual(written?.entities,{...own,...filled});
  }finally{child.kill();await exited;fs.rmSync(dir,{recursive:true,force:true});}
});
