'use strict';
// Besparingsweergave op beide Agent-pagina's (gewone app en Beta), met verzonnen meetgegevens en de echte servers.
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {createStatusServer}=require('../../agent/status-server.cjs');
const {createBetaServer}=require('../../agent/beta/beta-server.cjs');
const {BetaPredictive}=require('../../agent/beta/beta-predictive.cjs');
const {History,HOUR,QUARTER}=require('../../agent/energy/history.cjs');
const {evaluateDue}=require('../../agent/energy/evaluation.cjs');
const {validateConfig}=require('../../agent/lib.cjs');

// Sessies via de echte beoordeling: 7 kWh, direct € 2,80, werkelijk € 0,70, voorspeld € 2,00.
function outcomes(count,followed=true){
  return Array.from({length:count},(_,i)=>{
    const from=Date.parse('2026-12-10T00:00:00Z')+i*24*HOUR,to=from+4*HOUR,start=from+2*HOUR,h=new History(null);
    for(let t=from;t<to;t+=QUARTER){h.setQuarter('charger',t,t>=start&&t<start+HOUR?7000:0);h.setQuarter('price',t,t>=start?0.10:0.40);}
    const at=followed?start:from,iso=x=>new Date(x).toISOString();
    return evaluateDue([{id:`${followed}-${i}`,kind:'charge_plan',createdAt:iso(from),departAt:iso(to),kwh:7,inputKwh:7,solarKwh:0,estimatedSavingEur:2,blocks:[{start:iso(at),end:iso(at+HOUR)}]}],[],h,to)[0];
  });
}
const CASES=[
  {name:'leeg',list:[],has:[/Nog te weinig vergelijkbare sessies: 0 van minimaal 5/],not:[/€\s0,00/]},
  {name:'weinig',list:[...outcomes(2),...outcomes(1,false)],has:[/2 van minimaal 5/,/4,00/,/4,20/,/1,40/,/5,60/,/1× plan niet of deels gevolgd/,/Minder dan 80% van de geladen energie/],not:[/wijzen op een besparing/]},
  {name:'genoeg',list:outcomes(5),has:[/De metingen wijzen op een besparing/,/10,00/,/10,50/,/3,50/,/14,00/,/berekend, niet gemeten/],not:[/Nog te weinig/]}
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
      store.data={agent:{status:'active',heartbeat:now,lastAnalysis:now},latest:{costs:{}},decisions:[],observations:[],approvals:[],outcomes:c.list};
      for(const [name,server] of servers)for(const width of [320,390,768,1280]){
        const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL',timezoneId:'Europe/Amsterdam'}),errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        // Beta: via de echte navigatie naar Leren, zoals een gebruiker.
        if(name==='beta')await page.locator('nav').getByText('Leren').click();
        const box=page.locator('section').filter({has:page.getByRole('heading',{name:name==='beta'?'Besparingen':'Besparing',exact:true})});
        await box.getByText(/vergelijkbare sessies|metingen wijzen/).first().waitFor();
        const text=(await box.innerText()).replace(/\u00a0/g,' ');
        for(const re of c.has)assert.match(text,re,`${name} ${c.name} ${width}`);
        for(const re of c.not)assert.doesNotMatch(text,re,`${name} ${c.name} ${width}`);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,`overloop ${name} ${width}`);
        assert.deepEqual(errors,[]);
        if(width===390)await box.screenshot({path:path.join(dir,`savings-${name}-${c.name}.png`)});
        await page.close();
      }
      console.log(`PASS besparing ${c.name}: gewone app en Beta, 320/390/768/1280 px`);
    }
  }finally{await browser?.close();for(const [,s] of servers)s.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
