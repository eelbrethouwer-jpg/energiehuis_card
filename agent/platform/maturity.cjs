'use strict';
// Volwassenheid uit bewijs: een criterium telt alleen als de test met exact die naam in de testuitvoer is geslaagd.
// Criteria zonder test (praktijk, review) blijven open tot iemand bewijs toevoegt.
function passedTests(tap){
  const passed=new Set(),failed=new Set();
  for(const line of String(tap).split(/\r?\n/)){
    // Alleen tests op het hoogste niveau; een mislukte subtest laat de bovenliggende test falen.
    const m=/^(not ok|ok) \d+ - (.*?)(\s+# (SKIP|TODO).*)?$/.exec(line);
    if(!m||m[3])continue;
    (m[1]==='ok'?passed:failed).add(m[2].replace(/\\#/g,'#'));
  }
  for(const name of failed)passed.delete(name);
  return passed;
}
function measure(acceptance,tap){
  const passed=passedTests(tap);
  return acceptance.agents.map(a=>{
    const criteria=a.criteria.map(c=>({id:c.id,text:c.text,kind:c.kind,met:Boolean(c.test)&&passed.has(c.test)}));
    const met=criteria.filter(c=>c.met).length,local=criteria.filter(c=>c.kind==='lokaal'),localMet=local.filter(c=>c.met).length;
    return {agent:a.id,targetLevel:a.targetLevel,
      // Zonder geaccepteerde draaiende installatie is het behaalde autonomieniveau in bedrijf 0.
      achievedLevelInOperation:criteria.every(c=>c.met)?a.targetLevel:0,
      percent:Math.round(100*met/criteria.length),localPercent:local.length?Math.round(100*localMet/local.length):0,
      met,total:criteria.length,open:criteria.filter(c=>!c.met).map(c=>c.text),proven:criteria.filter(c=>c.met).map(c=>c.text)};
  });
}
module.exports={measure,passedTests};
