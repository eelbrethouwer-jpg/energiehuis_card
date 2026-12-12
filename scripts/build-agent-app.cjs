'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const target=path.join(root,'energy_agent_app','runtime');
const files=['run.cjs','lib.cjs','planning.cjs','intelligence.cjs','status-server.cjs'];
const check=process.argv.includes('--check');
if(!check)fs.mkdirSync(target,{recursive:true});
let mismatch=false;
for(const file of files){
 const source=fs.readFileSync(path.join(root,'agent',file));
 const output=path.join(target,file);
 if(check){if(!fs.existsSync(output)||!fs.readFileSync(output).equals(source)){console.error('App runtime verschilt van bron: '+file);mismatch=true;}}
 else fs.writeFileSync(output,source);
}
if(mismatch)process.exitCode=1;
