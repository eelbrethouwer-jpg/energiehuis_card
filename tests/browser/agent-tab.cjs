'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('content-type',req.url==='/card.js'?'text/javascript':'text/html');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,...(process.env.EH_CHROMIUM_PATH?{executablePath:process.env.EH_CHROMIUM_PATH}:process.env.EH_BROWSER_CHANNEL?{channel:process.env.EH_BROWSER_CHANNEL}:{})});
 const dir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../artifacts');fs.mkdirSync(dir,{recursive:true});
 try{
  for(const width of [320,390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`http://127.0.0.1:${server.address().port}`);
   await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false});const now=new Date().toISOString(),end=new Date(Date.now()+3600000).toISOString();
    const snapshot={schema:1,agent:{status:'active',heartbeat:now,lastAnalysis:now},
     latest:{costs:{electricityMonth:180.41,gasMonth:40,fixedMonth:20,fixedKnown:true,targetEur:200},
      forecast:{monthlyForecast:250,rangeEur:[230,270],quality:'indicative'},
      chargingPlan:{status:'ready',departAt:end,completeHorizon:true,sessions:[{kwh:30,feasible:true,costEur:4,directCostEur:8,savingEur:4,blocks:[{start:now,end}]}]}},
     savings:{latestSimulatedOpportunityEur:4},advice:[{kind:'charge_plan',title:'Laadplanning',reason:'Simulatie',action:'Alleen advies.',savingBasis:'simulation',estimatedSavingEur:4,expiresAt:end}]};
    c._hass={states:{'sensor.energiehuis_energy_agent':{state:'active',attributes:{snapshot}}},connected:true,callWS:async()=>[]};c._render();c._ehNvGo('agent','insights');});
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-status')?.textContent==='Actief');
   const result=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;return {nav:[...r.querySelectorAll('.navitem')].map(x=>x.getAttribute('aria-label')),text:r.querySelector('.ehag')?.textContent,overflow:document.documentElement.scrollWidth>innerWidth+1};});
   assert.deepEqual(result.nav,['Home','Energie','Auto','Geld','Agent','Meer']);
   assert.match(result.text,/Simulatie, geen gerealiseerde besparing/);
   assert.match(result.text,/Aangetoonde besparing/);
   assert.match(result.text,/Maandprognose/);assert.match(result.text,/Cupra laadplanning/);assert.match(result.text,/30 kWh/);
   assert.equal(result.overflow,false,`Agent page overflow at ${width}px`);
   assert.deepEqual(errors,[]);
   if(width!==320)await page.screenshot({path:path.join(dir,`agent-${width}.png`),fullPage:true});
   console.log(`PASS Agent ${width}px: live status, advice, savings labels, no overflow`);
   await page.close();
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
