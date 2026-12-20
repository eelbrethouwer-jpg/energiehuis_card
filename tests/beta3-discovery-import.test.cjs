'use strict';
// Beta 0.5.0-beta.3: sensorherkenning, idempotente import uit langetermijnstatistieken (echte lokale WebSocket-server), upgrade van beta.2 en het bevindingenregister.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {discover,effectiveMapping}=require('../agent/beta/entity-discovery.cjs');
const {StatsSocket}=require('../agent/beta/ha-ws-readonly.cjs');
const {importStatistics}=require('../agent/beta/stats-import.cjs');
const {History}=require('../agent/energy/history.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const {FINDINGS}=require('../agent/beta/findings.cjs');
const ROOT=path.resolve(__dirname,'..'),H=3600e3,DAY=24*H,NOW=Date.parse('2026-12-20T10:20:00Z'),iso=ms=>new Date(ms).toISOString();
const S=(id,state,a={})=>[id,{entity_id:id,state:String(state),attributes:a,last_updated:iso(NOW-60000)}];
const STATES=Object.fromEntries([S('sensor.garage_cupra_born_accuniveau',41,{unit_of_measurement:'%'}),S('sensor.garage_cupra_born_laaddoel',80,{unit_of_measurement:'%'}),S('sensor.garage_cupra_born_kilometerstand',12840,{unit_of_measurement:'km'}),
  S('sensor.garage_cupra_born_batterijcapaciteit',58.95,{unit_of_measurement:'kWh'}),S('sensor.garage_cupra_born_laatste_update',iso(NOW-2*H),{device_class:'timestamp'}),S('sensor.garage_cupra_born_stekkerstatus','connected'),
  S('sensor.alfen_actief_vermogen_totaal',0,{unit_of_measurement:'W'}),S('sensor.cupra_extra_capaciteit_pct',77,{unit_of_measurement:'%'}),S('sensor.keuken_temp',20,{unit_of_measurement:'°C'})]);

test('herkenning: standaard-id\'s en naam+eenheid worden gekoppeld; verkeerde eenheid en vreemde sensoren niet', () => {
  const d=discover(STATES);
  assert.equal(d.mapping.socPct,'sensor.garage_cupra_born_accuniveau');assert.equal(d.mapping.targetPct,'sensor.garage_cupra_born_laaddoel');assert.equal(d.mapping.odometerKm,'sensor.garage_cupra_born_kilometerstand');
  assert.equal(d.mapping.capacityKwh,'sensor.garage_cupra_born_batterijcapaciteit');assert.equal(d.mapping.lastContact,'sensor.garage_cupra_born_laatste_update');assert.equal(d.mapping.plugState,'sensor.garage_cupra_born_stekkerstatus');assert.equal(d.mapping.alfenPowerW,'sensor.alfen_actief_vermogen_totaal');
  assert.ok(!Object.values(d.mapping).includes('sensor.cupra_extra_capaciteit_pct'),'een percentage is geen kWh-capaciteit');assert.ok(!Object.values(d.mapping).includes('sensor.keuken_temp'));
  assert.ok(d.unmapped.includes('availableKwh'),'ontbrekende rollen blijven zichtbaar ongekoppeld');assert.equal(d.roles.socPct.chosen.confidence,'hoog');
});
test('dubbelzinnige kandidaten worden niet gekozen; handmatige koppeling gaat altijd voor en een ontbrekende entiteit wordt gemeld', () => {
  const two=Object.fromEntries([S('sensor.cupra_born_beschikbare_energie_a',20,{unit_of_measurement:'kWh'}),S('sensor.cupra_born_beschikbare_energie_b',21,{unit_of_measurement:'kWh'})]);
  const d=discover(two);assert.equal(d.mapping.availableKwh,undefined);assert.equal(d.roles.availableKwh.ambiguous,true);assert.ok(d.notes.some(n=>/even goede kandidaten/.test(n)));
  const auto=discover(STATES),eff=effectiveMapping(auto,{socPct:'sensor.mijn_eigen_soc',capacityKwh:'sensor.bestaat_niet',odometerKm:''},{...STATES,'sensor.mijn_eigen_soc':{}});
  assert.equal(eff.mapping.socPct,'sensor.mijn_eigen_soc');assert.equal(eff.source.socPct,'handmatig');assert.equal(eff.mapping.odometerKm,undefined,'een lege waarde schakelt een rol uit');assert.ok(eff.problems.some(p=>/bestaat niet/.test(p)));assert.equal(eff.source.targetPct,'automatisch');
});

// ---- nep-Home Assistant met een echte WebSocket (alleen de twee leesopdrachten voor statistieken)
function wsServer(stats){
  const log=[],srv=http.createServer();
  srv.on('upgrade',(req,sock)=>{
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
    const send=o=>{const b=Buffer.from(JSON.stringify(o));let h;if(b.length<126)h=Buffer.from([0x81,b.length]);else if(b.length<65536)h=Buffer.from([0x81,126,b.length>>8,b.length&255]);else{h=Buffer.alloc(10);h[0]=0x81;h[1]=127;h.writeBigUInt64BE(BigInt(b.length),2);}sock.write(Buffer.concat([h,b]));};
    let buf=Buffer.alloc(0);send({type:'auth_required'});
    sock.on('data',d=>{buf=Buffer.concat([buf,d]);for(;;){
      if(buf.length<2)return;let len=buf[1]&127,off=2;if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4;}if(buf.length<off+4+len)return;
      const op=buf[0]&15,mask=buf.subarray(off,off+4),pay=Buffer.from(buf.subarray(off+4,off+4+len));for(let i=0;i<len;i++)pay[i]^=mask[i%4];buf=buf.subarray(off+4+len);
      if(op===8){sock.end();return;}if(op!==1)continue;
      const m=JSON.parse(pay.toString());log.push(m.type==='auth'?{type:'auth'}:m);
      if(m.type==='auth')return send(m.access_token==='geheim'?{type:'auth_ok'}:{type:'auth_invalid'});
      const ok=r=>send({id:m.id,type:'result',success:true,result:r});
      if(m.type==='recorder/list_statistic_ids')return ok(stats.ids);
      if(m.type==='recorder/statistics_during_period')return ok(Object.fromEntries(m.statistic_ids.map(id=>[id,(stats.rows[id+'|'+m.period]||[])])));
      send({id:m.id,type:'result',success:false,error:{code:'unknown_command'}});}});sock.on('error',()=>{});
  });
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({url:`ws://127.0.0.1:${srv.address().port}/api/websocket`,log,close:()=>srv.close()})));
}
const PRICE='sensor.zonneplan_current_hourly_electricity_tariff',ECM='sensor.kosten_zonneplan_stroom_maand',GCM='sensor.gas_kosten_maand';
function fixture(){
  const rows={},from=Math.floor((NOW-10*DAY)/H)*H;
  rows[PRICE+'|hour']=Array.from({length:48},(_,i)=>({start:from+i*H,end:from+(i+1)*H,mean:2400000+i*1000}));          // 1e-7 euro
  rows[ECM+'|month']=[{start:Date.parse('2026-09-01T00:00:00+02:00'),max:70},{start:Date.parse('2026-10-01T00:00:00+02:00'),max:90},{start:Date.parse('2026-11-01T00:00:00+01:00'),max:112}];
  rows[GCM+'|month']=[{start:Date.parse('2026-09-01T00:00:00+02:00'),max:10},{start:Date.parse('2026-10-01T00:00:00+02:00'),max:30},{start:Date.parse('2026-11-01T00:00:00+01:00'),max:140},{start:Date.parse('2026-12-01T00:00:00+01:00'),max:50}];
  return {ids:[{statistic_id:PRICE,statistics_unit_of_measurement:'EUR/kWh',has_mean:true},{statistic_id:ECM,statistics_unit_of_measurement:'EUR',has_sum:false,has_mean:true},{statistic_id:GCM,statistics_unit_of_measurement:'EUR',has_mean:true}],rows};
}
const ENT={price:PRICE,electricityCostMonth:ECM,gasCostMonth:GCM};
test('import: prijs- en maandstatistieken worden overgenomen, idempotent, zonder bestaande metingen te overschrijven; cumulatieve sensoren en lopende maand worden overgeslagen', async () => {
  const s=await wsServer(fixture());
  try{
    const sock=await new StatsSocket({url:s.url,token:'geheim'}).connect(),hist=new History(null,{retentionDays:400,clock:()=>NOW});
    const live=Math.floor((NOW-10*DAY)/H)*H+3*H;hist.setQuarter('price',live,0.99);                                   // een bestaande live meting
    const r1=await importStatistics({socket:sock,entities:ENT,history:hist,now:NOW,contractStart:'2026-11'}),snap1=JSON.stringify(hist.data);
    assert.equal(r1.errors.length,0);assert.ok(r1.price.addedHours>=47-1&&r1.price.rejected===0);assert.equal(r1.price.alreadyPresentHours,1);
    const keys=Object.keys(hist.data.hours);assert.ok(keys.length>=48);assert.ok(Math.abs(hist.data.hours[iso(Math.floor((NOW-10*DAY)/H)*H)].price[0]-0.24)<1e-9,'1e-7 omgerekend');assert.equal(hist.data.hours[iso(live)].price[0],0.99,'live meting niet overschreven');assert.equal(hist.data.hours[iso(live)].origin?.price?.[0]??null,null);
    assert.deepEqual(Object.keys(r1.months.imported).sort(),['2026-09','2026-10','2026-11'],'december is de lopende maand');assert.equal(r1.months.imported['2026-10'].electricityEur,90);assert.equal(r1.months.imported['2026-10'].gasEur,30);
    assert.equal(r1.months.imported['2026-10'].otherContract,true);assert.equal(r1.months.imported['2026-11'].otherContract,false);
    sock.close();
    const sock2=await new StatsSocket({url:s.url,token:'geheim'}).connect(),r2=await importStatistics({socket:sock2,entities:ENT,history:hist,now:NOW,contractStart:'2026-11'});
    assert.equal(r2.price.addedHours,0,'opnieuw importeren voegt geen uren toe');assert.equal(JSON.stringify(hist.data),snap1,'de historie is na een tweede import byte-identiek');assert.deepEqual(r2.months.imported,{...r1.months.imported,...Object.fromEntries(Object.entries(r2.months.imported))},'zelfde sleutels');
    assert.ok(s.log.every(m=>['auth','recorder/list_statistic_ids','recorder/statistics_during_period'].includes(m.type)),'alleen leesopdrachten');
    await assert.rejects(sock2.request('call_service',{domain:'light',service:'turn_on'}),/niet toegestaan/);await assert.rejects(sock2.request('config/storage/save'),/niet toegestaan/);
    sock2.close();
  }finally{s.close();}
});
test('import: een sensor die cumulatief lijkt wordt niet geïmporteerd; ontbrekende statistiek wordt uitgelegd; een foute token wordt geweigerd zonder het token te tonen', async () => {
  const fx=fixture();fx.rows[ECM+'|month']=[20,40,60,80,100,120].map((v,i)=>({start:Date.parse('2026-0'+(4+i)+'-01T00:00:00+02:00'),max:v}));fx.ids=fx.ids.filter(x=>x.statistic_id!==GCM);
  const s=await wsServer(fx);
  try{
    const sock=await new StatsSocket({url:s.url,token:'geheim'}).connect(),r=await importStatistics({socket:sock,entities:ENT,history:new History(null,{retentionDays:400,clock:()=>NOW}),now:NOW});
    assert.deepEqual(r.months.imported,{});assert.ok(r.months.skipped.some(x=>/cumulatief/.test(x.reason)));assert.ok(r.months.skipped.some(x=>/geen langetermijnstatistiek/.test(x.reason)));assert.equal(r.inventory.find(x=>x.entity===GCM).available,false);sock.close();
    const err=await new StatsSocket({url:s.url,token:'fout-token-abc'}).connect().catch(e=>e);assert.match(err.message,/weigerde het token/);assert.ok(!err.message.includes('fout-token-abc'));
  }finally{s.close();}
});
test('BetaPredictive: geïmporteerde maanden komen in het jaarbudget met herkomst "import", maanden van een ander contract tellen niet mee en de import is idempotent', async () => {
  const s=await wsServer(fixture());
  try{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bp-')),hist=new History(null,{retentionDays:400,clock:()=>NOW});
    const cfg={entities:{...ENT,gasCostMonth:GCM},charging:{departureTime:'07:00',maxChargeKw:11},fixedMonthlyEur:30,fixedCostsKnown:true,budget:{annualBudgetEur:2400,startMonth:11,contractStart:'2026-11'},historyRetentionDays:400,vehicle:{}};
    const bp=new BetaPredictive({dir,config:cfg,history:hist,clock:()=>NOW});
    const sock=await new StatsSocket({url:s.url,token:'geheim'}).connect();await bp.runImport(sock);const first=JSON.stringify(bp.state.imports.months);await bp.runImport(sock);assert.equal(JSON.stringify(bp.state.imports.months),first,'twee keer importeren geeft dezelfde maanden');sock.close();
    const b=bp.computeBudget(NOW,null),nov=b.rows.find(r=>r.month==='2026-11');assert.equal(nov.status,'actual');assert.equal(nov.actualEur,282);assert.equal(nov.actualSource,'import');      // 112 + 140 + 30 vast
    assert.deepEqual(b.summary.otherContractMonths,[],'het budgetjaar begint bij de contractstart: eerdere maanden vallen er al buiten');
    const payload=bp.tick(STATES_WITH_PRICE());assert.equal(payload.management.history.monthsImported,3);assert.ok(payload.management.sources.length>5);assert.ok(payload.management.findings.length>=16);
  }finally{s.close();}
});
function STATES_WITH_PRICE(){return {...STATES,[PRICE]:{entity_id:PRICE,state:'0.25',last_reported:iso(NOW-60000),last_updated:iso(NOW-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:Array.from({length:30},(_,i)=>({datetime:iso(Math.ceil(NOW/H)*H+i*H),electricity_price:2400000+i*10000}))}}};}
test('upgrade: een beta.2-statebestand en de beta.2-opties blijven geldig (beslisrecords behouden, nieuwe opties optioneel)', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bp-up-')),file=path.join(dir,'beta-predictive.json');
  const old={schema:1,decisions:[{id:'1-NOW',decidedAt:NOW-DAY,outcome:'NOW_OR_KNOWN_WINDOW',expectedSavingEur:null,pessimisticSavingEur:null,advisedBlocks:[],alternative:null,forecastHours:[],forecastGeneratedAt:NOW-DAY,forecastAsOf:NOW-DAY,adviceAsOf:NOW-DAY,knownAtDecision:3,schema:'forecast-decision/1',departKey:'2026-12-20',reason:'oud advies',recheckAt:null,latestSafeStart:null,bestKnownCostEur:5.3,evaluated:false}],outcomes:[{id:'x',status:'evaluated',maeEurKwh:0.02,biasEurKwh:0.01,withinBandShare:0.7}],backtest:null,backtestAt:null};
  fs.writeFileSync(file,JSON.stringify(old));
  const bp=new BetaPredictive({dir,config:{entities:{price:PRICE},charging:{departureTime:'07:00',maxChargeKw:11},vehicle:{}},history:new History(null,{retentionDays:400,clock:()=>NOW}),clock:()=>NOW});
  assert.equal(bp.state.decisions.length,1);assert.equal(bp.state.decisions[0].reason,'oud advies');assert.equal(bp.state.imports,null);
  const p=bp.tick(STATES_WITH_PRICE());assert.ok(p.decisions.some(d=>d.reason==='oud advies'),'het oude advies blijft zichtbaar');assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).decisions[0].reason,'oud advies');assert.ok(JSON.parse(fs.readFileSync(file,'utf8')).decisions.length>=2);
  const cfg=fs.readFileSync(path.join(ROOT,'energy_agent_beta_app/config.yaml'),'utf8'),schema=cfg.split(/^schema:\s*$/m)[1];
  const BETA2=['home_assistant_url','ha_token','entities_json','vehicle_entities_json','monthly_target_eur','annual_budget_eur','advance_monthly_eur','seasonal_profile_json','known_monthly_costs_json','advance_payments_json','budget_year_start_month','fixed_monthly_eur','fixed_costs_included','charging_max_kw','departure_time','export_value_eur_kwh','history_backfill_days','manual_needed_kwh','target_pct','definitions_proven','fields_from_vehicle_report','predictive_interval_minutes','price_max_age_minutes'];
  for(const k of BETA2)assert.match(schema,new RegExp(`^  ${k}:`,'m'),'beta.2-optie bestaat nog: '+k);
  for(const k of ['contract_start_month','budget_year_follows_contract','import_history'])assert.match(schema,new RegExp(`^  ${k}: .*\\?$`,'m'),'nieuwe optie is optioneel (eindigt op ?): '+k);
});
test('bevindingenregister: R2-01 t/m R2-05 individueel herkenbaar, nieuwe bevindingen compleet, niets door de agent afgesloten, export actueel', () => {
  const ids=FINDINGS.map(f=>f.id);for(const n of [1,2,3,4,5])assert.ok(ids.includes('R2-0'+n));assert.equal(new Set(ids).size,ids.length,'unieke id\'s');
  for(const f of FINDINGS){for(const k of ['id','title','description','priority','testInstruction','expected','technical','practice','evidence'])assert.ok(f[k]!==undefined,f.id+' mist '+k);assert.equal(f.practice,'open',f.id+' is niet door de agent af te sluiten');}
  for(const f of FINDINGS.filter(x=>x.id.startsWith('R2-')))assert.equal(f.preserved,true);
  const r=spawnSync(process.execPath,[path.join(ROOT,'scripts/export-findings.cjs'),'--check'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const j=JSON.parse(fs.readFileSync(path.join(ROOT,'docs/predictive-intelligence/bevindingen-beta-3.json'),'utf8'));assert.equal(j.schema,'aio-findings/1');assert.equal(j.findings.length,FINDINGS.length);
});
