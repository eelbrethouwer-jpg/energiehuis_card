// Causale simulatie in batterijpagina: synthetische data, alleen lezen.
'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.EH_PLAYWRIGHT_MODULES||process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/card.js'?'text/javascript':'text/html');res.end(req.url==='/card.js'?source:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522}energiehuis-card{display:block;max-width:900px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Europe/Amsterdam',locale:'nl-NL'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-11-01T12:00:00Z')});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(()=>{
  const card=document.querySelector('energiehuis-card');
  const state=(unit,value)=>({state:String(value),attributes:{unit_of_measurement:unit}});
  window.serviceCalls=0;
  const h={states:{'sensor.in':state('kWh',100),'sensor.out':state('kWh',50),'sensor.price':state('€/kWh',.25)},
   callService:()=>{window.serviceCalls++;},
   callWS:async q=>{
    if(q.type==='history/history_during_period')return [];
    if(q.type!=='recorder/statistics_during_period')return {};
    const result={};
    for(const id of q.statistic_ids){
      result[id]=[];
      for(let t=Date.parse(q.start_time);t<Date.parse(q.end_time);t+=(q.period==='5minute'?300000:3600000)){
        const hour=new Date(t).getUTCHours();
        result[id].push({start:t,change:id==='sensor.in'?(hour>=12?2:0):(hour<12?2:0),mean:.25});
      }
    }
    return result;
   }};
  h.states['sensor.price'].attributes.forecast=Array.from({length:24},(_,i)=>({start:new Date(Date.parse('2026-11-01T13:00:00Z')+i*3600000).toISOString(),price:i===3?.04:.18+i*.004}));
  card.setConfig({import:'sensor.in',export:'sensor.out',prijs:'sensor.price',mobile_fixed_navigation:false});
  card.hass=h;card._view='battery';card._render();
 });
 await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('[data-eh22-invest="10"]'));
 await page.locator('[data-eh26-tab="returns"]').click();
 const box=page.locator('.eh20-causal');
 assert.equal(await box.count(),1);
 let t=await box.innerText();
 assert.match(t,/Causale simulatie \(zonder toekomstige prijzen\)/);
 assert.match(t,/Dekking: \d+ \/ \d+ uren met P1-data/);
 assert.match(t,/Geen jaarcijfer en geen terugverdientijd: minder dan 28 geobserveerde dagen/,'7 dagen: eerlijk geen jaarcijfer');
 assert.match(await box.locator('.eh20-kpis').innerText(),/Per jaar \(indicatie\)\D*$/);
 // Bestaande financiële sectie blijft aanwezig.
 assert.match(await page.locator('.eh22-finance').innerText(),/Batterij 4.0/);
 await page.locator('[data-eh22-period="30"]').click();
 await page.waitForFunction(()=>document.querySelector('energiehuis-card')._eh20Battery?.days===30&&!document.querySelector('energiehuis-card')._eh20Loading);
 t=await page.locator('.eh20-causal').innerText();
 assert.match(t,/Causale simulatie/);
 assert.match(t,/Per maand/);
 const sum=page.locator('.eh20-causal summary').first();await sum.waitFor({state:'visible'});await sum.scrollIntoViewIfNeeded();const sb=await sum.boundingBox();
 assert.ok(sb.height>=44,'tikdoel >= 44 px, was '+sb.height);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'geen horizontaal scrollen op 390 px');
 assert.equal(await page.evaluate(()=>window.serviceCalls),0);assert.deepEqual(errors,[]);
 console.log('Causal battery UI OK:',t.replace(/\s+/g,' ').slice(0,200));
 await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1);});
