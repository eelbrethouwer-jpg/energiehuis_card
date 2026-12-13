'use strict';
// Shared Agent Core: atomische JSON-opslag. Geen domeinlogica.
const fs=require('node:fs');
const path=require('node:path');

// Windows weigert rename zolang een ander proces (statuscommando, virusscanner) het doel open heeft.
const RETRYABLE=new Set(['EPERM','EACCES','EBUSY']);
function sleepSync(ms){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);}
function writeJsonAtomic(file,data,{rename=fs.renameSync,attempts=8}={}){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=`${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{mode:0o600});
  for(let attempt=1;;attempt++){
    try{rename(tmp,file);return;}
    catch(error){
      if(!RETRYABLE.has(error.code)||attempt>=attempts){try{fs.unlinkSync(tmp);}catch{}throw error;}
      sleepSync(10*attempt);
    }
  }
}
// Een beschadigd bestand wordt bewaard (.corrupt-<tijd>) en nooit stilzwijgend overschreven.
function readJson(file,fallback,{recoverCorrupt=false,clock=()=>Date.now()}={}){
  let text;
  try{text=fs.readFileSync(file,'utf8');}catch(error){if(error.code==='ENOENT')return fallback;throw error;}
  try{return JSON.parse(text);}
  catch(error){
    if(!recoverCorrupt)throw error;
    fs.renameSync(file,`${file}.corrupt-${clock()}`);
    return fallback;
  }
}
module.exports={writeJsonAtomic,readJson};
