'use strict';
// Een GO geldt voor precies de getoonde inhoud en vervalt. Wie 'eigenaar' is, moet de cockpit
// aantonen (inloggen); deze module kan dat niet controleren en doet niet alsof.
const {fingerprint}=require('./contract.cjs');
const scope=item=>({id:item.id,project:item.project,title:item.title,acceptance:item.acceptance,kind:item.kind,why:item.why,sources:item.sources});
const goFor=(item,{by,now,ttlHours=72})=>({by,itemId:item.id,fingerprint:fingerprint(scope(item)),at:new Date(now).toISOString(),expiresAt:new Date(now+ttlHours*3600000).toISOString()});
function checkGo(go,item,now){
  if(!go)return {ok:false,reason:'ontbreekt'};
  if(go.by!=='eigenaar')return {ok:false,reason:'niet van de eigenaar'};
  if(go.revoked)return {ok:false,reason:'ingetrokken'};
  if(go.itemId!==item.id||go.fingerprint!==fingerprint(scope(item)))return {ok:false,reason:'inhoud is gewijzigd na het GO'};
  if(!(Date.parse(go.expiresAt)>now))return {ok:false,reason:'verlopen'};
  return {ok:true};
}
module.exports={goFor,checkGo,scope};
