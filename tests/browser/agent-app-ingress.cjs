'use strict';
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createStatusServer}=require('../../agent/status-server.cjs');
(async()=>{
 const now=new Date().toISOString();
 const server=createStatusServer({data:{agent:{status:'active',heartbeat:now,lastAnalysis:now},latest:{costs:{electricityMonth:42.5}},decisions:[{title:'Laadadvies',reason:'Prijscheck',action:'Alleen advies'}],observations:[]}},'http://homeassistant:8123',0,{ingressPage:true});
 await new Promise(resolve=>server.once('listening',resolve));
 const browser=await chromium.launch({headless:true,channel:process.env.EH_BROWSER_CHANNEL||'msedge'});
 const dir=process.env.EH_SCREENSHOT_DIR||path.join(__dirname,'../../artifacts');fs.mkdirSync(dir,{recursive:true});
 try{
  for(const width of [390,768,1280]){
   const page=await browser.newPage({viewport:{width,height:900},locale:'nl-NL'});
   await page.goto(`http://127.0.0.1:${server.address().port}/`);
   await page.getByText('Actief',{exact:true}).waitFor();
   const values=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,text:document.body.textContent}));
   assert.equal(values.overflow,false);
   assert.match(values.text,/Laadadvies/);
   assert.match(values.text,/simulatie/i);
   await page.screenshot({path:path.join(dir,`agent-app-${width}.png`),fullPage:true});
   await page.close();
   console.log(`PASS Agent app ${width}px`);
  }
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
