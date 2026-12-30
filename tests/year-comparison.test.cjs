'use strict';
// Vergelijking met vorig jaar: uur-voor-uur, alleen waar beide periodes bekend zijn; geen vulling; weekdag-uitlijning; praktijkruimte gescheiden; water niet geïmporteerd.
const test=require('node:test');
const assert=require('node:assert/strict');
const Y=require('../agent/beta/year-comparison.cjs');
const {zonedToUtc}=require('../agent/energy/time.cjs');
const H=3600e3;
const NOW=Date.parse('2026-12-21T10:30:00+01:00');            // maandag 21 dec 2026, 10:30 lokaal
const T0=zonedToUtc(2025,11,1,0,0),T1=Math.floor(NOW/H)*H;
// Cumulatieve reeks met per uur fn(t) als verbruik; holes = functie die uren overslaat (gat in de statistiek).
function series(fn,{from=T0,to=T1,hole=()=>false}={}){let s=1000;const out=[];for(let t=from-H;t<to;t+=H){if(t>=from)s+=fn(t);if(!hole(t))out.push({t,sum:s});}return out;}
const map=(fn,o)=>Y.hourlyChanges([series(fn,o)]);

test('hourlyChanges: een uur zonder vorig uur of met dalende teller is onbekend (nooit 0)', () => {
  const m=Y.hourlyChanges([[{t:0,sum:5},{t:H,sum:7},{t:3*H,sum:9},{t:4*H,sum:8.5}]]);
  assert.equal(m.get(H),2);assert.equal(m.has(3*H),false,'gat ervoor');assert.equal(m.has(4*H),false,'dalende teller');assert.equal(m.has(0),false);
  const two=Y.hourlyChanges([[{t:0,sum:1},{t:H,sum:2}],[{t:0,sum:10},{t:H,sum:13}]]);assert.equal(two.get(H),4,'tarief 1 + tarief 2');
  assert.equal(Y.hourlyChanges([[{t:0,sum:1},{t:H,sum:2}],[{t:H,sum:5}]]).size,0,'één van de reeksen mist het vorige uur');
});
test('zelfde verbruik als vorig jaar geeft verschil 0; jaar tot nu is onvoldoende omdat 2025 pas in november begint', () => {
  const r=Y.compareYears({now:NOW,channels:{gasM3:map(()=>0.5)}});const g=r.channels.gasM3;
  assert.deepEqual(g.periods.map(p=>p.status),['ok','ok','ok','insufficient']);
  for(const p of g.periods.filter(x=>x.status==='ok')){assert.equal(p.diffValue,0);assert.equal(p.diffPct,0);}
  assert.equal(g.periods[0].elapsedHours,10,'vandaag: 10 volle uren');
});
test('verschil in eenheid én procent; vorig jaar lager = positief verschil', () => {
  const lastYear=t=>t<zonedToUtc(2026,1,1,0,0)?1:2;         // vorig jaar 1 per uur, dit jaar 2 per uur
  const r=Y.compareYears({now:NOW,channels:{gridImportKwh:map(lastYear)}}),mo=r.channels.gridImportKwh.periods.find(p=>p.period==='month');
  assert.equal(mo.status,'ok');assert.equal(mo.diffPct,100);assert.equal(mo.diffValue,mo.previousValue);assert.equal(r.channels.gridImportKwh.unit,'kWh');
});
test('een gat in de huidige periode wordt niet tegen een volle periode vergeleken: alleen overlappende uren, en onder 80% is er geen vergelijking', () => {
  const gapStart=zonedToUtc(2026,12,2,0,0),gapEnd=zonedToUtc(2026,12,16,0,0),hole=t=>t>=gapStart&&t<gapEnd;
  const r=Y.compareYears({now:NOW,channels:{gasM3:map(()=>0.5,{hole})}});
  const mo=r.channels.gasM3.periods.find(p=>p.period==='month'),yr=r.channels.gasM3.periods.find(p=>p.period==='year'),to=r.channels.gasM3.periods[0];
  assert.equal(mo.status,'insufficient');assert.match(mo.reason,/slechts \d+% van de uren/);assert.equal(mo.diffValue,undefined,'geen schijnverschil');
  assert.equal(yr.status,'insufficient','vorig jaar bestaat niet voor januari t/m november');
  assert.equal(to.status,'ok','vandaag is wel vergelijkbaar');
});
test('vandaag en week zijn op weekdag uitgelijnd (364 dagen terug), maand op kalenderdatum', () => {
  const a=Y.previousHour(zonedToUtc(2026,12,21,10,0),'weekday'),b=Y.previousHour(zonedToUtc(2026,12,21,10,0),'calendar');
  assert.equal(a,zonedToUtc(2025,12,22,10,0));assert.equal(b,zonedToUtc(2025,12,21,10,0));
  assert.equal(new Date(a).getUTCDay(),new Date(zonedToUtc(2026,12,21,10,0)).getUTCDay(),'zelfde weekdag');
  assert.equal(Y.previousHour(zonedToUtc(2028,2,29,10,0),'calendar'),null,'29 februari heeft geen tegenhanger');
});
test('weer: gecorrigeerd alleen als ook vorig jaar temperatuur bekend is; anders expliciet onvoldoende', () => {
  const gas=map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.7);
  const none=Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:new Map()});
  assert.equal(none.channels.gasM3.periods[2].weather.status,'insufficient');assert.match(none.channels.gasM3.periods[2].weather.reason,/vorig jaar/);
  const temp=new Map();for(let t=T0;t<T1;t+=H)temp.set(t,t<zonedToUtc(2026,1,1,0,0)?4:2);   // dit jaar kouder
  const w=Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:temp}).channels.gasM3.periods[2].weather;
  assert.equal(w.status,'ok');assert.ok(w.degreeDaysCurrent>w.degreeDaysPrevious);assert.ok(w.adjustedDiffPct<40,'deels verklaard door de kou');
});
test('praktijkruimte blijft een apart kanaal, water is niet geïmporteerd, ontbrekend kanaal is niet beschikbaar', () => {
  const r=Y.compareYears({now:NOW,channels:{practiceImportKwh:map(()=>0.2),gridImportKwh:map(()=>0.4)}});
  assert.ok(r.channels.practiceImportKwh.available);assert.equal(r.channels.gasM3.available,false);assert.equal(r.water.status,'not_imported');
  const mo=p=>p.periods.find(x=>x.period==='month');assert.notEqual(mo(r.channels.practiceImportKwh).currentValue,mo(r.channels.gridImportKwh).currentValue);
  assert.equal(Object.keys(r.channels).includes('totalKwh'),false);
});
test('advies: alleen bij voldoende uren, groot procentueel én absoluut verschil; nooit een automatische actie', () => {
  const hi=t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.9,r=Y.compareYears({now:NOW,channels:{gasM3:map(hi),gridImportKwh:map(()=>0.4),practiceImportKwh:map(t=>t<zonedToUtc(2026,1,1,0,0)?0.001:0.002)}});
  const notes=Y.yearAdvice(r);assert.ok(notes.some(n=>n.channel==='gasM3'&&n.period==='month'&&/Gas deze maand: \+/.test(n.text)&&/Niet gecorrigeerd voor de buitentemperatuur/.test(n.text)));
  assert.ok(notes.every(n=>n.automaticAction===false));assert.ok(!notes.some(n=>n.channel==='gridImportKwh'),'geen verschil, geen advies');
  assert.ok(!notes.some(n=>n.channel==='practiceImportKwh'),'+100% maar absoluut verwaarloosbaar');
  assert.ok(!notes.some(n=>n.period==='today'),'vandaag: minder dan 24 vergeleken uren');
  assert.deepEqual(Y.yearAdvice(Y.compareYears({now:NOW,channels:{}})),[]);
});

