// Synthetic data only. Read-only explanation in Laadverwachting; zero HA writes.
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
 await page.clock.setFixedTime(new Date('2026-12-03T22:15:00Z'));
 await page.goto('http://127.0.0.1:'+server.address().port);
 const setup=(opts)=>page.evaluate((o)=>{
  const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false});
  const state=(n,u)=>({state:String(n),last_updated:new Date().toISOString(),attributes:{unit_of_measurement:u}});
  const conf=c.config,states={[conf.laden]:state(0,'W'),[conf.net]:state(500,'W'),[conf.cupra]:state(30,'%'),[conf.prijs]:state(.25,'€/kWh')};
  if(o.house)states[conf.huis]=state(o.house,'W');
  const base=Math.floor(Date.now()/3600000)*3600000;
  const pr=[.30,.28,.25,.10,.08,.09,.11,.20,.22,.3,.3,.3];
  states[conf.prijs].attributes.forecast=pr.map((p,i)=>({start:new Date(base+i*3600000).toISOString(),price:o.gaps&&(i===4||i===5)?null:(o.neg&&i===3?-0.05:p)})).filter(x=>x.price!==null);
  window.serviceCalls=0;c._hass={states,callWS:async()=>({}),callService(){window.serviceCalls++;}};
  c._ehNvOff=true;c._view='charge';c._departure=o.dep;c._simNeed=o.need;c._simPower=o.kw;c._eh17SessionsLoading=true;
  c._eh17Sessions={at:Date.now(),sessions:[]};c._render();
 },opts);
 const noScroll=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1&&document.body.scrollWidth<=window.innerWidth+1),'geen horizontaal scrollen');
 // Scenario 1: haalbaar plan met huisbelasting bekend.
 await setup({house:500,dep:'2026-12-04T09:00',need:30,kw:7.4});
 const ex=page.locator('.eh17-explain');
 assert.equal(await ex.count(),1);
 const t=await ex.innerText();
 assert.match(t,/Waarom dit moment/);assert.match(t,/Plan laadt 30,0 kWh|Plan laadt 30\.0 kWh/);
 assert.match(t,/Prijsrang/);assert.match(t,/Besparing t\.o\.v\. direct/);assert.match(t,/voor vertrek/);
 assert.doesNotMatch(t,/Huisbelasting onbekend/);
 await noScroll();
 // Scenario 2: onbekende huisbelasting, prijsgaten, negatieve prijs, niet passend.
 await setup({dep:'2026-12-03T23:45',need:40,kw:3.7,gaps:true,neg:true});
 const t2=await page.locator('.eh17-explain').innerText();
 assert.match(t2,/Huisbelasting onbekend/);assert.match(t2,/geen prijs|Niet alles past/);
 assert.ok(await page.locator('.eh17-explain-warn li').count()>=2);
 await noScroll();
 await setup({house:500,dep:'2026-12-04T09:00',need:30,kw:7.4,neg:true,gaps:true});
 const t3=await page.locator('.eh17-explain').innerText();
 assert.match(t3,/geen prijs/);
 await noScroll();
 // Bestaande kaarten blijven aanwezig; alleen lezen.
 assert.equal(await page.locator('.eh17-option').count(),3);
 assert.equal(await page.evaluate(()=>window.serviceCalls),0);assert.deepEqual(errors,[]);
 console.log('Charge explain UI OK: samenvatting, prijsrang, besparing, eindmarge, waarschuwingen, 390 px zonder horizontaal scrollen, 0 servicecalls.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
