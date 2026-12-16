'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('content-type',req.url==='/card.js'?'text/javascript':'text/html');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,...(process.env.EH_BROWSER_CHANNEL?{channel:process.env.EH_BROWSER_CHANNEL}:{})});
 const dir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../artifacts');fs.mkdirSync(dir,{recursive:true});
 try{
  for(const width of [320,390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('http://127.0.0.1:8765/status',route=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':`http://127.0.0.1:${server.address().port}`},body:JSON.stringify({demo:true,agent:{status:'active',live:true,heartbeat:new Date().toISOString(),lastAnalysis:new Date().toISOString()},latest:{costs:{electricityMonth:180.41,targetEur:200,complete:false}},savings:{latestSimulatedOpportunityEur:4.2,verifiedSavingEur:null},advice:[{kind:'charge_advice',title:'Laadplanning ter beoordeling',reason:'Gecombineerde strategie voor een volledige sessie.',action:'Alleen advies. Geen bediening.',savingBasis:'simulation',estimatedSavingEur:4.2,expiresAt:new Date(Date.now()+3600000).toISOString()}]})}));
   await page.goto(`http://127.0.0.1:${server.address().port}`);
   await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:false});c._hass={states:{},connected:true,callWS:async()=>[]};c._render();c._ehNvGo('agent','insights');});
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-status')?.textContent==='Actief');
   const result=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;return {nav:[...r.querySelectorAll('.navitem')].map(x=>x.getAttribute('aria-label')),text:r.querySelector('.ehag')?.textContent,overflow:document.documentElement.scrollWidth>innerWidth+1};});
   assert.deepEqual(result.nav,['Home','Energie','Auto','Geld','AI Advies','Meer']);
   assert.match(result.text,/Simulatie, geen gerealiseerde besparing/);
   assert.match(result.text,/Aangetoonde besparing/);
   assert.equal(result.overflow,false,`Agent page overflow at ${width}px`);
   assert.deepEqual(errors,[]);
   if(width!==320)await page.screenshot({path:path.join(dir,`agent-${width}.png`),fullPage:true});
   console.log(`PASS Agent ${width}px: live status, advice, savings labels, no overflow`);
   await page.close();
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