// ---- Lezer (alleen lezen): historie + live samengevoegd, ontbrekende statistiek zichtbaar, geen schrijfacties
const {readYearComparison,DEFAULT_SOURCES}=require('../agent/beta/year-statistics.cjs');
const unitFor=id=>/gas/.test(id)?'m³':/temperature/.test(id)?'°C':'kWh';
function fakeSocket(data,{ids,units={},listFails=false}={}){
  const calls=[];
  return {calls,async request(type,p){calls.push(type);
    if(type==='recorder/list_statistic_ids'){if(listFails)throw Error('geen verbinding');return (ids||Object.keys(data)).map(statistic_id=>({statistic_id,statistics_unit_of_measurement:statistic_id in units?units[statistic_id]:unitFor(statistic_id)}));}
    if(type==='recorder/statistics_during_period'){const id=p.statistic_ids[0],k=p.types[0];return {[id]:(data[id]||[]).map(r=>({start:r.t,[k]:r.sum??r.mean}))};}
    throw Error('niet toegestaan: '+type);}};
}
test('lezer: voegt historie en live per kanaal samen, vergelijkt, en gebruikt alleen leesopdrachten', async () => {
  const split=zonedToUtc(2026,12,16,0,0),H1=series(()=>0.5,{from:T0,to:zonedToUtc(2026,12,2,0,0)}),L1=series(()=>0.5,{from:split,to:T1});
  const data={'energiehuis:gas':H1,'sensor.gas_meter_gas':L1};
  const sock=fakeSocket(data);const r=await readYearComparison({socket:sock,now:NOW});
  assert.ok(sock.calls.every(c=>['recorder/list_statistic_ids','recorder/statistics_during_period'].includes(c)));
  const gas=r.comparison.channels.gasM3;assert.ok(gas.available);assert.equal(gas.periods[0].status,'ok');
  const mo=gas.periods.find(p=>p.period==='month');assert.equal(mo.status,'insufficient','gat tussen 1 en 16 dec');
  assert.equal(r.inventory.find(i=>i.channel==='gasM3').history,true);assert.equal(r.comparison.channels.practiceImportKwh.available,false);assert.deepEqual(r.errors.filter(e=>!/^buitentemperatuur/.test(e)),[],'alleen de ontbrekende temperatuur wordt gemeld');
});
test('lezer: ontbrekende statistiek wordt gemeld in plaats van vervangen', async () => {
  const r=await readYearComparison({socket:fakeSocket({},{ids:['sensor.gas_meter_gas']}),now:NOW});
  const inv=r.inventory.find(i=>i.channel==='gasM3');assert.equal(inv.history,false);assert.match(inv.reason,/geen statistiek energiehuis:gas/);assert.equal(r.comparison.channels.gasM3.available,false);
  assert.deepEqual(Object.keys(DEFAULT_SOURCES).sort(),['gasM3','gridExportKwh','gridImportKwh','practiceImportKwh']);
});

