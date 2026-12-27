'use strict';
// Shared Agent Core: uitwisselbare providerinterface met kostenbewaking.
// Alleen 'none' en 'mock' bestaan. Er is geen netwerkcode; een betaalde provider vraagt een aparte, goedgekeurde wijziging.
// Rekenwerk, laadoptimalisatie en veiligheidscontroles lopen nooit via een provider.
const PROVIDERS=Object.freeze({
  none:Object.freeze({costPerCallEur:0,async summarize(){return null;}}),
  mock:Object.freeze({costPerCallEur:0,async summarize(facts){return 'Lokale samenvatting (mock): '+facts.filter(Boolean).join(' ');}})
});
class CostGuard{
  constructor({monthlyBudgetEur=0}={}){this.budget=monthlyBudgetEur;this.spent=new Map();}
  spend(amount,month){
    const used=this.spent.get(month)||0;
    if(!Number.isFinite(amount)||amount<0||used+amount>this.budget)throw Error('AI budget exceeded');
    this.spent.set(month,used+amount);
  }
}
// Een uitval of trage provider levert null op; de analyse gaat altijd door.
async function summarize(name,facts,{guard=new CostGuard(),timeoutMs=5000,providers=PROVIDERS,month=new Date().toISOString().slice(0,7)}={}){
  const provider=providers[name];
  if(!provider)return {provider:name,status:'unknown_provider',text:null};
  let timer;
  try{
    guard.spend(provider.costPerCallEur,month);
    const text=await Promise.race([provider.summarize(facts),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('AI provider timeout')),timeoutMs);})]);
    return {provider:name,status:text===null?'disabled':'ok',text};
  }catch(error){return {provider:name,status:'failed',text:null,reason:error.message};}
  finally{clearTimeout(timer);}
}
module.exports={PROVIDERS,CostGuard,summarize};
