// Testpakket: routes x viewports (iPhone 390x844, tablet landscape 1280x800, desktop 1440x900) met screenshots.
// Gesimuleerde HA-entiteiten; geen echte apparaten en geen servicecalls. WebKit is lokaal niet beschikbaar (niet uitgevoerd).
'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.EH_PLAYWRIGHT_MODULES||process.cwd()]}));
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const outDir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../testpakket/uitvoer/screenshots');
fs.mkdirSync(outDir,{recursive:true});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/card.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
const VIEWPORTS=[['iphone-390',{width:390,height:844}],['tablet-1280x800',{width:1280,height:800}],['desktop-1440',{width:1440,height:900}]];
const ROUTES=['overview','charge','battery','costs','more','balance'];
let browser,checks=0;
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 browser=await chromium.launch({headless:true});
 for(const [vname,vp] of VIEWPORTS){
  const ctx=await browser.newContext({viewport:vp,timezoneId:'Europe/Amsterdam',locale:'nl-NL'});
  const page=await ctx.newPage();
  const errors=[];page.on('pageerror',e=>errors.push('pageerror: '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push('console: '+m.text());});
  await page.clock.setFixedTime(new Date('2026-12-03T22:30:00Z'));
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>{
   const c=document.querySelector('energiehuis-card');c.setConfig({mobile_fixed_navigation:true});
   const st=(n,u,extra)=>({state:String(n),last_updated:new Date().toISOString(),attributes:Object.assign({unit_of_measurement:u},extra||{})});
   const conf=c.config,states={[conf.net]:st(800,'W'),[conf.zonnepanelen]:st(0,'W'),[conf.laden]:st(0,'W'),[conf.huis]:st(650,'W'),[conf.cupra]:st(42,'%'),[conf.prijs]:st(.24,'€/kWh')};
   const base=Math.floor(Date.now()/3600000)*3600000;
   states[conf.prijs].attributes.forecast=Array.from({length:24},(_,i)=>({start:new Date(base+i*3600000).toISOString(),price:.15+.1*Math.abs(Math.sin(i/4))}));
   window.serviceCalls=0;window.wsCalls=0;
   c._hass={states,callWS:async()=>{window.wsCalls++;return {};},callService(){window.serviceCalls++;}};
   c._departure=new Date(base+10*3600000).toISOString().slice(0,16);
  });
  for(const route of ROUTES){
   await page.evaluate((r)=>{const c=document.querySelector('energiehuis-card');c._view=r;c._detail=null;c._render();},route);
   await page.waitForTimeout(150);
   const info=await page.evaluate(()=>{const c=document.querySelector('energiehuis-card'),root=c.shadowRoot;return {text:(root.textContent||'').trim().length,sw:document.documentElement.scrollWidth,iw:window.innerWidth,cw:c.getBoundingClientRect().width};});
   assert.ok(info.text>50,vname+'/'+route+': kaart is leeg');checks++;
   assert.ok(info.sw<=info.iw+1,vname+'/'+route+': horizontaal scrollen ('+info.sw+'>'+info.iw+')');checks++;
   await page.screenshot({path:path.join(outDir,vname+'-'+route+'.png'),fullPage:true});
  }
  // Mobiele hoofdnavigatie: aanwezig, past in de viewport en elke knop is minimaal 44 px hoog (tikdoel).
  if(vname==='iphone-390'){
   await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');c._view='overview';c._render();});
   const nav=await page.evaluate(()=>{const r=document.querySelector('energiehuis-card').shadowRoot;const n=[...r.querySelectorAll('nav')].sort((a,b)=>b.querySelectorAll('button').length-a.querySelectorAll('button').length)[0];if(!n)return null;const nb=n.getBoundingClientRect();const bs=[...n.querySelectorAll('button')].map(b=>b.getBoundingClientRect()).filter(b=>b.width>0);return {w:nb.width,vw:window.innerWidth,count:bs.length,minH:Math.min(...bs.map(b=>b.height)),minW:Math.min(...bs.map(b=>b.width))};});
   assert.ok(nav,'hoofdnavigatie ontbreekt');
   assert.ok(nav.w<=nav.vw+1,'navigatie breder dan viewport');assert.ok(nav.count>=5,'minimaal 5 tabs, was '+nav.count);
   assert.ok(nav.minH>=44,'tikdoel < 44 px hoog: '+nav.minH);assert.ok(nav.minW>=44,'tikdoel < 44 px breed: '+nav.minW);checks+=4;
  }
  assert.equal(await page.evaluate(()=>window.serviceCalls),0,'geen servicecalls');checks++;
  assert.deepEqual(errors,[],vname+': onverwachte JS-/consolefouten');checks++;
  // Herladen: opgeslagen contract blijft behouden (gegevensbehoud) en kaart start zonder fouten.
  await page.evaluate(()=>localStorage.setItem('energiehuis.electricity-contracts.v1',JSON.stringify({version:1,contracts:[{id:'p1',name:'Persist',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.2,exportFee:.01}]})));
  await page.reload();
  const kept=await page.evaluate(()=>JSON.parse(localStorage.getItem('energiehuis.electricity-contracts.v1')).contracts.length);
  assert.equal(kept,1,'contract behouden na herladen');checks++;
  assert.deepEqual(errors,[],vname+': fouten na herladen');checks++;
  await ctx.close();
 }
 console.log('Pakket-viewports OK: '+VIEWPORTS.length+' viewports x '+ROUTES.length+' routes, '+checks+' controles, screenshots in '+outDir);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
