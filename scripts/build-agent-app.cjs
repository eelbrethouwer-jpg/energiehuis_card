'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=path.join(root,'agent');
const target=path.join(root,'energy_agent_app','runtime');
// Alle runtimebestanden, inclusief core/ en energy/. CRLF-checkouts worden als LF vergeleken en geschreven.
const list=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?list(path.join(dir,e.name)):e.name.endsWith('.cjs')?[path.join(dir,e.name)]:[]);
const lf=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
// Alleen de Energy-runtime (hoofdbestanden, core/ en energy/); andere agents horen niet in deze app.
const files=list(source).map(f=>path.relative(source,f)).filter(f=>!f.includes(path.sep)||/^(core|energy)[\\/]/.test(f)).sort();
const check=process.argv.includes('--check');
let mismatch=false;
for(const file of files){
 const output=path.join(target,file);
 if(check){if(!fs.existsSync(output)||lf(output)!==lf(path.join(source,file))){console.error('App runtime verschilt van bron: '+file);mismatch=true;}}
 else{fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,lf(path.join(source,file)));}
}
for(const file of fs.existsSync(target)?list(target).map(f=>path.relative(target,f)):[])if(!files.includes(file)){
 if(check){console.error('Onbekend bestand in app runtime: '+file);mismatch=true;}else fs.unlinkSync(path.join(target,file));
}
if(mismatch)process.exitCode=1;
