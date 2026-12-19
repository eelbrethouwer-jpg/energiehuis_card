'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {promisify}=require('node:util');
const execFile=promisify(require('node:child_process').execFile);
test('existing agent runs once after a successful read-only preflight',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'energy-agent-e2e-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const calls=[];
  const stamp=new Date().toISOString();
  const values=[['sensor.net','W','2400'],['sensor.solar','W','500'],
    ['sensor.charger','W','0'],['sensor.price','€/kWh','0.40']];
  const server=http.createServer((req,res)=>{
    calls.push(req.method+' '+req.url);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify(values.map(([entity_id,unit_of_measurement,state])=>
      ({entity_id,state,attributes:{unit_of_measurement},last_updated:stamp}))));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const config={homeAssistantUrl:'http://127.0.0.1:'+server.address().port,
    stateFile:path.join(dir,'state.json'),entities:{net:'sensor.net',solar:'sensor.solar',
      charger:'sensor.charger',price:'sensor.price'}};
  const file=path.join(dir,'config.json');
  await fs.writeFile(file,JSON.stringify(config));
  const options={env:{...process.env,HA_TOKEN:'fixture-token'}};
  const doctor=await execFile(process.execPath,['agent/doctor.cjs',file],options);
  assert.equal(JSON.parse(doctor.stdout).coreReady,true);
  await assert.rejects(fs.access(config.stateFile));
  const run=await execFile(process.execPath,['agent/run.cjs','once',file],options);
  const result=JSON.parse(run.stdout);
  assert.equal(result.powerW.net,2400);
  assert.ok(result.observations.some(x=>x.kind==='expensive_import'));
  assert.ok((await fs.stat(config.stateFile)).isFile());
  assert.deepEqual(calls,['GET /api/states','GET /api/states']);
});
