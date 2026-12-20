'use strict';
// Schrijft de machineleesbare export van de openstaande bevindingen voor de centrale AI-projectcockpit. Gebruik: node scripts/export-findings.cjs [--check]
const fs=require('node:fs'),path=require('node:path');
const {FINDINGS}=require('../agent/beta/findings.cjs');
const out=path.join(__dirname,'..','docs','predictive-intelligence','bevindingen-beta-3.json');
const doc={schema:'aio-findings/1',project:'energiehuis_card',component:'energy-agent-beta',version:'0.5.0-beta.3',note:'Open bevindingen. De agent sluit niets af; praktijkstatus wordt alleen door de eigenaar gewijzigd.',findings:FINDINGS};
const text=JSON.stringify(doc,null,2)+'\n';
const md=['# Open punten Energy Agent Beta 0.5.0-beta.3','','Gegenereerd uit `agent/beta/findings.cjs` met `node scripts/export-findings.cjs`; niet met de hand wijzigen. Machineleesbaar: `bevindingen-beta-3.json` (schema `aio-findings/1`). **De agent sluit nooit een bevinding af**: de praktijkstatus blijft `open` tot Eelco die zelf wijzigt.','',
  '## Oorspronkelijke R2-reviewbevindingen (behouden, individueel herkenbaar)','','De tekst van R2-01 t/m R2-05 is **niet aanwezig** in de repository, in de reviewoverdracht (`OVERDRACHT-HERSTEL-R2-20261219.md` beschrijft de A/B-herstelpunten, niet deze vijf) of in de opdrachten. Ze zijn niet verzonnen. Lever de originele tekst aan; hij wordt dan ongewijzigd in `agent/beta/findings.cjs` opgenomen.','',
  '| ID | Prioriteit | Technisch | Praktijk | Blokkade |','|---|---|---|---|---|',...FINDINGS.filter(f=>f.id.startsWith('R2-')).map(f=>`| ${f.id} | ${f.priority} | ${f.technical} | ${f.practice} | ${f.blocker} |`),'',
  '## Praktijkbevindingen en voortgang (beta.2 en beta.3)',''];
for(const f of FINDINGS.filter(x=>!x.id.startsWith('R2-')))md.push(`### ${f.id} · ${f.title}`,'',`- **Prioriteit:** ${f.priority}`,`- **Omschrijving:** ${f.description}`,`- **Testinstructie voor Eelco:** ${f.testInstruction}`,`- **Verwachte uitkomst:** ${f.expected}`,`- **Technische teststatus:** ${f.technical}`,`- **Praktijkacceptatie:** ${f.practice}`,`- **Bewijs:** ${f.evidence.length?f.evidence.join(', '):'—'}`,`- **Blokkade:** ${f.blocker||'—'}`,'');
const mdText=md.join('\n')+'\n',mdOut=path.join(__dirname,'..','docs','predictive-intelligence','OPEN-PUNTEN-BETA.md');
if(process.argv.includes('--check')){if(!fs.existsSync(out)||fs.readFileSync(out,'utf8')!==text||!fs.existsSync(mdOut)||fs.readFileSync(mdOut,'utf8')!==mdText){console.error('bevindingen-beta-3.json is niet actueel: draai node scripts/export-findings.cjs');process.exitCode=1;}else console.log('PASS: bevindingen-export is actueel ('+FINDINGS.length+' bevindingen)');}
else{fs.writeFileSync(out,text);fs.writeFileSync(mdOut,mdText);console.log('geschreven: '+out+' en '+mdOut);}
