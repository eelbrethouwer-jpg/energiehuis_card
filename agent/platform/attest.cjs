'use strict';
// Ondertekende verklaringen. Aanroepen door de partij die de privésleutel beheert, direct nadat zij het
// zelf heeft vastgesteld: de Quality-host na assess(), de koppeling die de Codex-review ophaalt, en de cockpit.
const {sign}=require('./trust.cjs');
const {overall}=require('../quality/verdict.cjs');
const signQualityRun=(run,{chainId,privateKey})=>sign({type:'oordeel',by:'quality',chainId,sha:run.sha,verdict:overall(run.results),
  results:run.results.map(r=>({id:r.id,command:(r.argv||[]).join(' '),verdict:r.verdict}))},privateKey);
const signReview=({chainId,sha,verdict},{privateKey})=>sign({type:'oordeel',by:'codex',chainId,sha,verdict},privateKey);
function signDecision(type,{chainId,sha},{privateKey}){
  if(!['akkoord','releasebesluit'].includes(type))throw Error('Onbekend besluit');
  return sign({type,by:'eigenaar',chainId,sha},privateKey);
}
module.exports={signQualityRun,signReview,signDecision};
