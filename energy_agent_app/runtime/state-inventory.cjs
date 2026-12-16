'use strict';
// Telt wat er in de agentstatus staat (geen inhoud, geen geheimen): voor en na een upgrade vergelijken dat de historie behouden is.
//   node state-inventory.cjs <agent-state.json>   → JSON op stdout
const fs=require('node:fs');
const file=process.argv[2];if(!file){console.error('Gebruik: state-inventory.cjs <agent-state.json>');process.exit(2);}
const read=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return null;}};
const st=read(file),hist=read(file.replace(/\.json$/i,'')+'.history.json');
const n=v=>Array.isArray(v)?v.length:0,o=v=>v&&typeof v==='object'?Object.keys(v).length:0;
const days=hist?.days?Object.keys(hist.days).sort():[],hours=hist?.hours?Object.keys(hist.hours).sort():[];
process.stdout.write(JSON.stringify({file:require('node:path').basename(file),stateReadable:st!==null,schema:st?.schema??null,decisions:n(st?.decisions),observations:n(st?.observations),approvals:n(st?.approvals),outcomes:n(st?.outcomes),
  historyReadable:hist!==null,historySchema:hist?.schema??null,historyHours:o(hist?.hours),historyDays:o(hist?.days),historyMonths:o(hist?.months),firstHour:hours[0]||null,lastHour:hours.at(-1)||null,firstDay:days[0]||null,lastDay:days.at(-1)||null})+'\n');
