'use strict';
// Kopieert de Energy Agent-runtime plus de voorspellende modules naar energy_agent_beta_app/runtime (LF). Gebruik: node scripts/build-agent-beta-app.cjs [--check]
// Bronnen blijven in agent/; de productie-app (energy_agent_app/) wordt hier NIET geraakt.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),source=path.join(root,'agent'),target=path.join(root,'energy_agent_beta_app','runtime');
const ROOT_FILES=['lib.cjs','planning.cjs','intelligence.cjs','status-server.cjs','ui.cjs'],DIRS=['core','energy','predictive','beta'];
const list=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?list(path.join(dir,e.name)):e.name.endsWith('.cjs')?[path.join(dir,e.name)]:[]);
const lf=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const files=list(source).map(f=>path.relative(source,f)).filter(f=>f.includes(path.sep)?DIRS.includes(f.split(path.sep)[0]):ROOT_FILES.includes(f)).sort();
const check=process.argv.includes('--check');let bad=false;
for(const f of files){const out=path.join(target,f);
  if(check){if(!fs.existsSync(out)||lf(out)!==lf(path.join(source,f))){console.error('Beta-runtime verschilt van bron: '+f);bad=true;}}
  else{fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,lf(path.join(source,f)));}}
for(const f of fs.existsSync(target)?list(target).map(x=>path.relative(target,x)):[])if(!files.includes(f)){if(check){console.error('Onbekend bestand in Beta-runtime: '+f);bad=true;}else fs.unlinkSync(path.join(target,f));}
if(check&&!bad)console.log(`PASS: Beta-runtime komt overeen met de bron (${files.length} bestanden)`);
if(bad)process.exitCode=1;
