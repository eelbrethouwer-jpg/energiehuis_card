'use strict';
// Vergelijking van laadplannen op beide Agent-pagina's (gewone app en Beta), met verzonnen prijzen en de echte servers.
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {createStatusServer}=require('../../agent/status-server.cjs');
const {createBetaServer}=require('../../agent/beta/beta-server.cjs');
const {BetaPredictive}=require('../../agent/beta/beta-predictive.cjs');
const {History,HOUR}=require('../../agent/energy/history.cjs');
const {planSessions}=require('../../agent/energy/charging.cjs');
const {validateConfig}=require('../../agent/lib.cjs');

// Vast startmoment (20.00 uur Nederlandse tijd), zodat er altijd genoeg laaduren zijn tot vertrek om 07.00 uur.
const start=Date.parse('2027-01-11T19:00:00Z'),iso=x=>new Date(x).toISOString();
const priceEntity={state:'0.35',last_updated:iso(start),attributes:{unit_of_measurement:'€/kWh',forecast:Array.from({length:40},(_,i)=>({start:iso(start+i*HOUR),price:i%24>=5&&i%24<12?0.10:0.35}))}};
const plan=(exportValueEurKwh,now=start)=>planSessions({priceEntity:{...priceEntity,last_updated:iso(now)},now,solar:{hours:Array.from({length:24},()=>({surplusW:2000}))},settings:{enabled:true,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:11,efficiency:0.9,exportValueEurKwh}});
const CASES=[
  {name:'met-zon',chargingPlan:plan(0.05),has:[/Direct laden/,/Goedkoopste uren/,/Zonneoverschot eerst/,/Prijs en zon samen/,/vóór vertrek/,/laagste kosten/],not:[/niet te vergelijken/i]},
  {name:'zonder-zon',chargingPlan:plan(null),has:[/Goedkoopste uren/,/Zonneoverschot eerst/,/geen terugleverwaarde ingesteld/],not:[/Prijs en zon samen/]},
  // Start om 05.00 uur Nederlandse tijd: twee uur laden is voor beide sessies te kort.
  {name:'onhaalbaar',chargingPlan:plan(0.05,start+9*HOUR),ready:/Niet haalbaar/,has:[/Niet haalbaar/,/kWh tekort/],not:[/Direct laden/]}
];
(async()=>{
  const dir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../artifacts');fs.mkdirSync(dir,{recursive:true});
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'eh-beta-'));
  const store={data:null},now=new Date().toISOString();
  const beta=new BetaPredictive({dir:tmp,config:validateConfig({homeAssistantUrl:'http://homeassistant:8123',entities:{}}),history:new History(null)});
  const payload=beta.tick({},null);
  const servers=[['agent',createStatusServer(store,'http://homeassistant:8123',0,{ingressPage:true})],['beta',createBetaServer({store,getBeta:()=>payload,port:0,host:'127.0.0.1'})]];
  let browser;
  try{
    await Promise.all(servers.map(([,s])=>s.listening||new Promise(ok=>s.once('listening',ok))));
    browser=await chromium.launch({headless:true,...(process.env.EH_BROWSER_CHANNEL?{channel:process.env.EH_BROWSER_CHANNEL}:{})});
    for(const c of CASES){
      store.data={agent:{status:'active',heartbeat:now,lastAnalysis:now},latest:{costs:{},chargingPlan:c.chargingPlan},decisions:[],observations:[],approvals:[],outcomes:[]};
      for(const [name,server] of servers)for(const width of [320,390,768,1280]){
        const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'}),errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        if(name==='beta')await page.locator('nav').getByText('Slim laden').click();
        const box=page.locator('section').filter({has:page.getByRole('heading',{name:name==='beta'?'Laadplannen vergelijken':'Cupra laadplanning',exact:true})});
        await box.getByText(c.ready||/Direct laden/).first().waitFor();
        const text=(await box.innerText()).replace(/\u00a0/g,' ');
        for(const re of c.has)assert.match(text,re,`${name} ${c.name} ${width}`);
        for(const re of c.not)assert.doesNotMatch(text,re,`${name} ${c.name} ${width}`);
        // Alleen dit blok: de Beta-pagina als geheel loopt op 320 px ook zonder deze vergelijking over.
        assert.equal(await box.evaluate(n=>n.scrollWidth>n.clientWidth+1),false,`overloop blok ${name} ${width}`);
        if(!(name==='beta'&&width===320))assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`overloop ${name} ${width}`);
        assert.deepEqual(errors,[]);
        if(width===390)await box.screenshot({path:path.join(dir,`plans-${name}-${c.name}.png`)});
        await page.close();
      }
      console.log(`PASS laadplannen ${c.name}: gewone app en Beta, 320/390/768/1280 px`);
    }
  }finally{await browser?.close();for(const [,s] of servers)s.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
