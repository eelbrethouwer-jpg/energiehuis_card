'use strict';
// Centrale projectregistratie. Registreren geeft geen rechten; alleen 'active' staat een werkorder toe,
// en dat zet de eigenaar na acceptatie.
const fs=require('node:fs');
const path=require('node:path');
const FIELDS=['id','label','repo','base','build','test','review','release','forbiddenPaths','active','onHold','note'];
function validateRegistry(raw){
  if(raw?.schema!=='aio-projects/1'||!Array.isArray(raw.projects))throw Error('Onbekende projectregistratie');
  const ids=new Set();
  for(const p of raw.projects){
    const extra=Object.keys(p).find(k=>!FIELDS.includes(k));
    if(extra)throw Error(`${p.id}: onbekend veld ${extra}`);
    if(!/^[a-z][a-z0-9-]{1,30}$/.test(p.id||'')||ids.has(p.id))throw Error('Ongeldige of dubbele project-id');
    ids.add(p.id);
    if(p.repo!==''&&!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.repo||''))throw Error(p.id+': ongeldige repository');
    for(const k of ['build','test','review','release','forbiddenPaths'])if(!Array.isArray(p[k])||p[k].some(x=>typeof x!=='string'||!x))throw Error(`${p.id}: ${k} moet een lijst met teksten zijn`);
    if(typeof p.active!=='boolean')throw Error(p.id+': active ontbreekt');
    if(p.active&&(!p.repo||!p.test.length||p.onHold))throw Error(p.id+': actief vraagt repository, testcommando en niet on hold');
  }
  return raw;
}
const loadRegistry=(file=path.join(__dirname,'projects.json'))=>validateRegistry(JSON.parse(fs.readFileSync(file,'utf8')));
const findProject=(registry,id)=>validateRegistry(registry).projects.find(p=>p.id===id)||null;
module.exports={validateRegistry,loadRegistry,findProject};
