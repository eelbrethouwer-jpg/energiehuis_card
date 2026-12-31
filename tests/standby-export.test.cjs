'use strict';
// Sluipverbruik als HA-sensor: begrensd bestand uit de Beta, lezer en sensor van de integratie. Verzonnen gegevens.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {standbySnapshot,writeStandbySnapshot}=require('../agent/beta/year-export.cjs');
const H=3600e3,NOW=Date.parse('2026-12-31T12:00:00Z'),iso=t=>new Date(t).toISOString(),INT=path.join(__dirname,'../custom_components/energiehuis_energy_agent');
const week=i=>({from:`2026-11-0${i+1}`,to:`2026-11-0${i+2}`,nights:3,watts:200.4+i});
const report=(o={})=>({status:'normal',currentW:210.4,referenceW:205.2,recentNights:5,referenceNights:18,practice:'excluded',weeks:[week(0),week(1)],nights:[{date:'2026-12-31',watts:null,reason:'charging',hours:0}],...o});
const KEYS=['schema','asOf','value','status','eerder','nachten','nachten_eerder','praktijk','weken'].sort();
test('export: stand, status en weken uit het bestaande rapport',()=>{
  const s=standbySnapshot(report(),iso(NOW));assert.deepEqual(Object.keys(s).sort(),KEYS);
  assert.deepEqual([s.value,s.status,s.eerder,s.nachten,s.nachten_eerder,s.praktijk],[210,'normaal',205,5,18,'afgetrokken']);assert.deepEqual(s.weken[0],{van:'2026-11-01',tot:'2026-11-02',nachten:3,watt:200});
  assert.equal(standbySnapshot(report({status:'rising'}),iso(NOW)).status,'gestegen');
  assert.equal(standbySnapshot(report({weeks:Array.from({length:9},(_,i)=>week(i%8))}),iso(NOW)).weken.length,8);
  assert.equal(standbySnapshot(report({practice:'unknown'}),iso(NOW)).praktijk,'onbekend');
});
test('export: te weinig nachten is onbekend met een status, nooit 0',()=>{
  for(const status of ['learning','insufficient']){
    const none=standbySnapshot(report({status,currentW:null,referenceW:null,recentNights:0,weeks:[]}),iso(NOW));assert.equal(none.value,null);assert.equal(none.eerder,null);assert.equal(none.status,'geen_gegevens');
    const some=standbySnapshot(report({status,referenceW:null}),iso(NOW));assert.equal(some.value,210);assert.equal(some.eerder,null);assert.equal(some.status,'leert_nog');
  }
});
const PY=`
import sys,json,types,asyncio
from pathlib import Path
sys.dont_write_bytecode=True
for n in ('homeassistant','homeassistant.components','homeassistant.components.sensor','homeassistant.const'):sys.modules[n]=types.ModuleType(n)
sys.modules['homeassistant.components.sensor'].SensorEntity=type('SensorEntity',(),{})
sys.modules['homeassistant.const'].Platform=types.SimpleNamespace(SENSOR='sensor')
sys.path.insert(0,str(Path(sys.argv[1]).parent))
from energiehuis_energy_agent import sensor,bridge
now=bridge._moment(sys.argv[3]);sensor.read_standby_snapshot=lambda:bridge.read_standby_snapshot(Path(sys.argv[2]),now)
class Hass:
    async def async_add_executor_job(self,f):return f()
async def main():
    found=[];await sensor.async_setup_entry(None,None,lambda e,u:found.extend(e))
    ids=[e._attr_unique_id for e in found];assert len(ids)==len(set(ids))
    e=[x for x in found if isinstance(x,sensor.EnergyAgentStandbySensor)];assert len(e)==1;e=e[0];e.hass=Hass();await e.async_update()
    print(json.dumps({'count':len(found),'name':e._attr_name,'unit':e._attr_native_unit_of_measurement,'state_class':hasattr(e,'_attr_state_class'),'available':e._attr_available,'value':getattr(e,'_attr_native_value',None),'attrs':e._attr_extra_state_attributes}))
asyncio.run(main())
`;
test('integratie: één sensor in W; oud, kapot of ontbrekend bestand is niet beschikbaar',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-sluip-')),file=path.join(dir,'s.json');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const run=(now=NOW,p=file)=>spawnSync('python3',['-c',PY,INT,p,iso(now)],{encoding:'utf8'}),read=(...a)=>{const r=run(...a);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
  assert.equal(writeStandbySnapshot({at:iso(NOW),patterns:{status:'failed'}},file),null);assert.equal(writeStandbySnapshot(null,file),null);assert.deepEqual(fs.readdirSync(dir),[]);
  writeStandbySnapshot({at:iso(NOW),patterns:{standby:report()},readings:{geheim:'token'}},file);assert.doesNotMatch(fs.readFileSync(file,'utf8'),/token|geheim|charging/);
  if(run().error)return t.skip('python3 ontbreekt');
  const s=read();assert.equal(s.name.toLowerCase().replace(/ /g,'_'),'energiehuis_energy_agent_sluipverbruik');assert.deepEqual([s.unit,s.state_class,s.available,s.value],['W',false,true,210]);assert.equal(s.count,20,'de negentien bestaande sensoren blijven');
  assert.deepEqual(Object.keys(s.attrs).sort(),['bijgewerkt','eerder','label','nachten','nachten_eerder','praktijk','status','weken']);assert.equal(s.attrs.label,'schatting');assert.equal(s.attrs.weken.length,2);
  assert.equal(read(NOW+3*H).available,false,'ouder dan twee uur');assert.equal(read(NOW,path.join(dir,'weg.json')).available,false);
  writeStandbySnapshot({at:iso(NOW),patterns:{standby:report({status:'learning',currentW:null,referenceW:null})}},file);
  const none=read();assert.equal(none.available,true);assert.equal(none.value,null);assert.equal(none.attrs.status,'geen_gegevens');
  const good=standbySnapshot(report(),iso(NOW));
  for(const bad of ['{kapot','[]',JSON.stringify({...good,schema:2}),JSON.stringify({...good,status:'x'}),JSON.stringify({...good,value:null}),JSON.stringify({...good,value:'200'}),JSON.stringify({...good,weken:[{van:'gisteren'}]}),JSON.stringify({...good,asOf:'x'})]){fs.writeFileSync(file,bad);assert.equal(read().available,false,bad.slice(0,60));}
});