// ---- Regressie 1: eenheden vóór de berekening valideren
test('regressie 1: afwijkende of onbekende eenheden blokkeren het kanaal; m3 en m³ zijn gelijk; geen omrekening', async () => {
  const split=zonedToUtc(2026,12,16,0,0),mk=()=>({'energiehuis:gas':series(()=>0.5,{from:T0,to:split}),'sensor.gas_meter_gas':series(()=>0.5,{from:split,to:T1})});
  const wh=await readYearComparison({socket:fakeSocket(mk(),{units:{'sensor.gas_meter_gas':'Wh'}}),now:NOW});
  assert.equal(wh.comparison.channels.gasM3.available,true,'historie zelf is bruikbaar');assert.equal(wh.inventory.find(i=>i.channel==='gasM3').live,false);assert.match(wh.inventory.find(i=>i.channel==='gasM3').reason,/eenheid onbekend of afwijkend van m³.*Wh/);
  const both=await readYearComparison({socket:fakeSocket(mk(),{units:{'sensor.gas_meter_gas':'MWh','energiehuis:gas':'ft³'}}),now:NOW});assert.equal(both.comparison.channels.gasM3.available,false,'geen enkele bron met de juiste eenheid');
  const unknown=await readYearComparison({socket:fakeSocket(mk(),{units:{'energiehuis:gas':undefined,'sensor.gas_meter_gas':undefined}}),now:NOW});assert.equal(unknown.comparison.channels.gasM3.available,false);assert.match(unknown.inventory.find(i=>i.channel==='gasM3').reason,/onbekend/);
  const m3=await readYearComparison({socket:fakeSocket(mk(),{units:{'energiehuis:gas':'m3','sensor.gas_meter_gas':'m3'}}),now:NOW});assert.equal(m3.comparison.channels.gasM3.available,true);
  const kwhWrong=await readYearComparison({socket:fakeSocket({'energiehuis:p1_import_t1':series(()=>1),'energiehuis:p1_import_t2':series(()=>1)},{units:{'energiehuis:p1_import_t2':'Wh'}}),now:NOW});assert.equal(kwhWrong.comparison.channels.gridImportKwh.available,false,'één tarief met een andere eenheid blokkeert het hele kanaal');
  const lost=await readYearComparison({socket:fakeSocket(mk(),{listFails:true}),now:NOW});assert.equal(lost.comparison.channels.gasM3.available,false,'zonder eenhedenlijst geen berekening');assert.ok(lost.errors.some(e=>/statistiekenlijst/.test(e)));
  const f=await readYearComparison({socket:fakeSocket({...mk(),'sensor.home_cloud_outdoor_temperature':series(()=>5)},{units:{'sensor.home_cloud_outdoor_temperature':'°F'}}),now:NOW});assert.ok(f.errors.some(e=>/°C/.test(e)),'temperatuur in °F wordt niet gebruikt');
});

