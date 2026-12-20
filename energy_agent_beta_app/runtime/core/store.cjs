'use strict';
// Shared Agent Core: atomische JSON-opslag met validatie. Geen domeinlogica.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

// Windows weigert rename zolang een ander proces (statuscommando, virusscanner) het doel open heeft.
const RETRYABLE=new Set(['EPERM','EACCES','EBUSY']);
function sleepSync(ms){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);}
function writeJsonAtomic(file,data,{rename=fs.renameSync,attempts=8}={}){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=`${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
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
  for(let attempt=1;;attempt++){
    try{text=fs.readFileSync(file,'utf8');break;}
    catch(error){
      if(error.code==='ENOENT')return fallback;
      if(!RETRYABLE.has(error.code)||attempt>=8)throw error;
      sleepSync(10*attempt);
    }
  }
  try{return JSON.parse(text);}
  catch(error){
    if(!recoverCorrupt)throw error;
    fs.renameSync(file,`${file}.corrupt-${clock()}`);
    return fallback;
  }
}
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
class StateError extends Error{constructor(message,kind){super(message);this.name='StateError';this.kind=kind;}}
// shape: veld -> {empty:()=>waarde, valid:waarde=>bool, keep:waarde=>bruikbaar deel}.
// Geeft {data, missing, invalid}. Een ander schemanummer is 'incompatible' en wordt nooit aangeraakt.
function checkState(raw,{schema,shape,label}){
  if(isObject(raw)&&raw.schema!==undefined&&raw.schema!==schema)throw new StateError(`Unsupported ${label} schema`,'incompatible');
  const source=isObject(raw)?raw:{},missing=[],invalid=[];
  if(!isObject(raw)||raw.schema===undefined)invalid.push('schema');
  const data={...source,schema};
  for(const [key,rule] of Object.entries(shape)){
    if(source[key]===undefined){data[key]=rule.empty();missing.push(key);}
    else if(!rule.valid(source[key])){data[key]=rule.keep?rule.keep(source[key]):rule.empty();invalid.push(key);}
  }
  return {data,missing,invalid};
}
const list=(item=isObject)=>({empty:()=>[],valid:v=>Array.isArray(v)&&v.every(item),keep:v=>Array.isArray(v)?v.filter(item):[]});
const map=(item=isObject)=>({empty:()=>({}),valid:v=>isObject(v)&&Object.values(v).every(item),keep:v=>isObject(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>item(x))):{}});
// Bewaart het origineel voordat er iets wordt aangepast. Geen stil gegevensverlies.
function preserve(file,suffix,clock){
  const target=`${file}.${suffix}-${clock()}`;
  fs.copyFileSync(file,target);return target;
}
// Voor agenten met eigen geheugen: herstellen wat kan, het origineel bewaren, onbekende toekomst weigeren.
function loadState(file,{schema=1,shape,label='state',clock=()=>Date.now()}){
  const corrupt={};
  let raw;
  try{raw=readJson(file,corrupt);}
  catch(error){
    if(!(error instanceof SyntaxError))throw error;
    fs.renameSync(file,`${file}.corrupt-${clock()}`);raw=corrupt;
  }
  if(raw===corrupt)return {data:checkState({schema},{schema,shape,label}).data,recovered:fs.existsSync(path.dirname(file))&&fs.readdirSync(path.dirname(file)).some(n=>n.startsWith(path.basename(file)+'.corrupt-'))?'corrupt':null};
  const {data,missing,invalid}=checkState(raw,{schema,shape,label});
  if(!missing.length&&!invalid.length)return {data,recovered:null};
  preserve(file,'invalid',clock);writeJsonAtomic(file,data);
  return {data,recovered:invalid.length?'invalid':'incomplete'};
}
module.exports={writeJsonAtomic,readJson,checkState,loadState,preserve,list,map,isObject,StateError};
