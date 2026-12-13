'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {createStatusServer}=require('../agent/status-server.cjs');
const {validateConfig}=require('../agent/lib.cjs');
const root=path.resolve(__dirname,'..');
const config={homeAssistantUrl:'http://homeassistant:8123',entities:{},statusPort:8099};
test('non-loopback status only permits the declared ingress gateway',()=>{
 assert.throws(()=>validateConfig({...config,statusHost:'0.0.0.0'}),/ingress peer restriction/);
 assert.throws(()=>createStatusServer({data:{}},config.homeAssistantUrl,0,{host:'0.0.0.0',ingressPage:true}),/ingress peer restriction/);
 assert.doesNotThrow(()=>validateConfig({...config,statusHost:'0.0.0.0',statusAllowedPeer:'172.30.32.2',ingressPage:true}));
});
test('ingress page serves live status and denies other peers',async()=>{
 const store={data:{agent:{status:'active',heartbeat:new Date().toISOString()},decisions:[],observations:[]}};
 const server=createStatusServer(store,config.homeAssistantUrl,0,{host:'127.0.0.1',ingressPage:true});
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const base=`http://127.0.0.1:${server.address().port}`;
  const page=await fetch(base+'/');
  assert.equal(page.status,200);
  assert.match(await page.text(),/Energy Agent/);
  const status=await fetch(base+'/status');
  assert.equal(status.status,200);
  assert.equal((await status.json()).agent.status,'active');
  const blocked=createStatusServer(store,config.homeAssistantUrl,0,{host:'127.0.0.1',ingressPage:true,allowedPeer:'172.30.32.2'});
  await new Promise(resolve=>blocked.once('listening',resolve));
  try{const response=await fetch(`http://127.0.0.1:${blocked.address().port}/status`);assert.equal(response.status,403);}finally{blocked.close();}
 }finally{server.close();}
});
test('app packaging uses the read-only runtime and no host port',()=>{
 for(const name of ['run.cjs','lib.cjs','planning.cjs','intelligence.cjs','status-server.cjs'])assert.deepEqual(fs.readFileSync(path.join(root,'energy_agent_app/runtime',name)),fs.readFileSync(path.join(root,'agent',name)));
 const yaml=fs.readFileSync(path.join(root,'energy_agent_app/config.yaml'),'utf8');
 assert.match(yaml,/ingress: true/);
 assert.doesNotMatch(yaml,/^ports:/m);
 assert.doesNotMatch(yaml,/homeassistant_api: true/);
 assert.doesNotMatch(yaml,/host_network: true/);
});
test('packaged app analyzes while no dashboard is open and makes only GET requests',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-app-'));
 const requests=[];
 const mock=http.createServer((req,res)=>{requests.push(req.method+' '+req.url);res.setHeader('content-type','application/json');res.end(JSON.stringify([]));});
 await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
 fs.writeFileSync(path.join(dir,'options.json'),JSON.stringify({ha_token:'test-token',home_assistant_url:`http://127.0.0.1:${mock.address().port}`,entities_json:'{}',monthly_target_eur:250}));
 const child=spawn(process.execPath,[path.join(root,'energy_agent_app/start.cjs')],{cwd:root,env:{...process.env,EH_APP_DATA_DIR:dir},stdio:'ignore'});
 try{
  let state;
  for(let i=0;i<80;i++){
   await new Promise(resolve=>setTimeout(resolve,100));
   try{state=JSON.parse(fs.readFileSync(path.join(dir,'agent-state.json'),'utf8'));}catch{}
   if(state?.agent?.status==='active')break;
   if(child.exitCode!==null)break;
  }
  assert.equal(state?.agent?.status,'active',JSON.stringify({error:state?.agent?.error,requests}));
  assert.deepEqual(requests,['GET /api/states']);
  assert.equal(fs.existsSync(path.join(dir,'runtime-config.json')),true);
 }finally{child.kill();await new Promise(resolve=>child.once('exit',resolve));mock.close();fs.rmSync(dir,{recursive:true,force:true});}
});
