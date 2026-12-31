'use strict';
// Vloerverwarming als HA-sensoren: begrensd bestand uit de Beta, lezer en sensoren van de integratie. Verzonnen gegevens.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const F=require('../agent/predictive/floor-heating.cjs'),{floorSnapshot,writeFloorSnapshot}=require('../agent/beta/year-export.cjs'),{zonedToUtc,dateKey}=require('../agent/energy/time.cjs');
const H=3600e3,NOW=zonedToUtc(2026,2,11,14,0),iso=t=>new Date(t).toISOString(),INT=path.join(__dirname,'../custom_components/energiehuis_energy_agent');
const KEYS=['badkamervloer_vandaag','badkamervloer_gisteren','badkamervloer_gemiddeld','badkamervloer_maand','badkamervloer_kosten_vandaag','badkamervloer_kosten_gisteren','badkamervloer_kosten_gemiddeld','badkamervloer_kosten_maand','praktijk_verwarming_vandaag','praktijk_warm_verwarmd_24u'].sort();
// Dagen terug vanaf vandaag; cover en price per dag aan te passen.
function days({now=NOW,n=14,cycles=10,cover=()=>1,price=()=>0.25,blocks=true}={}){
  const out={};
  for(let b=n;b>=0;b--){const from=F.dayStart(now,b),k=b?cycles:Math.min(cycles,5);out[dateKey(from+12*H)]={from,complete:b>0,measured:500,outdoorC:4,
    bathroom:{coverage:cover(b),setC:18,tempC:18,cycles:Array.from({length:k},(_,i)=>({t:from+i*H,kind:'clean',w:800,kwh:0.18+0.01*(i%3),low:0.17,high:0.21,minutes:14,price:price(b)}))},
    practice:{coverage:1,kwh:12,tempC:16,loose:[],blocks:blocks?[1,2].map(i=>({t:from+i*2*H,w:2200,minutes:60,risen:true})):[]}};}
  return out;
}
const view=(stored,o={})=>F.floorView({stored,now:NOW,asOf:iso(NOW-H/2),warm:{minutes:150,tempC:16.2,setC:8},...o}),V=(s,k)=>s.values[k];
test('export: tien waarden met bandbreedte, gemeten dagen en maandtotaal zonder bijschatten',()=>{
  const v=view(days({cover:b=>b===4?0.6:1})),s=floorSnapshot(v,NOW),m=V(s,'badkamervloer_maand');assert.deepEqual(Object.keys(s.values).sort(),KEYS);assert.equal(s.status,'ok');
  assert.equal(m.gemeten_dagen,9);assert.equal(m.verstreken_dagen,10);const month=v.days.filter(d=>d.date>='2026-02-01'&&d.coverage>=0.9).reduce((a,d)=>a+d.kwh,0);assert.ok(Math.abs(m.value-month)<0.01,`${m.value} ${month}`);
  for(const k of KEYS.filter(k=>/^badkamervloer/.test(k))){const x=V(s,k);assert.ok(x.laag<x.value&&x.value<x.hoog,k);}
  assert.ok(Math.abs(V(s,'badkamervloer_kosten_gisteren').value-V(s,'badkamervloer_gisteren').value*0.25)<0.01);
  assert.equal(V(s,'praktijk_verwarming_vandaag').value,4.4);assert.equal(V(s,'praktijk_verwarming_vandaag').praktijk_totaal,12);assert.equal(V(s,'praktijk_warm_verwarmd_24u').value,2.5);
});
test('export: te weinig gegevens is onbekend en nooit 0; ontbrekende prijs maakt alleen de kosten onbekend',()=>{
  const learn=floorSnapshot(view(days({n:0,cycles:2,blocks:false}),{warm:null}),NOW);assert.equal(learn.status,'leert_nog');assert.ok(Object.values(learn.values).every(x=>x.value===null));
  const none=floorSnapshot(view(days({cycles:0,cover:()=>0}),{warm:null}),NOW);assert.equal(none.status,'geen_gegevens');assert.ok(KEYS.filter(k=>/^badk/.test(k)).every(k=>V(none,k).value===null));
  assert.ok(Object.values(floorSnapshot(view({},{warm:null}),NOW).values).every(x=>x.value===null));
  const gap=floorSnapshot(view(days({cover:b=>b===1?0.5:1})),NOW);assert.equal(V(gap,'badkamervloer_gisteren').value,null);assert.equal(V(gap,'badkamervloer_gisteren').dekking_procent,50);
  const free=floorSnapshot(view(days({price:()=>null})),NOW);assert.ok(V(free,'badkamervloer_gisteren').value>1);assert.equal(V(free,'badkamervloer_kosten_gisteren').value,null);assert.equal(V(free,'badkamervloer_kosten_maand').value,null);
});
test('export: na middernacht is vandaag onbekend en telt een half gelezen gisteren niet als hele dag; op de eerste telt alleen vandaag',()=>{
  const night=zonedToUtc(2026,2,12,0,10),s=floorSnapshot(F.floorView({stored:days(),now:night,asOf:iso(night-H/2)}),night);
  assert.equal(V(s,'badkamervloer_vandaag').value,null);assert.equal(V(s,'badkamervloer_gisteren').value,null);assert.equal(s.validUntil,iso(zonedToUtc(2026,2,13,0,0)));
  const first=zonedToUtc(2026,3,1,14,0),a=floorSnapshot(F.floorView({stored:days({now:first}),now:first,asOf:iso(first)}),first),m=V(a,'badkamervloer_maand');assert.equal(m.value,V(a,'badkamervloer_vandaag').value);assert.equal(m.gemeten_dagen,0);assert.equal(m.verstreken_dagen,0);
});
test('export: zonder gelezen gegevens komt er geen bestand',t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-vloer-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));assert.equal(writeFloorSnapshot(view({},{asOf:null}),path.join(dir,'v.json'),NOW),null);assert.deepEqual(fs.readdirSync(dir),[]);});
// Laadt de echte integratiecode met een nagebootste SensorEntity.
const PY=`
import sys,json,types,asyncio
from pathlib import Path
sys.dont_write_bytecode=True
for n in ('homeassistant','homeassistant.components','homeassistant.components.sensor','homeassistant.const'):sys.modules[n]=types.ModuleType(n)
sys.modules['homeassistant.components.sensor'].SensorEntity=type('SensorEntity',(),{})
sys.modules['homeassistant.const'].Platform=types.SimpleNamespace(SENSOR='sensor')
root=Path(sys.argv[1]);sys.path.insert(0,str(root.parent))
from energiehuis_energy_agent import sensor,bridge
now=bridge._moment(sys.argv[3]);sensor.read_floor_snapshot=lambda:bridge.read_floor_snapshot(Path(sys.argv[2]),now)
class Hass:
    async def async_add_executor_job(self,f):return f()
async def main():
    found=[];await sensor.async_setup_entry(None,None,lambda e,u:found.extend(e));out={}
    for e in found:
        if isinstance(e,sensor.EnergyAgentFloorSensor):
            e.hass=Hass();await e.async_update();out[e._attr_unique_id]={'name':e._attr_name,'unit':e._attr_native_unit_of_measurement,'available':e._attr_available,'value':getattr(e,'_attr_native_value',None),'attrs':e._attr_extra_state_attributes}
    print(json.dumps(out))
asyncio.run(main())
`;
const run=(file,now)=>spawnSync('python3',['-c',PY,INT,file,iso(now)],{encoding:'utf8'});
test('integratie: tien sensoren met vaste namen, onbekend blijft onbekend en een oud bestand is niet beschikbaar',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-vloer-')),file=path.join(dir,'v.json');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  writeFloorSnapshot(view(days({cover:b=>b===1?0.5:1})),file,NOW);const r=run(file,NOW);if(r.error)return t.skip('python3 ontbreekt');assert.equal(r.status,0,r.stderr);
  const o=JSON.parse(r.stdout),g=k=>o['energiehuis_energy_agent_'+k];assert.deepEqual(Object.values(o).map(x=>x.name.toLowerCase().replace(/ /g,'_').replace('energiehuis_energy_agent_','')).sort(),KEYS);
  assert.ok(Object.values(o).every(x=>x.available&&x.attrs.label==='schatting'));assert.equal(g('badkamervloer_gisteren').value,null);assert.ok(g('badkamervloer_maand').value>0);assert.equal(g('badkamervloer_kosten_maand').unit,'EUR');
  assert.equal(g('badkamervloer_maand').attrs.waarvan,'huis zonder praktijk');assert.equal(g('praktijk_verwarming_vandaag').attrs.waarvan,'praktijk');assert.equal(g('badkamervloer_maand').attrs.verstreken_dagen,10);
  const gone=(n,p=file)=>{const x=run(p,n);assert.equal(x.status,0,x.stderr);assert.ok(Object.values(JSON.parse(x.stdout)).every(s=>!s.available));};
  gone(NOW+3*H);gone(NOW,path.join(dir,'weg.json'));const late=zonedToUtc(2026,2,11,23,50);writeFloorSnapshot({...view(days()),asOf:iso(late)},file,late);gone(late+0.5*H);
  fs.writeFileSync(file,'{"schema":1,"values":{}}');gone(NOW);
});
