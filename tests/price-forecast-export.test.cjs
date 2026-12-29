'use strict';
// Prijsverwachting als HA-sensor: begrensd bestand uit de Beta en de lezer in de integratie. Synthetische gegevens.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {priceSnapshot,writePriceSnapshot}=require('../agent/beta/year-export.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs'),{History}=require('../agent/energy/history.cjs');
const H=3600e3,NOW=Date.parse('2026-12-29T11:00:00Z'),iso=t=>new Date(t).toISOString();
const day=(m,b)=>({methods:{niveau:{maeEurKwh:m,biasEurKwh:b},profiel:{maeEurKwh:9,biasEurKwh:9}}});
const payload=(n=3)=>({token:'geheim',snapshot:{generatedAt:iso(NOW),prices:{forecastMethod:'niveau',forecastHours:[{start:iso(NOW-2*H),priceEurKwh:.9},...Array.from({length:n},(_,i)=>({start:iso(NOW+i*H),priceEurKwh:i?.2+i/100:0,low:.1,high:null,label:'geheim'}))]}},learning:{prices:{daily:[day(.05,.04),day(.07,-.02)]}}});
const read=(file,now)=>spawnSync('python3',['-c',`import sys,json;sys.dont_write_bytecode=True;sys.path.insert(0,sys.argv[1]);import bridge;from pathlib import Path;print(json.dumps(bridge.read_price_snapshot(Path(sys.argv[2]),bridge._moment(sys.argv[3]))))`,path.join(__dirname,'../custom_components/energiehuis_energy_agent'),file,iso(now)],{encoding:'utf8'});
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-prijs-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
test('export: alleen komende verwachte uren en de fout van de gebruikte methode',()=>{
  const s=priceSnapshot(payload(),NOW);
  assert.deepEqual(s.hours[0],{start:iso(NOW),price:0,low:.1,high:null},'een echte nul blijft nul, een ontbrekende grens blijft leeg');
  assert.equal(s.hours.length,3);assert.deepEqual(s.accuracy,{days:2,maeEurKwh:.06,biasEurKwh:.01});assert.ok(!JSON.stringify(s).includes('geheim'));
  assert.equal(priceSnapshot(payload(400),NOW).hours.length,120);
});
test('export: zonder berekening of metingen worden geen waarden verzonnen',()=>{
  const s=priceSnapshot({snapshot:null},NOW);assert.deepEqual(s.hours,[]);assert.deepEqual(s.accuracy,{days:0,maeEurKwh:null,biasEurKwh:null});
});
test('integratie: leest het bestand, laat voorbije uren weg en weigert een oud bestand',t=>{
  const dir=temp(t),file=path.join(dir,'share','p.json');writePriceSnapshot(payload(120),file,NOW);assert.deepEqual(fs.readdirSync(path.dirname(file)),['p.json']);
  const r=read(file,NOW+1.5*H);if(r.error)return t.skip('python3 ontbreekt');
  assert.equal(r.status,0,r.stderr);const o=JSON.parse(r.stdout);assert.equal(o.hours.length,119);assert.equal(o.method,'niveau');assert.equal(o.accuracy.days,2);
  assert.match(read(file,NOW+3*H).stderr,/snapshot too old/);
  fs.writeFileSync(file,JSON.stringify({schema:1,asOf:iso(NOW),hours:[{start:iso(NOW),price:null}]}));assert.match(read(file,NOW).stderr,/invalid snapshot/);
});
test('echte berekening van de Beta: verwachte uren sluiten aan op de sensor',t=>{
  const dir=temp(t),history=new History(path.join(dir,'h.json'));
  for(let i=1;i<=30*24;i++)history.data.hours[iso(NOW-i*H)]={price:[0,1,2,3].map(()=>.2+(i%24)/200)};
  const beta=new BetaPredictive({dir,config:{entities:{}},history,clock:()=>NOW}),s=priceSnapshot(beta.tick({}),NOW);
  assert.ok(s.hours.length>=24,String(s.hours.length));assert.equal(s.method,'profiel');assert.ok(s.accuracy.days>0);assert.ok(s.hours.every(h=>h.price>0&&h.low<=h.price&&h.high>=h.price));
});
