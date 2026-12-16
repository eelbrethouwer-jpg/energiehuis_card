#!/usr/bin/env node
'use strict';
// Gestandaardiseerd testrapport (JSON + Markdown) rond een bestaand testcommando. Geen extra testframework: draait wat de repository al heeft (node --test, Playwright-scripts, ...).
//   node make-testreport.cjs --repo <map> --id <TEST-ID> --env <cloud|vm101|home> --cmd "<commando>" [--screens <map>] [--out <map>] [--expect "tekst"] [--severity-on-fail hoog|midden|laag]
// Telt resultaten uit TAP-achtige uitvoer van `node --test` (# tests/pass/fail/skipped) of uit regels "PASS ..."/"FAIL ...". Schrijft ook de volledige log mee.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),os=require('node:os');
const a=process.argv.slice(2),arg=n=>{const i=a.indexOf('--'+n);return i<0?null:a[i+1];};
const repo=path.resolve(arg('repo')||'.'),id=arg('id'),envName=arg('env'),cmd=arg('cmd'),out=path.resolve(arg('out')||'testrapporten');
if(!id||!envName||!cmd||!/^[A-Za-z0-9._-]{2,60}$/.test(id)||!['cloud','vm101','home'].includes(envName)){console.error('Gebruik: --repo <map> --id <ID> --env cloud|vm101|home --cmd "<commando>" [--screens <map>] [--out <map>] [--expect <tekst>] [--severity-on-fail hoog|midden|laag]');process.exit(2);}
const git=(...x)=>{try{return cp.execFileSync('git',['-C',repo,...x],{encoding:'utf8'}).trim();}catch{return null;}};
const commit=git('rev-parse','HEAD'),dirty=git('status','--porcelain','--untracked-files=no');
const t0=Date.now();
const r=cp.spawnSync('bash',['-c',cmd],{cwd:repo,encoding:'utf8',maxBuffer:64*1024*1024,timeout:30*60*1000});
const log=(r.stdout||'')+(r.stderr||''),sec=Math.round((Date.now()-t0)/100)/10;
const num=k=>{const m=[...log.matchAll(new RegExp('^# '+k+' (\\d+)','gm'))];return m.length?m.map(x=>+x[1]).reduce((s,v)=>s+v,0):null;};
let counts={tests:num('tests'),pass:num('pass'),fail:num('fail'),skipped:num('skipped')};
if(counts.tests===null){const p=(log.match(/^PASS\b/gm)||[]).length,f=(log.match(/^FAIL\b/gm)||[]).length;counts={tests:p+f,pass:p,fail:f,skipped:0};}
const fail=r.status!==0||(counts.fail||0)>0,expect=arg('expect');
const screens=arg('screens')&&fs.existsSync(arg('screens'))?fs.readdirSync(arg('screens')).filter(f=>/\.(png|jpe?g)$/i.test(f)).sort():[];
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),dir=path.join(out,`${id}-${stamp}`);fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(path.join(dir,'uitvoer.log'),log.slice(-2*1024*1024));
const rep={schema:1,testId:id,repo:path.basename(repo),commit,werkmapSchoon:!dirty,omgeving:{naam:envName,node:process.version,os:`${os.type()} ${os.release()}`,cpus:os.cpus().length,ramMiB:Math.round(os.totalmem()/1048576)},
  commando:cmd,verwacht:expect||'alle tests geslaagd, exit 0',werkelijk:`exit ${r.status}; ${counts.tests} tests, ${counts.pass} geslaagd, ${counts.fail} mislukt, ${counts.skipped} overgeslagen`,uitkomst:fail?'MISLUKT':'GESLAAGD',
  ernst:fail?(arg('severity-on-fail')||'hoog'):null,duurSeconden:sec,aantallen:counts,schermafbeeldingen:screens,logbestand:'uitvoer.log',
  stappenOmTeReproduceren:[`git clone <repo> en checkout ${commit}`,`omgeving: ${envName}`,`uitvoeren: ${cmd}`],gemaakt:new Date().toISOString()};
fs.writeFileSync(path.join(dir,'testrapport.json'),JSON.stringify(rep,null,2)+'\n');
fs.writeFileSync(path.join(dir,'testrapport.md'),`# Testrapport ${id}\n\n| | |\n|---|---|\n| Uitkomst | **${rep.uitkomst}** |\n| Repo / commit | ${rep.repo} \`${commit}\`${dirty?' (werkmap niet schoon)':''} |\n| Omgeving | ${envName} · Node ${process.version} · ${rep.omgeving.cpus} cpu · ${rep.omgeving.ramMiB} MiB |\n| Commando | \`${cmd}\` |\n| Verwacht | ${rep.verwacht} |\n| Werkelijk | ${rep.werkelijk} |\n| Duur | ${sec} s |\n${fail?`| Ernst | ${rep.ernst} |\n`:''}${screens.length?`\nSchermafbeeldingen: ${screens.join(', ')}\n`:''}\nLog: \`uitvoer.log\`\n`);
console.log(`${rep.uitkomst}: ${rep.werkelijk} → ${dir}`);process.exit(fail?1:0);
