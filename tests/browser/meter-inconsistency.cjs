// Synthetic data only. Meterinconsistentie-melding in Historie huisverbruik; synthetisch, alleen lezen.
'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.EH_PLAYWRIGHT_MODULES||process.cwd()]}));
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/card.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
let browser;
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:900},timezoneId:'Europe/Amsterdam',locale:'nl-NL'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-12-03T12:00:00Z'));
 await page.goto('http://127.0.0.1:'+server.address().port);
 const render=(bad)=>page.evaluate((bad)=>{
  const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false});
  window.serviceCalls=0;c._hass={states:{},callWS:()=>new Promise(()=>{}),callService(){window.serviceCalls++;}};
  c._ehNvOff=true;c._detail='home';c._metricPeriod='7d';
  const lim=ehPeriodLimits('7d');
  const bins=ehWindows(lim).map((b,i)=>({...b,home:i===2&&bad?0:5,inconsistent:!!(i===2&&bad),estimated:false}));
  c._metricResult={key:'k',type:'home',period:'7d',limits:lim,buckets:bins,raw:[],comparison:null,error:null,fetched:Date.now()};
  c._metricLoadingKey='k';c._render();
 },bad);
 await render(true);
 const note=page.locator('.eh-meter-inconsistent');assert.ok(await page.evaluate(()=>{const e=document.querySelector('energiehuis-card').shadowRoot.querySelector('.eh-meter-inconsistent');const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).display!=='none'}),'melding is zichtbaar');
 assert.equal(await note.count(),1);
 assert.match(await note.textContent(),/Meters kloppen hier niet met elkaar \(1 tijdvak\)/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'geen horizontaal scrollen');
 await render(false);
 assert.equal(await page.locator('.eh-meter-inconsistent').count(),0);
 assert.equal(await page.evaluate(()=>window.serviceCalls),0);assert.deepEqual(errors,[]);
 console.log('Meter inconsistency UI OK');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
