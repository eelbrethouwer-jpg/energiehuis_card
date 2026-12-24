'use strict';
// Controles op een kandidaatbranch die een gewone testronde niet ziet: zijn tests verzwakt?
// Een geslaagde suite zegt weinig als de kandidaat zelf tests heeft weggehaald of uitgezet.
const TEST_FILE=/(^|\/)(tests?|__tests__)\/.*\.[cm]?[jt]sx?$|\.(test|spec)\.[cm]?[jt]sx?$/;
const RUN_CONFIG=/^(package\.json|\.github\/workflows\/|scripts\/test)/;
const DECLARED=/^[ \t]*(?:test|it)[ \t]*\(/gm;
// .skip( / .only( / .todo( en de optievorm {skip: …}.
const DISABLED=/\b(?:test|it|describe)\.(?:skip|only|todo)\b|[{,][ \t]*(?:skip|only|todo)[ \t]*:(?![ \t]*false\b)/g;
const count=(text,re)=>(String(text).match(re)||[]).length;
// files: [{status,path,before,after}] uit git; before/after is de inhoud van testbestanden.
function weakening(files,argv=[]){
  const warnings=[],notes=[];
  let declaredBefore=0,declaredAfter=0;
  for(const f of files){
    if(RUN_CONFIG.test(f.path))notes.push('Testconfiguratie gewijzigd: '+f.path);
    // Past de kandidaat het programma aan dat hem controleert, dan zegt die controle minder.
    if(argv.includes(f.path)||argv.includes(f.from))notes.push('Controleprogramma gewijzigd door de kandidaat: '+f.path);
    if(!TEST_FILE.test(f.path)&&!TEST_FILE.test(f.from||''))continue;
    if(f.status==='D')warnings.push('Testbestand verwijderd: '+f.path);
    declaredBefore+=count(f.before,DECLARED);declaredAfter+=count(f.after,DECLARED);
    if(count(f.after,DISABLED)>count(f.before,DISABLED))warnings.push('Test uitgezet of beperkt (skip, only of todo): '+f.path);
  }
  if(declaredAfter<declaredBefore)warnings.push(`Minder testdeclaraties in de gewijzigde testbestanden (${declaredBefore} → ${declaredAfter})`);
  return {warnings,notes};
}
module.exports={weakening,TEST_FILE};
