'use strict';
// Browsertest van het Control Center (Chromium, lokale demo met FICTIEVE agents). Geen echte productiestatus.
//   EH_BROWSER_CHANNEL=chromium EH_SCREENSHOT_DIR=<map> node platform/tests/control-center.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const {startDemo}=require('../demo.cjs');
(async()=>{
  const dir=process.env.EH_SCREENSHOT_DIR;if(dir)fs.mkdirSync(dir,{recursive:true});
  const demo=await startDemo();
  const browser=await chromium.launch({headless:true,channel:process.env.EH_BROWSER_CHANNEL||undefined});
  const base=`http://127.0.0.1:${demo.port}/`;let checks=0;const ok=(m)=>{checks++;console.log('PASS '+m);};
  try{
    for(const width of [390,768,1280]){
      const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL'});const errors=[];
      page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/401|favicon/.test(m.text()))errors.push(m.text());});
      await page.goto(base);await page.waitForSelector('[data-agent]');
      await page.waitForFunction(()=>document.querySelector('[data-state=online]'));
      // Zeven toestanden worden onderscheiden: in de demo komen er vijf voor (online, geblokkeerd, review, toestemming, praktijkvalidatie).
      await page.waitForFunction(()=>document.querySelector('[data-agent=demo-crash] [data-state=blocked]'),{timeout:15000});
      const states=await page.$$eval('[data-agent]',els=>Object.fromEntries(els.map(e=>[e.dataset.agent,e.querySelector('.chip').textContent])));
      assert.equal(states['demo-review'],'Wacht op review');assert.equal(states['demo-consent'],'Wacht op toestemming');assert.equal(states['demo-praktijk'],'Wacht op praktijkvalidatie');assert.equal(states['demo-crash'],'Geblokkeerd');assert.equal(states['demo-online'],'Online');
      const banner=await page.textContent('#banner');assert.match(banner,/voorbeeldgegevens/i);assert.equal(await page.textContent('#bron'),'TESTDATA');
      assert.match(await page.textContent('body'),/Voorbeeldgegevens \(testdata\)/,'elke agent is gelabeld');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'geen horizontaal scrollen op '+width);
      if(dir&&width===390)await page.screenshot({path:path.join(dir,'control-center-overzicht-390.png'),fullPage:true});
      // Alle schermen laden zonder fout en zonder overflow.
      for(const hash of ['#/goedkeuring','#/activiteit','#/fouten','#/meer','#/planning','#/versies','#/backups','#/ai','#/systeem']){
        await page.evaluate(h=>{location.hash=h;},hash);await page.waitForFunction(h=>location.hash===h&&document.querySelector('#app h2'),hash);await page.waitForTimeout(150);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,hash+' overflow op '+width);
        assert.doesNotMatch(await page.textContent('#app'),/Kan gegevens niet laden/,hash);
      }
      await page.evaluate(()=>{location.hash='#/versies';});await page.waitForFunction(()=>/kern 1\.0\.0 · commit 0123456/.test(document.querySelector('#app').textContent),{timeout:8000});
      await page.evaluate(()=>{location.hash='#/planning';});await page.waitForFunction(()=>/elke 15 min/.test(document.querySelector('#app').textContent),{timeout:8000});
      // Detail + pauzeren.
      await page.goto(base+'#/agent/demo-online');await page.waitForSelector('button');
      page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Pauzeren'}).click();
      await page.waitForFunction(()=>document.querySelector('#app .chip')?.dataset.state==='paused',{timeout:8000});
      if(dir&&width===390)await page.screenshot({path:path.join(dir,'control-center-detail-390.png'),fullPage:true});
      page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Hervatten'}).click();
      await page.waitForFunction(()=>document.querySelector('#app .chip')?.dataset.state!=='paused',{timeout:8000});
      assert.deepEqual(errors,[],'geen console- of paginafouten');ok(`Control Center ${width}px: statussen, labels, schermen, pauzeren, geen overflow`);
      await page.close();
    }
    // Quarantaine wordt als zodanig getoond.
    const q=await startDemo({quarantine:true});const page=await browser.newPage({viewport:{width:390,height:800}});
    await page.goto(`http://127.0.0.1:${q.port}/`);await page.waitForFunction(()=>!document.querySelector('#banner').hidden&&/quarantaine/i.test(document.querySelector('#banner').textContent),{timeout:8000});
    assert.equal(await page.$$eval('[data-state=online]',e=>e.length),0,'in quarantaine is niets online');ok('quarantaine: duidelijke melding en geen enkele agent online');
    await page.close();await q.close();
  }finally{await browser.close();await demo.close();}
  console.log(`\n${checks} browsercontroles geslaagd (FICTIEVE agents en voorbeeldgegevens; geen echte productiestatus)`);
})().catch(e=>{console.error(e);process.exit(1);});
