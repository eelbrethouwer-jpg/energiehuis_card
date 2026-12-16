'use strict';
// Centrale logging: JSONL met rotatie en redactie (hergebruikt de bestaande redact van de Quality-agent). Geen geheimen of volledige prompts.
const fs=require('node:fs');
const path=require('node:path');
const {redact}=require('../../agent/quality/process.cjs');
class CentralLog{
  constructor(file,{maxBytes=5*1024*1024,clock=()=>Date.now(),keep=500}={}){this.file=file;this.maxBytes=maxBytes;this.clock=clock;this.ring=[];this.keep=keep;fs.mkdirSync(path.dirname(file),{recursive:true});}
  write(level,agent,message,extra={}){
    const line={at:new Date(this.clock()).toISOString(),level,agent,message:redact(String(message)).slice(0,500),...Object.fromEntries(Object.entries(extra).filter(([,v])=>typeof v!=='object').map(([k,v])=>[k,typeof v==='string'?redact(v).slice(0,200):v]))};
    this.ring.push(line);if(this.ring.length>this.keep)this.ring.shift();
    try{if(fs.existsSync(this.file)&&fs.statSync(this.file).size>this.maxBytes)fs.renameSync(this.file,this.file+'.1');}catch{}
    // Een logfout (schijf vol, map weg) mag de supervisor nooit laten crashen; de regel blijft in het geheugen.
    try{fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.appendFileSync(this.file,JSON.stringify(line)+'\n',{mode:0o600});}catch{this.failed=(this.failed||0)+1;}
    return line;
  }
  recent(n=100,filter={}){return this.ring.filter(l=>(!filter.agent||l.agent===filter.agent)&&(!filter.level||l.level===filter.level)).slice(-n);}
}
module.exports={CentralLog};
