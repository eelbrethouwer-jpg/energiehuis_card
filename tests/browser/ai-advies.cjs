'use strict';
// AI Advies in de echte kaart (Chromium): hoofdscherm, tab met drie segmenten, ontbrekende/verouderde gegevens. Alleen fictieve, als TESTDATA gemarkeerde status.
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('content-type',req.url==='/card.js'?'text/javascript':'text/html');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
const now=Date.now(),iso=ms=>new Date(ms).toISOString();
const status=(over={})=>({demo:true,agent:{status:'active',live:true,heartbeat:iso(now-30000),lastAnalysis:iso(now-120000)},latest:{costs:{electricityMonth:150,targetEur:200,complete:false}},advice:[],activities:[],savings:{latestSimulatedOpportunityEur:1.5},
 view:{schema:1,agent:{state:'live',label:'Actief',lastAnalysis:iso(now-120000),heartbeat:iso(now-30000)},
  dataQuality:{overall:'partial',sources:[{key:'net',label:'P1 (net)',quality:'measured'},{key:'price',label:'Stroomprijs',quality:'stale'},{key:'solar',label:'Zonnepanelen',quality:'missing'}],missing:['Zonnepanelen'],stale:['Stroomprijs'],analysisAgeMinutes:2,priceFreshness:'unverified'},
  top:{id:'t1',kind:'charge_plan',kindLabel:'Laadplan Cupra',title:'Laadplan 30 kWh <script>x</script>',reason:'Goedkoopste verdeling tot de vertrektijd op bekende prijzen.',action:'Alleen advies. De agent kan laden niet starten, stoppen of wijzigen.',createdAt:iso(now-60000),expiresAt:iso(now+36e5),savingEur:1.5,savingBasis:'simulation',
   calculation:{baselineCostEur:4,expectedCostEur:2.5,differenceEur:1.5,kwh:30,blocks:[{start:iso(now+72e5),end:iso(now+108e5),kwh:15,costEur:1.2}],text:'Directe start kost € 4,00; het voorgestelde schema kost € 2,50 op de bekende prijzen. Verschil € 1,50 (simulatie).'},confidence:{level:'laag',why:['Stroomprijs: verouderd','Actualiteit van de prijsverwachting is niet aantoonbaar']}},
  active:[],history:[{id:'h1',kind:'budget',kindLabel:'Maandbudget',title:'Maandbudget nadert',createdAt:iso(now-864e5),expiresAt:iso(now-1000),expired:true,superseded:false,savingEur:null}],note:''},...over});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.env.EH_BROWSER_CHANNEL?{channel:process.env.EH_BROWSER_CHANNEL}:{})});
 const dir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../artifacts');fs.mkdirSync(dir,{recursive:true});
 try{
  for(const width of [320,390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   let body=status();
   await page.route('http://127.0.0.1:8765/status',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':base},body:JSON.stringify(body)}));
   await page.goto(base);
   // 1. Hoofdscherm: compact advies alleen met ingesteld statusadres
   await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false,agent_status_url:'http://127.0.0.1:8765/status'});c._hass={states:{},connected:true,callWS:async()=>[]};c._render();});
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-home'),null,{timeout:8000});
   const home=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;const h=r.querySelector('.ehag-home');const b=h.getBoundingClientRect();return {script:!!r.querySelector('script'),text:h.textContent,w:b.width,vw:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,btn:h.querySelector('button').getBoundingClientRect().height};});
   assert.match(home.text,/AI ADVIES · TESTDATA/);assert.match(home.text,/Laadplan 30 kWh/);assert.match(home.text,/Simulatie: € 1,50/);assert.equal(home.script,false,'geen script-element uit adviestekst');
   assert.ok(home.btn>=44,'aanraakdoel');assert.equal(home.overflow,false,`overflow home ${width}px`);
   if(width!==320)await page.screenshot({path:path.join(dir,`ai-advies-home-${width}.png`)});
   // 2. Tab: Advies, Historie, Status
   await page.evaluate(()=>{document.querySelector('energiehuis-card').shadowRoot.querySelector('[data-ehag-open]').click();});
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-top'));
   let t=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;return {nav:[...r.querySelectorAll('.navitem')].map(x=>x.getAttribute('aria-label')),text:r.querySelector('.ehag').textContent,html:r.innerHTML.includes('<script>x'),overflow:document.documentElement.scrollWidth>innerWidth};});
   assert.ok(t.nav.includes('AI Advies'));
   assert.match(t.text,/Waarom:/);assert.match(t.text,/Betrouwbaarheid: laag/);assert.match(t.text,/Stroomprijs: verouderd/);assert.match(t.text,/Ontbreekt: Zonnepanelen/);assert.match(t.text,/Verouderd: Stroomprijs/);assert.match(t.text,/Mogelijke besparing: € 1,50/);assert.match(t.text,/geen gerealiseerde besparing/);
   assert.equal(t.html,false,'geen ongeëscapete HTML');assert.equal(t.overflow,false,`overflow advies ${width}px`);
   if(width!==320)await page.screenshot({path:path.join(dir,`ai-advies-${width}.png`),fullPage:true});
   await page.evaluate(()=>document.querySelector('energiehuis-card')._ehNvGo('agent','history'));await page.waitForFunction(()=>/ADVIESHISTORIE/.test(document.querySelector('energiehuis-card').shadowRoot.textContent),null,{timeout:8000});
   t=await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag').textContent);assert.match(t,/Maandbudget nadert/);assert.match(t,/verlopen/);
   await page.evaluate(()=>document.querySelector('energiehuis-card')._ehNvGo('agent','status'));await page.waitForFunction(()=>/AGENTSTATUS/.test(document.querySelector('energiehuis-card').shadowRoot.textContent),null,{timeout:8000});
   t=await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag').textContent);assert.match(t,/Gegevensbronnen/);assert.match(t,/verouderd/);assert.match(t,/ontbreekt/);assert.match(t,/Laatste succesvolle analyse/);
   assert.deepEqual(errors,[]);
   console.log(`PASS AI Advies ${width}px: hoofdscherm, advies+uitleg, historie, status, ontbrekende/verouderde gegevens, geen overflow`);
   await page.close();
  }
  // 3. Zonder bereikbare agent: geen advies op Home, tab zegt dat eerlijk
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'nl-NL'});
  await page.route('http://127.0.0.1:8765/status',route=>route.abort());
  await page.goto(base);
  await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false,agent_status_url:'http://127.0.0.1:8765/status'});c._hass={states:{},connected:true,callWS:async()=>[]};c._render();c._ehNvGo('agent','insights');});
  await page.waitForFunction(()=>/Niet bereikbaar/.test(document.querySelector('energiehuis-card').shadowRoot.textContent));
  const off=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;return {home:!!r.querySelector('.ehag-home'),text:r.querySelector('.ehag').textContent};});
  assert.equal(off.home,false);assert.doesNotMatch(off.text,/€ 1,50/);
  console.log('PASS AI Advies: agent onbereikbaar → geen verzonnen advies');
  await page.close();
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