// ---- Regressie 2: zomer-/wintertijd
test('regressie 2: bij het terugzetten van de klok wordt geen uur van vorig jaar dubbel geteld', () => {
  const from=zonedToUtc(2025,9,1,0,0),fall26=zonedToUtc(2026,10,25,14,0);                      // 25 oktober 2026: klok terug, 25 uur lang
  const m=Y.hourlyChanges([series(t=>t<zonedToUtc(2026,1,1,0,0)?1:2,{from,to:fall26+2*H})]);
  const r=Y.compareYears({now:fall26+30*60e3,channels:{gridImportKwh:m}}),to=r.channels.gridImportKwh.periods[0];
  assert.equal(to.status,'ok');assert.ok(to.skippedAmbiguousHours>=2,'de twee gelijke lokale uren worden niet gepaard');
  assert.equal(to.pairHours+to.skippedAmbiguousHours,to.elapsedHours);
  assert.equal(to.previousValue,to.pairHours,'elk uur van vorig jaar hooguit één keer (1 kWh per uur)');assert.equal(to.currentValue,to.pairHours*2);assert.equal(to.diffValue,to.pairHours);
  const [a,b]=[zonedToUtc(2026,10,25,2,0),zonedToUtc(2026,10,25,2,0)+H];assert.ok(Y.ambiguousHour(a)&&Y.ambiguousHour(b));assert.equal(Y.ambiguousHour(zonedToUtc(2026,10,25,10,0)),false);
});
test('regressie 2b: bij het vooruitzetten van de klok bestaat het overgeslagen uur niet en wordt het nergens gepaard', () => {
  const from=zonedToUtc(2025,2,1,0,0),spring=zonedToUtc(2026,3,29,12,0);                       // 29 maart 2026: 02:00 bestaat niet
  const m=Y.hourlyChanges([series(()=>1,{from,to:spring+2*H})]),r=Y.compareYears({now:spring+30*60e3,channels:{gasM3:m}}).channels.gasM3.periods[0];
  assert.equal(r.status,'ok');assert.equal(r.previousValue,r.currentValue);assert.equal(r.pairHours+r.skippedAmbiguousHours,r.elapsedHours);
  assert.equal(Y.previousHour(zonedToUtc(2026,3,29,3,0),'calendar')!==null,true);
});

// ---- Regressie 3: graaddagcorrectie
test('regressie 3: nul graaddagen, te weinig graaddagen of ongeldige uitkomst blokkeert de weercorrectie', () => {
  const gas=map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.7),warm=v=>{const m=new Map();for(let t=T0;t<T1;t+=H)m.set(t,v(t));return m;};
  const periods=temp=>Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:temp}).channels.gasM3.periods;
  for(const [naam,temp] of [['overal warmer dan 18 °C',warm(()=>22)],['alleen dit jaar nul graaddagen',warm(t=>t<zonedToUtc(2026,1,1,0,0)?4:22)],['alleen vorig jaar nul graaddagen',warm(t=>t<zonedToUtc(2026,1,1,0,0)?22:4)]]){
    for(const p of periods(temp).filter(x=>x.status==='ok')){assert.equal(p.weather.status,'insufficient',naam);assert.match(p.weather.reason,/graaddag/,naam);assert.equal(p.weather.adjustedDiffPct,undefined,naam);}
  }
  const ok=periods(warm(t=>t<zonedToUtc(2026,1,1,0,0)?4:2)).find(p=>p.period==='month');assert.equal(ok.weather.status,'ok');assert.ok(Number.isFinite(ok.weather.adjustedDiffPct));
  const nulGas=Y.compareYears({now:NOW,channels:{gasM3:map(()=>0)},temperature:warm(()=>4)}).channels.gasM3.periods.find(p=>p.period==='month');assert.equal(nulGas.weather.status,'insufficient');
  for(const p of periods(warm(()=>22)))if(p.weather)assert.ok(!JSON.stringify(p.weather).match(/NaN|Infinity|null/),'geen ongeldige waarden in de uitkomst');
  assert.ok(Y.MIN_DEGREE_DAYS>0);
});

