'use strict';
// Cv-ketel en aantal douches als HA-sensoren: begrensd bestand uit de Beta, lezer en sensoren van de integratie. Verzonnen gegevens.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const B=require('../agent/predictive/boiler.cjs'),{dayStart}=require('../agent/predictive/floor-heating.cjs'),{boilerSnapshot,writeBoilerSnapshot}=require('../agent/beta/year-export.cjs'),{zonedToUtc,dateKey}=require('../agent/energy/time.cjs');
const H=3600e3,S=B.STEP,NOW=zonedToUtc(2026,2,11,14,0),iso=t=>new Date(t).toISOString(),INT=path.join(__dirname,'../custom_components/energiehuis_energy_agent');
const KEYS=['cv_gas_vandaag','cv_gas_gisteren','cv_gas_gemiddeld','douches_vandaag','douches_gisteren'].sort();
// Dag in de vorm van measureDays: verwarmen om 06:00, elke dag één douche om 21:00 (vandaag om 08:00) en eventueel veel gas tijdens verwarmen.
function days({now=NOW,n=6,cover=()=>1,gas=()=>1,demand=()=>1,turns=3,both=()=>false}={}){
  const out={};
  for(let b=n;b>=0;b--){
    const from=dayStart(now,b),c=cover(b),g=gas(b),d=demand(b),run=[0.066,0.067,0.066,0.067,...(both(b)?[0.22,0.22]:[]),0.066,0.067],inside=turns?[{t:from+6*H,g:run}]:[],outside=turns?0.4:0;
    out[dateKey(from+12*H)]={from,complete:b>0,lost:false,measured:280,coverage:Math.min(c,g,d),demandCoverage:Math.min(c,d),gasCoverage:Math.min(c,g),total:run.reduce((x,y)=>x+y,0)*(turns?1:0)+outside,outside,open:0,inside,minutes:30,
      water:outside?[{t:from+(b?21:8)*H,n:3,gas:0.4,peak:0.2}]:[],turns:Array.from({length:turns},(_,i)=>({t:from+(6+i)*H,minutes:10,gas:0.134,cut:false}))};
  }
  return out;
}
const view=(stored,o={})=>B.boilerView({stored,now:NOW,asOf:iso(NOW-H/2),...o}),snap=(o,v)=>boilerSnapshot(view(days(o),v),NOW).values,cents=v=>Math.round(v*100);
test('export: vijf waarden uit boilerView; de verdeling is samen de stand',()=>{
  const v=view(days({both:b=>b===1})),s=boilerSnapshot(v,NOW).values;assert.deepEqual(Object.keys(s).sort(),KEYS);
  for(const k of KEYS.filter(k=>k.startsWith('cv'))){const x=s[k];assert.equal(cents(x.verwarming)+cents(x.warm_water)+cents(x.onduidelijk),cents(x.value),k);assert.equal(x.status,'ok');}
  assert.equal(s.cv_gas_gisteren.value,v.yesterday.totalM3);assert.equal(s.cv_gas_gisteren.onduidelijk,v.yesterday.unclearM3);assert.ok(s.cv_gas_gisteren.onduidelijk>0.4);assert.equal(s.cv_gas_gisteren.dekking_procent,100);
  assert.equal(s.cv_gas_gemiddeld.gemeten_dagen,6);assert.deepEqual([s.douches_vandaag.value,s.douches_vandaag.mogelijk,s.douches_gisteren.value,s.douches_gisteren.mogelijk],[1,0,1,1]);
});
test('export: geen douchetijden en geen andere velden in het bestand',()=>{
  const v=view(days()),out=boilerSnapshot(v,NOW),raw=JSON.stringify(out);assert.ok(v.yesterday.showers.list[0].t,'de Beta zelf kent de tijd wel');
  for(const x of [v.yesterday.showers.list[0].t,v.today.showers.list[0].t,v.yesterday.firstStart])assert.ok(!raw.includes(x));assert.doesNotMatch(raw,/list|minMinutes|litres|firstStart/);
  assert.deepEqual(raw.match(/\d{4}-\d\d-\d\dT[^"]+/g).sort(),[out.asOf,out.validUntil].sort(),'alleen het leesmoment en de geldigheid');
});
test('export: ontbrekende gegevens zijn onbekend, nooit 0; een gemeten 0 blijft 0',()=>{
  const none=snap({cover:()=>0});for(const k of KEYS){assert.equal(none[k].value,null,k);assert.equal(none[k].status,'geen_gegevens',k);}
  for(const x of Object.values(boilerSnapshot(view({}),NOW).values)){assert.equal(x.value,null);assert.equal(x.status,'geen_gegevens');}
  const half=snap({cover:b=>b===1?0.5:1});assert.equal(half.cv_gas_gisteren.value,null);assert.equal(half.cv_gas_gisteren.dekking_procent,50);assert.equal(half.douches_gisteren.value,null);assert.equal(half.cv_gas_vandaag.status,'ok');
  const noDemand=snap({demand:()=>0});assert.ok(noDemand.cv_gas_gisteren.value>0,'het gastotaal is wel gemeten');assert.equal(noDemand.cv_gas_gisteren.verwarming,null);assert.equal(noDemand.cv_gas_gisteren.status,'geen_gegevens');assert.equal(noDemand.douches_gisteren.value,null);
  const summer=snap({turns:0});assert.equal(summer.cv_gas_gisteren.value,0);assert.equal(summer.douches_gisteren.value,0);assert.equal(summer.douches_gisteren.mogelijk,0);
});
test('export: zolang het tempo niet geleerd is, blijven verdeling, gemiddelde en mogelijke douches onbekend',()=>{
  const s=snap({n:1,turns:2});assert.ok(s.cv_gas_gisteren.value>0);assert.equal(s.cv_gas_gisteren.verwarming,null);assert.equal(s.cv_gas_gisteren.onduidelijk,null);assert.equal(s.cv_gas_gisteren.status,'leert_nog');
  assert.equal(s.cv_gas_gemiddeld.value,null);assert.equal(s.cv_gas_gemiddeld.status,'leert_nog');assert.equal(s.douches_gisteren.value,1);assert.equal(s.douches_gisteren.mogelijk,null);assert.equal(s.douches_gisteren.status,'leert_nog');
});
test('export: na middernacht telt een half gelezen gisteren niet; zonder gelezen gegevens komt er geen bestand',t=>{
  const night=zonedToUtc(2026,2,12,0,10),s=boilerSnapshot(B.boilerView({stored:days(),now:night,asOf:iso(night-H/2)}),night);for(const k of KEYS.filter(k=>!k.endsWith('gemiddeld')))assert.equal(s.values[k].value,null,k);assert.equal(s.validUntil,iso(zonedToUtc(2026,2,13,0,0)));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-cv-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));assert.equal(writeBoilerSnapshot(view({},{asOf:null}),path.join(dir,'c.json'),NOW),null);assert.deepEqual(fs.readdirSync(dir),[]);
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
now=bridge._moment(sys.argv[3]);sensor.read_boiler_snapshot=lambda:bridge.read_boiler_snapshot(Path(sys.argv[2]),now)
class Hass:
    async def async_add_executor_job(self,f):return f()
async def main():
    found=[];await sensor.async_setup_entry(None,None,lambda e,u:found.extend(e));out={}
    ids=[getattr(e,'_attr_unique_id') for e in found];assert len(ids)==len(set(ids))
    for e in found:
        if isinstance(e,sensor.EnergyAgentBoilerSensor):
            e.hass=Hass();await e.async_update();out[e._attr_name.lower().replace(' ','_')]={'unit':e._attr_native_unit_of_measurement,'state_class':hasattr(e,'_attr_state_class'),'available':e._attr_available,'value':getattr(e,'_attr_native_value',None),'attrs':e._attr_extra_state_attributes}
    print(json.dumps(out))
asyncio.run(main())
`;
const run=(file,now)=>spawnSync('python3',['-c',PY,INT,file,iso(now)],{encoding:'utf8'});
test('integratie: vijf sensoren met vaste namen en attributen; oud, van gisteren, kapot of weg is niet beschikbaar',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-cv-')),file=path.join(dir,'c.json');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  writeBoilerSnapshot(view(days({cover:b=>b===1?0.5:1})),file,NOW);const r=run(file,NOW);if(r.error)return t.skip('python3 ontbreekt');assert.equal(r.status,0,r.stderr);
  const o=JSON.parse(r.stdout),g=k=>o['energiehuis_energy_agent_'+k];assert.deepEqual(Object.keys(o).map(k=>k.replace('energiehuis_energy_agent_','')).sort(),KEYS);
  for(const x of Object.values(o)){assert.ok(x.available);assert.equal(x.state_class,false);assert.equal(x.attrs.label,'schatting');assert.ok(x.attrs.bijgewerkt&&x.attrs.status);}
  const common=['bijgewerkt','label','status'];assert.deepEqual(Object.keys(g('cv_gas_vandaag').attrs).sort(),[...common,'dekking_procent','onduidelijk','verwarming','warm_water'].sort());assert.deepEqual(Object.keys(g('cv_gas_gemiddeld').attrs).sort(),[...common,'gemeten_dagen','onduidelijk','verwarming','warm_water'].sort());assert.deepEqual(Object.keys(g('douches_vandaag').attrs).sort(),[...common,'mogelijk'].sort());
  assert.equal(g('cv_gas_vandaag').unit,'m³');assert.equal(g('douches_vandaag').unit,null);assert.equal(g('douches_vandaag').value,1);assert.equal(g('douches_gisteren').value,null);assert.equal(g('douches_gisteren').attrs.status,'geen_gegevens');
  const gone=(n,p=file)=>{const x=run(p,n);assert.equal(x.status,0,x.stderr);assert.ok(Object.values(JSON.parse(x.stdout)).every(s=>!s.available));};
  gone(NOW+3*H);gone(NOW,path.join(dir,'weg.json'));const late=zonedToUtc(2026,2,11,23,50);writeBoilerSnapshot({...view(days()),asOf:iso(late)},file,late);gone(late+0.5*H);
  fs.writeFileSync(file,'{kapot');gone(NOW);const bad=boilerSnapshot(view(days()),NOW);bad.values.cv_gas_vandaag.status='x';fs.writeFileSync(file,JSON.stringify(bad));gone(NOW);
});
