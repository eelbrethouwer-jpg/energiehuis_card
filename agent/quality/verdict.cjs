'use strict';
// Oordelen zijn deterministisch. Niet uitgevoerd of onduidelijk is nooit geslaagd.
// Samenvatting van node --test (spec: "ℹ pass 3", tap: "# pass 3").
function testCounts(output){
  const out={};
  for(const key of ['tests','pass','fail','skipped','cancelled']){
    const found=[...String(output).matchAll(new RegExp(`^(?:ℹ|#) ${key} (\\d+)\\s*$`,'gm'))].at(-1);
    out[key]=found?Number(found[1]):null;
  }
  return out.tests===null?null:out;
}
function commandVerdict(command,result){
  if(result.error)return {verdict:'error',reason:'Niet te starten: '+result.error};
  if(result.timedOut)return {verdict:'timeout',reason:'Tijdslimiet overschreden'};
  const counts=command.kind==='node-test'?testCounts(result.output):null;
  if(command.kind==='node-test'){
    if(result.code===0&&!counts)return {verdict:'error',reason:'Geen testsamenvatting gevonden'};
    if(result.code===0&&counts.pass===0)return {verdict:'error',reason:'Geen enkele test geslaagd of uitgevoerd',counts};
    if(counts&&(counts.fail>0||counts.cancelled>0))return {verdict:'failed',reason:`${counts.fail} mislukt, ${counts.cancelled||0} afgebroken`,counts};
  }
  return result.code===0?{verdict:'passed',counts}:{verdict:'failed',reason:'Exitcode '+result.code,counts};
}
function overall(results){
  if(!results.length)return 'INCOMPLETE';
  if(results.some(r=>r.verdict==='failed'||r.verdict==='timeout'))return 'NO_GO';
  return results.every(r=>r.verdict==='passed')?'GO':'INCOMPLETE';
}
module.exports={testCounts,commandVerdict,overall};