// ---- Regressie 4: gedeeltelijke dekking expliciet
test('regressie 4: bij gedeeltelijke dekking staat het aantal vergeleken uren erbij en is de som gemarkeerd als gedeeltelijk', () => {
  const hole=t=>t>=zonedToUtc(2026,12,4,0,0)&&t<zonedToUtc(2026,12,7,0,0);                       // 3 van 21 dagen ontbreken: 86% dekking
  const gas=map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.9,{hole}),r=Y.compareYears({now:NOW,channels:{gasM3:gas}}),mo=r.channels.gasM3.periods.find(p=>p.period==='month'),to=r.channels.gasM3.periods[0];
  assert.equal(mo.status,'ok');assert.equal(mo.partial,true);assert.ok(mo.comparedHours<mo.elapsedHours);assert.match(mo.scope,/^gedeeltelijk: \d+ van \d+ uur vergeleken$/);
  assert.equal(to.partial,false);assert.match(to.scope,/^volledig: /);assert.equal(to.comparedHours,to.elapsedHours);
  const note=Y.yearAdvice(r).find(n=>n.period==='month');assert.ok(note);assert.match(note.text,/gedeeltelijke som: \d+ van \d+ uur vergeleken/);assert.match(note.basis,/gedeeltelijk/);
  const full=Y.yearAdvice(Y.compareYears({now:NOW,channels:{gasM3:map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.9)}})).find(n=>n.period==='month');assert.ok(!/gedeeltelijke som/.test(full.text));assert.match(full.text,/\d+ van \d+ uur vergeleken/);
});

// ---- Regressie P2: gas en graaddagen over exact dezelfde gekoppelde uren
test('regressie P2: gelijk verbruik en 20% ontbrekende temperatuur aan één kant geeft 0% gecorrigeerd verschil, geen schijnverschil', () => {
  const gas=map(()=>0.5),start=Y.localStart(NOW,'month'),elapsed=Math.floor(NOW/H)-start/H;
  const temp=missing=>{const m=new Map();for(let t=T0;t<T1;t+=H)m.set(t,4);for(let i=0;i<missing;i++)m.delete(start+i*H);return m;};       // alleen kant "nu" mist uren aan het begin van de maand
  const month=t=>Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:t}).channels.gasM3.periods.find(p=>p.period==='month');
  const m20=month(temp(Math.round(elapsed*0.2)));
  assert.equal(m20.status,'ok');assert.equal(m20.diffValue,0,'gelijk verbruik');assert.equal(m20.weather.status,'ok');
  assert.equal(m20.weather.adjustedDiffPct,0,'gelijk verbruik bij gelijke temperatuur: geen gecorrigeerd verschil (de oude telling gaf circa +25%)');
  assert.equal(m20.weather.hoursUsed,elapsed-Math.round(elapsed*0.2));assert.equal(m20.weather.hoursOf,elapsed);assert.match(m20.weather.basis,/dezelfde \d+ van \d+ vergeleken uren/);
  assert.equal(m20.weather.degreeDaysCurrent,m20.weather.degreeDaysPrevious,'beide kanten over dezelfde uren');
  const m30=month(temp(Math.round(elapsed*0.3)));
  assert.equal(m30.weather.status,'insufficient','onder 80% gezamenlijke dekking: geen correctie');assert.equal(m30.weather.adjustedDiffPct,undefined);assert.match(m30.weather.reason,/slechts in \d+%/);
  const noteText=Y.yearAdvice(Y.compareYears({now:NOW,channels:{gasM3:map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.9)},temperature:temp(Math.round(elapsed*0.3))})).find(n=>n.period==='month').text;
  assert.match(noteText,/Niet gecorrigeerd/);assert.ok(!/Gecorrigeerd voor de buitentemperatuur/.test(noteText));
});
test('regressie P2b: ontbrekend gas aan één kant sluit dat uur ook uit de graaddagen uit', () => {
  const start=Y.localStart(NOW,'month'),hole=t=>t>=start&&t<start+24*H;                      // 1 dag gas onbekend (dit jaar)
  const gas=map(()=>0.5,{hole}),temp=new Map();for(let t=T0;t<T1;t+=H)temp.set(t,t<start?4:(t%(2*H)?3:5));
  const w=Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:temp}).channels.gasM3.periods.find(p=>p.period==='month');
  assert.equal(w.status,'ok');assert.equal(w.weather.hoursUsed,w.comparedHours,'gas en temperatuur over precies dezelfde uren');
});

