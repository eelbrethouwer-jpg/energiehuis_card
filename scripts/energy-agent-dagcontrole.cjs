#!/usr/bin/env node
'use strict';
// Dagelijkse controle van de Energy Agent tijdens de read-only proefperiode. Leest ALLEEN het opslagbestand
// (agent-state.json en .history.json); schrijft niets, doet geen netwerkverzoek en stuurt niets aan.
//   node scripts/energy-agent-dagcontrole.cjs <pad naar agent-state.json> [--json]
// Exitcode 0 = geen waarschuwing, 1 = minstens één waarschuwing, 2 = niet te beoordelen.
const fs=require('node:fs');
const path=require('node:path');
const {health}=require('../agent/core/health.cjs');
const {reviewState}=require('../agent/core/approvals.cjs');
const file=process.argv[2],json=process.argv.includes('--json');
if(!file||!fs.existsSync(file)){console.error('Gebruik: node scripts/energy-agent-dagcontrole.cjs <agent-state.json> [--json]');process.exit(2);}
const read=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return {__error:e.message};}};
const state=read(file);
if(state.__error||state.schema!==1){console.error('Opslag onleesbaar of onbekend schema: niet beoordeeld.');process.exit(2);}
const now=Date.now(),minutes=iso=>Number.isFinite(Date.parse(iso||''))?Math.round((now-Date.parse(iso))/60000):null;
const a=state.agent||{},h=health(a,{now}),latest=state.latest||{},checks=[];
const add=(ok,name,detail)=>checks.push({ok,name,detail});
add(h.state==='healthy','agent draait',`gezondheid: ${h.state}; laatste hartslag ${minutes(a.heartbeat)??'onbekend'} min geleden; opeenvolgende fouten: ${h.consecutiveFailures}`);
add(minutes(a.lastAnalysis)!==null&&minutes(a.lastAnalysis)<=45,'laatste analyse recent',`${minutes(a.lastAnalysis)??'nooit'} min geleden (interval 15 min)`);
add(Boolean(a.nextAnalysis)&&Date.parse(a.nextAnalysis)>now-60000,'volgende analyse gepland',a.nextAnalysis||'geen');
add(!a.error,'geen foutmelding',a.error||'geen');
add(!a.recoveredFromCorruptStateAt&&!a.recoveredFromInvalidStateAt,'opslag niet hersteld',a.recoveredFromCorruptStateAt||a.recoveredFromInvalidStateAt||'nee (zo wel: originele bestanden staan als .corrupt-/.invalid- ernaast)');
const quality=(latest.observations||[]).filter(o=>o.kind==='data_quality');
add(quality.length===0,'geen ontbrekende of verouderde meetwaarden',quality.length?quality.map(o=>`${o.source}: ${o.reason}`).join('; '):'alle geconfigureerde bronnen gemeten');
const p=latest.powerW||{};
const zeros=['net','solar','charger','practice','house'].filter(k=>p[k]===0&&(latest.readings?.[k]?.quality&&latest.readings[k].quality!=='measured'));
add(zeros.length===0,'geen ontbrekende waarde als nul',zeros.length?'nul bij niet-gemeten bron: '+zeros.join(','):'geen');
const open=(state.decisions||[]).filter(d=>!d.supersededBy&&reviewState(d,state.approvals||[],now)==='open');
add(true,'voorstellen die op beoordeling wachten',`${open.length}`);
const forecast=latest.monthForecast||{};
add(true,'maandprognose',forecast.monthlyForecast!=null?`€ ${Number(forecast.monthlyForecast).toFixed(2)} (kwaliteit ${forecast.quality}; status ${forecast.status}; doel € ${forecast.targetEur ?? 'n.v.t.'})`:`geen prognose (${forecast.quality||'onbekend'})`);
const legacy=Object.values(state.memory?.forecasts||{}).filter(f=>f.actualEur!==undefined&&f.realisation!=='estimated_final').length;
add(true,'oude maandrealisaties (legacy, onbevestigd)',`${legacy} (worden niet als definitief getoond; oorspronkelijke waarde blijft bewaard)`);
const hist=read(file.replace(/\.json$/i,'')+'.history.json');
const hours=hist&&hist.hours?Object.keys(hist.hours).length:0;
add(hours>0,'uurhistorie opgebouwd',`${hours} uren, ${hist?.days?Object.keys(hist.days).length:0} dagen`);
const warnings=checks.filter(c=>!c.ok);
if(json)console.log(JSON.stringify({at:new Date(now).toISOString(),health:h,checks,warnings:warnings.length},null,2));
else{for(const c of checks)console.log(`${c.ok?'OK     ':'LET OP '} ${c.name}: ${c.detail}`);console.log(`\n${warnings.length?warnings.length+' waarschuwing(en)':'Geen waarschuwingen'} — alleen leesbaar, niets gewijzigd.`);}
process.exit(warnings.length?1:0);
