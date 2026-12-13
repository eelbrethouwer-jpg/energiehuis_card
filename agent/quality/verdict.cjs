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
  const out={tests:null,pass:null,fail:null,skipped:null,cancelled:null,todo:null},seen=new Set();
  for(let i=start;i<lines.length;i++){
    const match=SUMMARY.exec(lines[i]);
    if(!match)break;
    if(!(match[1] in out))continue;
    // Alleen gehele aantallen, en elk veld precies een keer; anders is het veld onbekend.
    out[match[1]]=/^\d+$/.test(match[2])&&!seen.has(match[1])?Number(match[2]):null;
    seen.add(match[1]);
  }
  return out;
}
// Ontbrekende of niet kloppende totalen wijzen op afgebroken of vervuilde uitvoer.
function inconsistent(c){
  if(['tests','pass','fail','skipped','cancelled','todo'].some(key=>!Number.isInteger(c[key])||c[key]<0))return 'Testsamenvatting onvolledig';
  if(c.pass+c.fail+c.skipped+c.cancelled+c.todo!==c.tests)return 'Testtotalen kloppen niet';
  return null;
}
// Gestuurde reporter voor `node --test`: telt de gebeurtenissen van de testrunner zelf en schrijft een regel met een
// eenmalig kenmerk. Tekst die een test afdrukt komt daar niet in. Dit is geen beveiligingsbewijs.
function reporterArgs(command,nonce){
  const [program,...args]=command.argv;
  if(command.kind!=='node-test'||program!=='node'||!args.includes('--test')||args.some(a=>a.startsWith('--test-reporter')))return null;
  const source=`const wanted=${JSON.stringify(command.requiredTests||[])},mark=${JSON.stringify('EHREPORT '+nonce+' ')};
export default async function*(events){const c={tests:0,pass:0,fail:0,skipped:0,cancelled:0,todo:0},passed=new Set();
for await(const {type,data:d} of events){if(type!=='test:pass'&&type!=='test:fail')continue;
if(type==='test:pass'&&d.skip===undefined&&d.todo===undefined)passed.add(d.name);if(d.details?.type==='suite')continue;c.tests++;
if(d.skip!==undefined)c.skipped++;else if(d.todo!==undefined)c.todo++;else if(type==='test:pass')c.pass++;
else if(['cancelledByParent','testAborted'].includes(d.details?.error?.failureType))c.cancelled++;else c.fail++;}
yield '\\n'+mark+JSON.stringify({counts:c,missing:wanted.filter(n=>!passed.has(n))})+'\\n';}`;
  const url='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  return [program,'--test-reporter=spec','--test-reporter-destination=stderr','--test-reporter='+url,'--test-reporter-destination=stdout',...args];
}
// Precies een rapport met het juiste kenmerk; anders is er geen rapport.
function report(output,nonce){
  const mark='EHREPORT '+nonce+' ';
  const lines=String(output).split(/\r?\n/).filter(l=>l.startsWith(mark));
  if(lines.length!==1)return null;
  try{const parsed=JSON.parse(lines[0].slice(mark.length));return parsed&&parsed.counts&&Array.isArray(parsed.missing)?parsed:null;}catch{return null;}
}
function commandVerdict(command,result,nonce=null){
  if(result.error)return {verdict:'error',reason:'Niet te starten: '+result.error};
  if(result.timedOut)return {verdict:'timeout',reason:'Tijdslimiet overschreden'};
  if(result.code===null)return {verdict:'error',reason:'Proces afgebroken zonder exitcode'};
  const structured=nonce?report(result.output,nonce):null;
  const counts=nonce?structured?.counts??null:command.kind==='node-test'?testCounts(result.output):null;
  if(command.kind==='node-test'){
    if(counts&&(counts.fail>0||counts.cancelled>0))return {verdict:'failed',reason:`${counts.fail||0} mislukt, ${counts.cancelled||0} afgebroken`,counts};
    if(result.code===0){
      if(!counts)return {verdict:'error',reason:'Geen testsamenvatting gevonden'};
      const problem=inconsistent(counts);
      if(problem)return {verdict:'error',reason:problem,counts};
      if(counts.pass===0)return {verdict:'error',reason:'Geen enkele test geslaagd of uitgevoerd',counts};
      if(structured?.missing.length)return {verdict:'error',reason:'Verplichte tests ontbreken of zijn niet geslaagd: '+structured.missing.join(', '),counts};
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
const RULES_VERSION=3;
module.exports={testCounts,commandVerdict,reporterArgs,overall,RULES_VERSION};