// ---- Weer van vorig jaar uit de landelijke temperatuur
test('landelijke temperatuur vult aan als de eigen sensor vorig jaar niet dekt; beide jaren altijd uit dezelfde bron',()=>{
  const old=t=>t<zonedToUtc(2026,1,1,0,0),gas=map(t=>old(t)?1.6:0.8),temps=f=>{const m=new Map();for(let t=T0;t<T1;t+=H)m.set(t,f(t));return m;};
  const nat=temps(t=>old(t)?2:10),kort=new Map([...temps(()=>30)].filter(([t])=>!old(t)));       // eigen sensor wijkt sterk af en kent vorig jaar niet
  const p=(o)=>Y.compareYears({now:NOW,channels:{gasM3:gas,gridImportKwh:gas,gridExportKwh:gas},...o}).channels,mo=c=>c.periods.find(x=>x.period==='month');
  const r=p({temperature:kort,national:nat}),g=mo(r.gasM3);
  assert.equal(g.diffPct,-50);assert.equal(g.weather.status,'ok');assert.equal(Math.abs(g.weather.adjustedDiffPct),0,'half zoveel graaddagen, half zoveel gas');assert.match(g.weather.source,/landelijke/);
  assert.deepEqual([g.outdoor.current,g.outdoor.previous],[10,2],'niet gemengd met de eigen sensor');assert.deepEqual([mo(r.gridImportKwh).outdoor.current,mo(r.gridImportKwh).weather],[10,undefined]);assert.equal(mo(r.gridExportKwh).outdoor,undefined);
  assert.match(mo(p({temperature:temps(t=>old(t)?3:9),national:nat}).gasM3).weather.source,/eigen/);
  const zonder=mo(p({temperature:kort}).gasM3);assert.equal(zonder.weather.status,'insufficient');assert.equal(zonder.outdoor,undefined);
  const notes=Y.yearAdvice(Y.compareYears({now:NOW,channels:{gasM3:map(t=>old(t)?0.5:0.9),gridImportKwh:map(t=>old(t)?0.5:0.9)}}));assert.ok(notes.length);assert.ok(notes.every(n=>n.severity==='info'),'zonder correctie geen waarschuwing');
});
test('landelijke temperatuur ophalen: vaste openbare punten, alleen verstreken en volledige uren, fouten zichtbaar',async()=>{
  const {fetchClimate}=require('../agent/beta/weather-client.cjs');let url,opt;const time=[-2,-1,0,1].map(i=>(NOW+i*H)/1000),site=v=>({hourly:{time,temperature_2m:v}});
  const get=body=>fetchClimate({now:()=>NOW,fetcher:async(u,o)=>{url=new URL(u);opt=o;return {ok:true,json:async()=>body};}});
  const m=await get([site([1,2,3,4]),site([3,null,5,6]),site([5,6,7,8])]);assert.deepEqual([...m],[[NOW-2*H,3],[NOW,5]]);
  assert.equal(url.origin,'https://archive-api.open-meteo.com');assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');assert.deepEqual([...url.searchParams.keys()].sort(),['end_date','hourly','latitude','longitude','start_date','timeformat','timezone']);
  assert.ok(Date.parse(url.searchParams.get('start_date'))<=NOW-399*24*H);
  await assert.rejects(get([site([1,2,3,4])]),/aantal punten/);await assert.rejects(get([{},{},{}]),/uurreeks/);await assert.rejects(fetchClimate({fetcher:async()=>({ok:false,status:429})}),/daglimiet/);
});
