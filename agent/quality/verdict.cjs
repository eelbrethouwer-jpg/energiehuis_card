'use strict';
// Oordelen zijn deterministisch. Niet uitgevoerd of onduidelijk is nooit geslaagd.
// Samenvatting van node --test (spec: "ℹ pass 3", tap: "# pass 3").
// Alleen de laatste aaneengesloten samenvatting telt; losse regels elders in de uitvoer niet.
const SUMMARY=/^(?:ℹ|#) (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) ([\d.]+)\s*$/;
function testCounts(output){
  const lines=String(output).split(/\r?\n/);
  let start=-1;
  lines.forEach((line,i)=>{if(/^(?:ℹ|#) tests \d+\s*$/.test(line))start=i;});
  if(start<0)return null;
  const out={tests:null,pass:null,fail:null,skipped:null,cancelled:null,todo:null};
  for(let i=start;i<lines.length;i++){
    const match=SUMMARY.exec(lines[i]);
    if(!match)break;
    if(match[1] in out)out[match[1]]=Number(match[2]);
  }
  return out;
}
// Ontbrekende of niet kloppende totalen wijzen op afgebroken of vervuilde uitvoer.
function inconsistent(c){
  if(['tests','pass','fail','skipped','cancelled'].some(key=>c[key]===null))return 'Testsamenvatting onvolledig';
  if(c.pass+c.fail+c.skipped+c.cancelled+(c.todo||0)!==c.tests)return 'Testtotalen kloppen niet';
  return null;
}
function commandVerdict(command,result){
  if(result.error)return {verdict:'error',reason:'Niet te starten: '+result.error};
  if(result.timedOut)return {verdict:'timeout',reason:'Tijdslimiet overschreden'};
  if(result.code===null)return {verdict:'error',reason:'Proces afgebroken zonder exitcode'};
  const counts=command.kind==='node-test'?testCounts(result.output):null;
  if(command.kind==='node-test'){
    if(counts&&(counts.fail>0||counts.cancelled>0))return {verdict:'failed',reason:`${counts.fail||0} mislukt, ${counts.cancelled||0} afgebroken`,counts};
    if(result.code===0){
      if(!counts)return {verdict:'error',reason:'Geen testsamenvatting gevonden'};
      const problem=inconsistent(counts);
      if(problem)return {verdict:'error',reason:problem,counts};
      if(counts.pass===0)return {verdict:'error',reason:'Geen enkele test geslaagd of uitgevoerd',counts};
      if(counts.tests<(command.minTests||0))return {verdict:'error',reason:`Minder tests dan verwacht (${counts.tests} < ${command.minTests})`,counts};
      const skipped=counts.skipped+(counts.todo||0);
      if(skipped>(command.allowedSkips||0))return {verdict:'not_run',reason:`${skipped} overgeslagen, ${command.allowedSkips||0} toegestaan`,counts};
    }
  }
  return result.code===0?{verdict:'passed',counts}:{verdict:'failed',reason:'Exitcode '+result.code,counts};
}
function overall(results){
  if(!results.length)return 'INCOMPLETE';
  if(results.some(r=>r.verdict==='failed'||r.verdict==='timeout'))return 'NO_GO';
  return results.every(r=>r.verdict==='passed')?'GO':'INCOMPLETE';
}
// Verhoog bij iedere wijziging van de regels; oude oordelen worden dan niet hergebruikt.
const RULES_VERSION=2;
module.exports={testCounts,commandVerdict,overall,RULES_VERSION};
