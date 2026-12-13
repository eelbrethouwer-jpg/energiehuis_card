'use strict';
// Shared Agent Core: append-only auditlog (JSONL) met hashketen. De keten maakt achteraf wijzigen zichtbaar;
// het is geen bescherming tegen iemand die het hele bestand opnieuw berekent.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const hashOf=record=>crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex');
function lines(file){try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean);}catch(error){if(error.code==='ENOENT')return [];throw error;}}
class AuditLog{
  constructor(file,{clock=()=>Date.now(),maxBytes=2_000_000}={}){this.file=path.resolve(file);this.clock=clock;this.maxBytes=maxBytes;this.last=null;}
  #previous(){
    if(this.last!==null)return this.last;
    const rows=lines(this.file);
    try{this.last=rows.length?JSON.parse(rows.at(-1)).hash:'';}catch{this.last='';}
    return this.last;
  }
  append(event){
    const prev=this.#previous();
    const body={at:new Date(this.clock()).toISOString(),...event,prev};
    const record={...body,hash:hashOf(body)};
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    try{if(fs.statSync(this.file).size>this.maxBytes)fs.renameSync(this.file,this.file+'.1');}catch(error){if(error.code!=='ENOENT')throw error;}
    fs.appendFileSync(this.file,JSON.stringify(record)+'\n',{mode:0o600});
    this.last=record.hash;
    return record;
  }
  tail(count=20){return lines(this.file).slice(-count).map(x=>{try{return JSON.parse(x);}catch{return {type:'unreadable'};}});}
  verify(){
    const rows=lines(this.file);let prev=null;
    for(let i=0;i<rows.length;i++){
      let record;try{record=JSON.parse(rows[i]);}catch{return {ok:false,line:i+1};}
      const {hash,...body}=record;
      if(hashOf(body)!==hash||(prev!==null&&body.prev!==prev))return {ok:false,line:i+1};
      prev=hash;
    }
    return {ok:true,records:rows.length};
  }
}
module.exports={AuditLog};
