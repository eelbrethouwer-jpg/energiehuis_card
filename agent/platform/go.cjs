'use strict';
// Een GO is door de eigenaar ondertekend, geldt voor precies de getoonde inhoud en vervalt.
const {fingerprint}=require('./contract.cjs');
const {sign,verifyStatement}=require('./trust.cjs');
const MAX_HOURS=168;
const scope=item=>({id:item.id,project:item.project,title:item.title,acceptance:item.acceptance,kind:item.kind,why:item.why,sources:item.sources});
// Voor de kant die de privésleutel van de eigenaar beheert (de cockpit), niet voor een agent.
const signGo=(item,{privateKey,now,ttlHours=72})=>sign({type:'go',by:'eigenaar',itemId:item.id,fingerprint:fingerprint(scope(item)),at:new Date(now).toISOString(),expiresAt:new Date(now+ttlHours*3600000).toISOString()},privateKey);
// Alleen echtheid en inhoud; voor het achteraf controleren van een keten.
function checkGoContent(go,item,trust){
  if(!go)return {ok:false,reason:'ontbreekt'};
  const signed=verifyStatement(go,{type:'go',role:'eigenaar'},trust);
  if(!signed.ok)return signed;
  if(go.itemId!==item?.id||go.fingerprint!==fingerprint(scope(item)))return {ok:false,reason:'inhoud is gewijzigd na het GO'};
  return {ok:true};
}
function checkGo(go,item,now,trust){
  const content=checkGoContent(go,item,trust);
  if(!content.ok)return content;
  const from=Date.parse(go.at),until=Date.parse(go.expiresAt);
  if(!(until>now))return {ok:false,reason:'verlopen'};
  if(!(from<=now+60000&&until-from<=MAX_HOURS*3600000))return {ok:false,reason:'ongeldige geldigheidsduur'};
  return {ok:true};
}
module.exports={signGo,checkGo,checkGoContent,scope};
