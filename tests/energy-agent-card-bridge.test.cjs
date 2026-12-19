'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {snapshot,writeSnapshot}=require('../energy_agent_app/export.cjs');
test('export contains only selected data and never raw credentials or approvals',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-bridge-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const data={token:'secret',agent:{status:'active',heartbeat:new Date().toISOString(),error:'secret'},
 latest:{costs:{electricityMonth:42,targetEur:200},powerW:{net:20},raw:'secret'},
 approvals:[{token:'secret'}],decisions:[{kind:'budget',title:'Budget',reason:'Kosten',action:'Bekijk',token:'secret'}]};
 const result=snapshot(data);
 assert.equal(JSON.stringify(result).includes('secret'),false);
 assert.equal(result.latest.powerW.net,20);
 const src=path.join(dir,'source.json'),dst=path.join(dir,'share','status.json');
 fs.writeFileSync(src,JSON.stringify(data));writeSnapshot(src,dst);
 assert.deepEqual(JSON.parse(fs.readFileSync(dst)),result);
});
test('card reads authenticated HA state and does not fetch a network URL',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/legacy/23-energy-agent.js'),'utf8');
 function EnergiehuisCard(){}
 EnergiehuisCard.prototype._render=function(){};
 vm.runInNewContext(source,{EnergiehuisCard,Date,Number});
 const card=new EnergiehuisCard();
 const data={schema:1,agent:{status:'active'}};
 card.config={};card._hass={states:{'sensor.energiehuis_energy_agent':{state:'active',attributes:{snapshot:data}}}};
 card._ehAgLoad();assert.equal(card._ehAgData,data);
 card._hass.states['sensor.energiehuis_energy_agent'].state='unavailable';
 card._ehAgLoad();assert.equal(card._ehAgData,null);
});
