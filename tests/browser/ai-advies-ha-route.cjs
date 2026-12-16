'use strict';
// A3: AI Advies via de geauthenticeerde Home Assistant-route (hass.callApi). De browser maakt GEEN rechtstreekse verbinding met een agentpoort.
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../../energiehuis-card.js'),'utf8');
const server=http.createServer((req,res)=>{res.setHeader('content-type',req.url==='/card.js'?'text/javascript':'text/html');res.end(req.url==='/card.js'?source:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#071522;font-family:Arial}energiehuis-card{display:block;max-width:1100px;margin:auto}</style><script src="/card.js"></script><energiehuis-card></energiehuis-card>');});
const now=Date.now(),iso=ms=>new Date(ms).toISOString();
const advice=()=>({schema:1,generatedAt:iso(now),demo:true,costs:{electricityMonth:150,gasMonth:null,knownMonthly:150,targetEur:200,complete:false},savings:{},
 view:{schema:1,agent:{state:'live',label:'Actief',lastAnalysis:iso(now-120000),heartbeat:iso(now-30000)},
  dataQuality:{overall:'partial',sources:[{key:'net',label:'P1 (net)',quality:'measured'}],missing:['Gaskosten (maand) — niet ingesteld'],stale:[],costs:{complete:false,missing:['Gaskosten (maand)']},priceValidation:null,analysisAgeMinutes:2},
  reliability:{level:'matig',reasons:['Ontbreekt: Gaskosten (maand) — niet ingesteld']},budget:{targetEur:200,knownEur:150,complete:false,fraction:0.75,status:'onvolledig',forecast:{kind:'ondergrens',eur:180,note:'Onvolledig: gas ontbreekt; de werkelijke kosten zijn hoger of gelijk.'},note:'Gaskosten of stroomkosten ontbreken: het getoonde bedrag is een ondergrens en er is geen definitieve prognose.'},potentialSavings:{possibleEur:1.5,basis:'simulation',items:[{id:'a',title:'A',savingEur:1.5,counted:true,why:'Beste laadplan'},{id:'b',title:'B',savingEur:1.2,counted:false,why:'Telt niet mee: zelfde laadbehoefte als het beste plan'}],realised:null,rule:'Alleen het beste laadplan telt; overige adviezen hebben geen berekende besparing. Mogelijk en gerealiseerd worden nooit opgeteld.'},
  top:{id:'b1',kind:'budget',kindLabel:'Maandbudget',title:'Maandbudget nadert',reason:'Gemeten stroomkosten € 150,00 van € 200,00.',action:'Controleer grote verbruikers.',createdAt:iso(now-1000),expiresAt:iso(now+36e5),savingEur:null,savingBasis:'unknown',calculation:null,confidence:{level:'matig',why:['Gaskosten (maand) ontbreekt: maandkosten zijn onvolledig (de getoonde kosten zijn een ondergrens)']}},
  active:[],historySummary:{total:3,active:1,expired:1,superseded:1},
  history:[{id:'1',kind:'budget',kindLabel:'Maandbudget',title:'Maandbudget nadert',reason:'Reden A',createdAt:iso(now-1000),expiresAt:iso(now+36e5),expired:false,superseded:false,savingEur:null,savingBasis:'unknown'},
   {id:'2',kind:'solar',kindLabel:'Zonneoverschot',title:'Terugkerend zonneoverschot',reason:'Reden B',createdAt:iso(now-9e8),expiresAt:iso(now-8e8),expired:true,superseded:false,savingEur:null,savingBasis:'unknown'},
   {id:'3',kind:'charge_plan',kindLabel:'Laadplan Cupra',title:'Laadplan 40 kWh',reason:'Reden C',createdAt:iso(now-5e8),expiresAt:iso(now-4e8),expired:true,superseded:true,savingEur:1.2,savingBasis:'simulation',powerSource:'configured'}]}});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,...(process.env.EH_BROWSER_CHANNEL?{channel:process.env.EH_BROWSER_CHANNEL}:{})});
 try{
  for(const width of [390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'});
   const errors=[],direct=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/:(8765|8766)\b/.test(r.url()))direct.push(r.url());});
   await page.goto(base);
   await page.evaluate(a=>{const c=document.querySelector('energiehuis-card');window.__calls=[];c.setConfig({mobile_fixed_navigation:false});c._hass={states:{},connected:true,callWS:async()=>[],callApi:async(m,p)=>{window.__calls.push([m,p]);return a;}};c._render();},advice());
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-home'),null,{timeout:8000});
   const home=await page.evaluate(()=>({calls:window.__calls,text:document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-home').textContent,overflow:document.documentElement.scrollWidth>innerWidth}));
   assert.deepEqual(home.calls[0],['GET','energiehuis_energy_agent/advice']);assert.match(home.text,/Maandbudget nadert/);assert.match(home.text,/TESTDATA/);assert.equal(home.overflow,false);
   await page.evaluate(()=>document.querySelector('energiehuis-card')._ehNvGo('agent','insights'));
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-top'));
   const adv=await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag').textContent);
   assert.match(adv,/Betrouwbaarheid: matig/);assert.match(adv,/Gaskosten.*ontbreekt/);assert.doesNotMatch(adv,/Betrouwbaarheid: hoog/);assert.match(adv,/Ontbreekt: Gaskosten/);assert.match(adv,/MAANDBUDGET/);assert.match(adv,/Onvolledig · € 150,00 van € 200,00/);assert.match(adv,/Ondergrens prognose: € 180,00/);assert.match(adv,/Mogelijk \(simulatie\)/);assert.match(adv,/Alleen het beste laadplan/);assert.doesNotMatch(adv,/Prognose \(indicatief\)/);
   await page.evaluate(()=>document.querySelector('energiehuis-card')._ehNvGo('agent','history'));
   await page.waitForFunction(()=>/ADVIESHISTORIE/.test(document.querySelector('energiehuis-card').shadowRoot.textContent));
   let h=await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelectorAll('.ehag-activities > li').length);assert.equal(h,3);
   await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('[data-ehag-filter="expired"]').click());
   await page.waitForFunction(()=>document.querySelector('energiehuis-card').shadowRoot.querySelectorAll('.ehag-activities > li').length===1);
   const t=await page.evaluate(()=>document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag').textContent);assert.match(t,/Terugkerend zonneoverschot/);assert.match(t,/Verlopen \(1\)/);
   assert.deepEqual(direct,[],'geen rechtstreekse verbinding met een agentpoort');assert.deepEqual(errors,[]);
   console.log(`PASS AI Advies via HA-route ${width}px: Home, Advies (matig bij ontbrekende gaskosten), Historie met filter, geen directe agentverbinding`);
   await page.close();
  }
  const page=await browser.newPage({viewport:{width:390,height:900}});
  await page.goto(base);
  await page.evaluate(()=>{const c=document.querySelector('energiehuis-card');window.__n=0;c.setConfig({mobile_fixed_navigation:false});c._hass={states:{},connected:true,callWS:async()=>[],callApi:async()=>{window.__n++;throw new Error('404: Not Found');}};c._render();c._render();c._render();});
  await page.waitForTimeout(300);
  const r=await page.evaluate(()=>({n:window.__n,home:!!document.querySelector('energiehuis-card').shadowRoot.querySelector('.ehag-home')}));
  assert.equal(r.n,1,'na een fout geen aanvraag bij elke weergave');assert.equal(r.home,false);
  console.log('PASS AI Advies: route ontbreekt → één aanvraag, geen advies op Home');
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
