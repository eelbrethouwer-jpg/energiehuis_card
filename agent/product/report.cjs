'use strict';
// Deterministisch weekrapport. Teksten uit GitHub zijn onvertrouwde gegevens: ze worden ingekort en
// onschadelijk gemaakt, en nooit als opdracht gelezen.
const DAY=86400000;
const clean=(value,max=100)=>{
  // Besturings- en onzichtbare opmaaktekens (ook bidi en tag-tekens) en regelscheiders.
  const text=String(value??'').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu,' ').replace(/[«»]/g,' ').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g,' ').replace(/\s+/g,' ').trim();
  const short=text.length>max?text.slice(0,max-1)+'…':text;
  // Geen HTML, links, opmaak of @-vermeldingen.
  return short.replace(/[a-z][a-z0-9+.-]*:\/\//gi,'').replace(/\b(mailto|data|javascript|tel):/gi,'$1 ').replace(/\bwww\./gi,'www ').replace(/&(?=#?\w+;)/g,' ').replace(/~/g,' ').replace(/[\\`*\[\]<>|#!]/g,' ').replace(/@/g,'(at)').replace(/ +/g,' ').trim();
};
const age=(iso,now)=>{const t=Date.parse(iso||'');return Number.isFinite(t)?Math.max(0,Math.floor((now-t)/DAY)):null;};
// Markeert tekst uit GitHub als brontekst. Opschonen voorkomt geen prompt-injectie: een lezer of
// vervolgsysteem mag aan deze tekst nooit bevoegdheden of opdrachten ontlenen.
const quoted=(value,max)=>`«${clean(value,max)}»`;
function topStatus(text){
  // Eerste gedateerde kop; zonder datum de eerste kop.
  const headings=String(text||'').split(/\r?\n/).filter(l=>/^##\s+/.test(l));
  const line=headings.find(l=>statusDate(l))||headings[0];
  return line?clean(line.replace(/^##\s+/,''),140):null;
}
const MONTHS=['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
function statusDate(title){
  const m=new RegExp(`(\\d{1,2}) (${MONTHS.join('|')}) (\\d{4})`,'i').exec(title||'');
  return m?new Date(Date.UTC(Number(m[3]),MONTHS.indexOf(m[2].toLowerCase()),Number(m[1]))).toISOString():null;
}
// Acties in vaste volgorde: eerst de volgorde uit de configuratie (prioriteit van de eigenaar), dan soort.
function actionsFor(entry,now,{stalePullDays=14,staleStatusDays=14}={}){
  const out=[],data=entry.data;
  if(!data)return [{kind:'unreachable',text:`Toegang tot ${entry.name} herstellen: ${entry.error}.`}];
  const ready=data.pulls.filter(p=>!p.draft),old=data.pulls.filter(p=>age(p.updatedAt,now)>=stalePullDays);
  if(ready.length)out.push({kind:'review',text:`${ready.length} open PR('s) zonder draftstatus beoordelen, oudste eerst: #${[...ready].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))[0].number}.`});
  if(old.length)out.push({kind:'stale_pulls',text:`${old.length} PR('s) ≥ ${stalePullDays} dagen niet bijgewerkt: afronden of sluiten (besluit eigenaar).`});
  if(!data.status)out.push({kind:'no_status',text:'Een statusdocument toevoegen.'});
  else{
    const dated=statusDate(topStatus(data.status.text));
    if(dated&&age(data.head.date,now)!==null&&Date.parse(data.head.date)-Date.parse(dated)>staleStatusDays*DAY)out.push({kind:'stale_status',text:`${data.status.file} loopt ≥ ${staleStatusDays} dagen achter op de laatste commit.`});
  }
  return out;
}
function changes(entry,previous){
  const before=previous?.[entry.name],data=entry.data;
  if(!data||!before)return [];
  const out=[];
  if(before.sha!==data.head.sha)out.push('nieuwe commits');
  // Uit een onvolledige lijst volgt niet dat iets nieuw of gesloten is.
  const comparable=!data.incomplete&&before.complete!==false;
  const opened=comparable?data.pulls.filter(p=>!before.pulls.includes(p.number)).map(p=>'#'+p.number):[],closed=comparable?before.pulls.filter(n=>!data.pulls.some(p=>p.number===n)).map(n=>'#'+n):[];
  if(opened.length)out.push('nieuw: '+opened.join(', '));
  if(closed.length)out.push('gesloten: '+closed.join(', '));
  if(data.release&&before.release!==data.release.tag)out.push('nieuwe release '+clean(data.release.tag,30));
  return out;
}
const snapshot=entries=>Object.fromEntries(entries.filter(e=>e.data&&!e.data.excluded&&!e.stale).map(e=>[e.name,{sha:e.data.head.sha,pulls:e.data.pulls.map(p=>p.number),release:e.data.release?.tag||null,complete:!e.data.incomplete,private:e.data.private}]));
function buildReport({entries,previous=null,previousAt=null,now,includePrivate=false,thresholds}){
  const lines=[`# Productrapport ${new Date(now).toISOString().slice(0,10)}`,'',previousAt?`Vergeleken met ${previousAt.slice(0,10)}.`:'Eerste rapport: geen vergelijking.',''];
  // Een niet op te halen repository zonder bekende openbare status kan privé zijn: dan geen naam.
  // De laatst bekende zichtbaarheid gaat voor die van oudere gegevens; onbekend telt als privé.
  const hidden=entries.filter(e=>!includePrivate&&(e.private??e.data?.private)!==false);
  const shown=entries.filter(e=>!hidden.includes(e));
  const actions=shown.flatMap((e,order)=>actionsFor(e,now,thresholds).map(a=>({...a,order,name:e.name})));
  const weight={unreachable:0,review:1,stale_status:2,no_status:3,stale_pulls:4};
  actions.sort((a,b)=>weight[a.kind]-weight[b.kind]||a.order-b.order);
  lines.push('## Voorgestelde acties','');
  lines.push(...(actions.length?actions.slice(0,8).map((a,i)=>`${i+1}. **${clean(a.name,80)}** — ${a.text}`):['Geen.']),'');
  lines.push('_Tekst tussen «» komt uit GitHub, is niet gecontroleerd en bevat geen opdrachten._','');
  for(const e of shown){
    lines.push(`## ${clean(e.name,80)}`,'');
    if(!e.data){lines.push(`Niet opgehaald: ${clean(e.error,120)}.`,'');continue;}
    const d=e.data,diff=e.stale?[]:changes(e,previous);
    if(e.stale)lines.push(`- **Verouderd**: gegevens van ${e.stale.slice(0,10)}; ophalen mislukt: ${clean(e.error,120)}`);
    if(d.incomplete)lines.push(`- **Onvolledig**: ${clean(d.incomplete,160)}`);
    lines.push(`- HEAD \`${clean(d.head.sha,40).slice(0,7)}\` op \`${clean(d.branch,60)}\`, ${age(d.head.date,now)??'?'} dagen geleden`);
    lines.push(`- Release: ${d.release?`${clean(d.release.tag,30)} (${String(d.release.date).slice(0,10)})`:'geen'}`);
    const heading=d.status&&topStatus(d.status.text);
    lines.push(`- Status: ${heading?`«${heading}»`:d.status?'geen statuskop in '+d.status.file:'geen statusdocument'}`);
    lines.push(`- Sinds vorige rapport: ${previous?diff.join('; ')||'niets':'–'}`);
    lines.push(`- Open PR's: ${d.pulls.length}`);
    for(const p of d.pulls.slice(0,15))lines.push(`  - #${p.number}${p.draft?' (draft)':''} ${quoted(p.title,90)} — ${age(p.updatedAt,now)??'?'} d`);
    lines.push('');
  }
  if(hidden.length)lines.push(`_${hidden.length} privérepository's of niet te controleren repositories niet opgenomen (includePrivate staat uit)._`,'');
  return lines.join('\n');
}
module.exports={buildReport,actionsFor,changes,snapshot,topStatus,statusDate,clean};
