'use strict';
// Shared Agent Core: append-only auditlog (JSONL) met hashketen. De keten maakt achteraf wijzigen zichtbaar;
// het is geen bescherming tegen iemand die de volledige opslag opnieuw berekent of de nieuwste regels afkapt.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {withLock}=require('./lock.cjs');

const hashOf=record=>crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex');
function text(file){try{return fs.readFileSync(file,'utf8');}catch(error){if(error.code==='ENOENT')return '';throw error;}}
const lines=file=>text(file).split('\n').filter(Boolean);
function lastHash(rows){
  for(let i=rows.length-1;i>=0;i--){try{const {hash}=JSON.parse(rows[i]);if(typeof hash==='string')return hash;}catch{}}
  return null;
}
class AuditLog{
  constructor(file,{clock=()=>Date.now(),maxBytes=2_000_000}={}){this.file=path.resolve(file);this.clock=clock;this.maxBytes=maxBytes;}
  // Vorige hash lezen, roteren en toevoegen is één transactie; anders breken twee schrijvers de keten.
  append(event){
    return withLock(this.file+'.lock',assertOwned=>{
      const current=text(this.file);
      const prev=lastHash(current.split('\n').filter(Boolean))??lastHash(lines(this.file+'.1'))??'';
      const body={at:new Date(this.clock()).toISOString(),...event,prev};
      const record={...body,hash:hashOf(body)};
      const rotate=Buffer.byteLength(current)>this.maxBytes;
      assertOwned();
      if(rotate)fs.renameSync(this.file,this.file+'.1');
      // Een afgebroken laatste regel mag het volgende record niet meeslepen.
      const lead=!rotate&&current&&!current.endsWith('\n')?'\n':'';
      fs.appendFileSync(this.file,lead+JSON.stringify(record)+'\n',{mode:0o600});
      return record;
    });
  }
  tail(count=20){return lines(this.file).slice(-count).map(x=>{try{return JSON.parse(x);}catch{return {type:'unreadable'};}});}
  // Controleert het geroteerde en het huidige bestand als één keten. Ouder dan één rotatie is niet bewaard.
  verify(){
    return withLock(this.file+'.lock',()=>{
      const rotated=lines(this.file+'.1'),rows=[...rotated,...lines(this.file)];
      let prev=null;
      for(let i=0;i<rows.length;i++){
        let record;try{record=JSON.parse(rows[i]);}catch{return {ok:false,line:i+1};}
        const {hash,...body}=record;
        // Zonder geroteerd bestand moet de keten bij het begin beginnen.
        const expected=prev??(rotated.length?body.prev:'');
        if(hashOf(body)!==hash||body.prev!==expected)return {ok:false,line:i+1};
        prev=hash;
      }
      return {ok:true,records:rows.length};
    });
  }
}
module.exports={AuditLog};
