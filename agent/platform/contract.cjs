'use strict';
// Gestandaardiseerde invoer (aio-task/1) en uitvoer (aio-result/1) voor alle agents.
const crypto=require('node:crypto');
const TASK_SCHEMA='aio-task/1',RESULT_SCHEMA='aio-result/1';
const RESULT_STATUS=Object.freeze(['done','blocked','failed','interrupted']);
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':isObject(v)?'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
const fingerprint=v=>crypto.createHash('sha256').update(canonical(v)).digest('hex').slice(0,16);
const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
function validateTask(task){
  if(!isObject(task))throw Error('Taak is geen object');
  const extra=Object.keys(task).find(k=>!['schema','id','agent','input','requestedBy'].includes(k));
  if(extra)throw Error('Onbekend taakveld: '+extra.slice(0,30));
  if(task.schema!==TASK_SCHEMA)throw Error('Onbekend taakschema');
  if(!ID.test(task.id||''))throw Error('Ongeldige taak-id');
  if(typeof task.agent!=='string')throw Error('Agent ontbreekt');
  if(!isObject(task.input))throw Error('Invoer ontbreekt');
  if(!ID.test(task.requestedBy||''))throw Error('Aanvrager ontbreekt');
  return task;
}
module.exports={TASK_SCHEMA,RESULT_SCHEMA,RESULT_STATUS,validateTask,fingerprint,canonical,isObject,ID};
