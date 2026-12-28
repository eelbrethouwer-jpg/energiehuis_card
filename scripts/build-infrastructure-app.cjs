'use strict';
// Kopieert de Infrastructure Agent en precies de modules die hij gebruikt naar infrastructure_agent_app/runtime. --check bewaakt dat bron en app gelijk zijn.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),source=path.join(root,'agent'),target=path.join(root,'infrastructure_agent_app','runtime');
const lf=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n'),wanted=new Set();
(function follow(file){if(wanted.has(file))return;wanted.add(file);for(const [,rel] of lf(file).matchAll(/require\('(\.{1,2}\/[^']+\.cjs)'\)/g))follow(path.resolve(path.dirname(file),rel));})(path.join(source,'infrastructure','run.cjs'));
const files=[...wanted].map(f=>path.relative(source,f)).sort(),list=d=>fs.existsSync(d)?fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?list(path.join(d,e.name)):[path.join(d,e.name)]):[];
if(files.some(f=>f.startsWith('..')))throw Error('Module buiten agent/');
let bad=false;const check=process.argv.includes('--check'),differs=m=>{console.error(m);bad=true;};
for(const f of files){const to=path.join(target,f);if(check){if(!fs.existsSync(to)||lf(to)!==lf(path.join(source,f)))differs('App wijkt af van bron: '+f);}else{fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,lf(path.join(source,f)));}}
for(const f of list(target).map(f=>path.relative(target,f)))if(!files.includes(f)){if(check)differs('Onbekend bestand in app: '+f);else fs.unlinkSync(path.join(target,f));}
if(bad)process.exitCode=1;
