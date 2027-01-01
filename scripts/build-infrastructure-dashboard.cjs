'use strict';
// Maakt het Home Assistant-dashboard en de bijbehorende sensoren uit één VM-lijst. Alleen ingebouwde HA-kaarten; geen eigen kaart en geen bediening.
// Gebruik: node scripts/build-infrastructure-dashboard.cjs [--check]
const fs=require('node:fs'),path=require('node:path');
const out=path.resolve(__dirname,'..','homeassistant','infrastructuur');
// slug = de VM-naam in Proxmox met _ in plaats van - ; daaruit bouwt de integratie haar entiteit-ID's ("Extended").
const VMS=[[100,'homeassistant','Home Assistant','mdi:home-assistant'],[101,'ai_development','AI Development','mdi:code-braces'],[102,'agent_runtime','Agent Runtime','mdi:robot-outline'],[103,'app_hosting','App Hosting','mdi:web'],[104,'planner_recovery','Planner Recovery','mdi:backup-restore'],[105,'ai_acceptance','AI Acceptance','mdi:test-tube']];
const STORAGES=[['local','Back-ups en ISO’s'],['local_lvm','VM-schijven']];
const N='sensor.pve_node_pve_',B='binary_sensor.pve_node_pve_',AGENT='sensor.infrastructure_agent',POWER='sensor.proxmox_stekker_vermogen',ENERGY='sensor.proxmox_stekker_energie';
const go=p=>({action:'navigate',navigation_path:p}),half={columns:6},full={columns:'full'};
const heading=(text,icon)=>({type:'heading',heading:text,icon,heading_style:'title'});
const tile=(entity,name,icon,extra={})=>({type:'tile',entity,name,icon,grid_options:half,...extra});
const bar=(entity,name,icon,extra={})=>tile(entity,name,icon,{features:[{type:'bar-gauge'}],...extra});
const md=(content,extra={})=>({type:'markdown',text_only:true,grid_options:full,content,...extra});
const stats=(title,entities,days,types=['mean','max'],unit)=>({type:'statistics-graph',title,chart_type:'line',period:days>7?'day':'hour',days_to_show:days,stat_types:types,entities,hide_legend:entities.length*types.length<2,grid_options:full,...(unit?{unit}:{})});
const exists=entity=>[{condition:'state',entity,state_not:'unavailable'},{condition:'state',entity,state_not:'unknown'}];
// Een verouderd oordeel mag niet als "ja" blijven staan: dan tonen de vakken van de agent niets.
const attr=n=>`(state_attr('${AGENT}','${n}') if states('${AGENT}') not in ['Verouderd','Geen gegevens','unavailable','unknown'] else none)`;
const FIT="{% set woord={'yes':'✅ Ja','tight':'🟡 Krap','no':'⛔ Nee','unknown':'❔ Onbekend'} %}";
const overview={title:'Server',path:'server',icon:'mdi:server',type:'sections',max_columns:3,sections:[
  {type:'grid',cards:[heading('Oordeel','mdi:shield-check-outline'),tile(AGENT,'Infrastructure Agent','mdi:robot-outline',{grid_options:full,tap_action:{action:'more-info'},visibility:exists(AGENT)}),
    md(`{% set c=${attr('capacity')} %}${FIT}{% if c %}**Is er ruimte voor werk?**

| | |
|:--|:--|
| Cloudopdracht nu | {{ woord[c.now.cloud_build.verdict] }} |
| Codex-review nu | {{ woord[c.now.review.verdict] }} |
| Avondrun: bouwen | {{ woord[c.evening.cloud_build.verdict] }} |
| Avondrun: review | {{ woord[c.evening.review.verdict] }} |

{{ c.evening.review.reason }} {{ c.evening.note }} Stand van {{ as_timestamp(state_attr('${AGENT}','as_of'))|timestamp_custom('%H:%M') }} uur.{% else %}De Infrastructure Agent geeft (nog) geen actuele gegevens.{% endif %}`)]},
  {type:'grid',cards:[heading('Server','mdi:server'),bar(N+'cpu_used','Processor','mdi:cpu-64-bit'),bar(N+'memory_used_perc','Werkgeheugen','mdi:memory'),tile(N+'memory_used','RAM in gebruik','mdi:memory'),tile(N+'uptime','Aan sinds','mdi:clock-outline'),
    ...STORAGES.map(([id,name])=>bar(`sensor.pve_storage_pve_${id}_disk_used_perc`,name,'mdi:harddisk')),md(`{% set t=states.sensor|selectattr('entity_id','match','sensor.pve_(disk|node)_.*temperature')|selectattr('state','is_number')|list %}{% for x in t %}🌡️ {{ x.name|replace('Disk pve: ','Schijf ')|replace(' Temperature','')|replace(' temperature','') }}: {{ x.state }} °C
{% else %}Geen temperatuurmeting ingesteld.{% endfor %}`)]},
  {type:'grid',cards:[heading('Virtuele machines','mdi:monitor-multiple'),...VMS.map(([id,slug,label])=>{const h=`pve_qemu_${id}_${slug}_`,nav={tap_action:go(`vm-${id}`)};return {type:'glance',title:`${id} · ${label}`,columns:4,show_icon:false,state_color:true,grid_options:full,
    entities:[{entity:`binary_sensor.${h}status`,name:'Status',...nav},{entity:`sensor.${h}cpu_used`,name:'CPU',...nav},{entity:`sensor.${h}memory_used_perc`,name:'RAM',...nav},{entity:`sensor.${h}disk_used_perc`,name:'Schijf',...nav}]};}),md('RAM is door Proxmox van buitenaf gemeten en telt tijdelijke bestanden mee. Een VM lijkt daardoor vaak voller dan hij is.')]},
  {type:'grid',cards:[heading('Advies','mdi:lightbulb-on-outline'),md(`{% set a=${attr('advice')} %}{% if a is none %}De Infrastructure Agent geeft (nog) geen actuele gegevens.{% elif not a %}Geen adviezen.{% else %}{% for x in a %}{{ {'critical':'🔴','warning':'🟠','tip':'💡'}[x.severity] }} **{{ x.title }}**
{{ x.why }}
*Effect: {{ x.effect }}*

{% endfor %}Uitvoeren gebeurt alleen na jouw akkoord, met de hand.{% endif %}`),
    heading('Voorspeld','mdi:crystal-ball'),md(`{% set p=${attr('predictions')} %}{% if p %}{% for x in p %}- {{ x.text }} *({{ x.based_on }})*
{% endfor %}{% else %}Geen actuele voorspelling; dat vraagt minstens 7 tot 14 dagen historie.{% endif %}`)]},
  {type:'grid',cards:[heading('Back-ups en storingen','mdi:backup-restore'),tile(N+'backup_last','Laatste back-up','mdi:backup-restore'),tile(B+'backup_status','Resultaat','mdi:check-decagram-outline'),tile(B+'backup_running','Loopt nu','mdi:progress-clock'),tile(N+'failed_tasks_count','Mislukt (24 uur)','mdi:alert-circle-outline'),
    md(`{% set f=state_attr('${N}failed_tasks_count','recent_failures') %}{% if f %}{% for x in f[:5] %}- {{ as_timestamp(x.starttime,0)|timestamp_custom('%d-%m om %H:%M') }} · {{ {'vzdump':'Back-up','qmstart':'VM starten','qmstop':'VM stoppen','qmshutdown':'VM afsluiten','aptupdate':'Updatecontrole'}.get(x.type,x.type) }}: {{ x.status }}
{% endfor %}{% else %}Geen mislukte taken in de laatste 24 uur.{% endif %}`)]},
  {type:'grid',cards:[heading('Trends (30 dagen)','mdi:chart-line'),stats('Processor (%)',[{entity:N+'cpu_used',name:'Processor'}],30),stats('Werkgeheugen (%)',[{entity:N+'memory_used_perc',name:'Geheugen'}],30),stats('Opslag gebruikt (%)',STORAGES.map(([id,name])=>({entity:`sensor.pve_storage_pve_${id}_disk_used_perc`,name})),30,['mean'])]},
  {type:'grid',cards:[heading('Stroomverbruik','mdi:lightning-bolt'),tile(POWER,'Gemeten: nu','mdi:power-plug',{state_content:['state','last_updated'],visibility:exists(POWER)}),tile(ENERGY,'Gemeten: meterstand','mdi:counter',{visibility:exists(ENERGY)}),
    md(`{% set e=${attr('energy')} %}{% macro geld(v) %}{{ '€ ' ~ ('%.2f'|format(v))|replace('.',',') if v is not none else 'kosten onbekend' }}{% endmacro %}{% if e %}**Gemeten:** {% if e.measured.available and e.measured.month_kwh is not none %}{{ e.measured.month_kwh|string|replace('.',',') }} kWh deze maand, {{ geld(e.measured.month_eur) }}{% if (e.measured.month_hours_percent or 0) < 95 %} (niet compleet: {{ e.measured.month_hours_percent }} % van de uren gemeten){% endif %}{% else %}geen bruikbare meting{% endif %}

**Geschat:** {% if e.estimated.available %}{{ e.estimated.now_w|string|replace('.',',') }} W nu, {{ e.estimated.month_kwh|string|replace('.',',') }} kWh deze maand, {{ geld(e.estimated.month_eur) }}{% else %}geen schatting ingesteld{% endif %}{% else %}De Infrastructure Agent geeft (nog) geen actuele gegevens.{% endif %}`)]}
]};
const detail=([id,slug,label,icon])=>{const s=`sensor.pve_qemu_${id}_${slug}_`,b=`binary_sensor.pve_qemu_${id}_${slug}_`,net=`sensor.vm_${id}_netwerk_`;
  return {title:`VM ${id} · ${label}`,path:`vm-${id}`,icon,type:'sections',max_columns:2,subview:true,back_path:'server',sections:[
    {type:'grid',cards:[heading(`${id} · ${label}`,icon),tile(b+'status','Status',icon),tile(s+'uptime','Aan sinds','mdi:clock-outline'),bar(s+'cpu_used','Processor','mdi:cpu-64-bit'),bar(s+'memory_used_perc','RAM met cache','mdi:memory'),bar(s+'disk_used_perc','Schijf','mdi:harddisk'),tile(s+'memory_total','Toegewezen','mdi:memory'),tile(net+'in','Ontvangen','mdi:download-network-outline',{visibility:exists(net+'in')}),tile(net+'uit','Verzonden','mdi:upload-network-outline',{visibility:exists(net+'uit')}),tile(b+'guest_agent','Gastagent','mdi:handshake-outline'),tile(s+'ip_address','Adres','mdi:ip-network-outline',{visibility:exists(s+'ip_address')})]},
    {type:'grid',cards:[heading('Laatste 24 uur','mdi:chart-line'),{type:'history-graph',hours_to_show:24,grid_options:full,entities:[{entity:s+'cpu_used',name:'Processor'},{entity:s+'memory_used_perc',name:'Geheugen'}]},{type:'history-graph',hours_to_show:24,grid_options:full,visibility:exists(net+'in'),entities:[{entity:net+'in',name:'Ontvangen'},{entity:net+'uit',name:'Verzonden'}]},
      heading('Laatste 30 dagen','mdi:chart-timeline-variant'),stats('Geheugen (%)',[{entity:s+'memory_used_perc',name:'Geheugen'}],30),stats('Processor (%)',[{entity:s+'cpu_used',name:'Processor'}],30)]}]};};
// Kleine YAML-schrijver: genoeg voor deze structuur en leesbaar in de ruwe editor.
const scalar=v=>typeof v==='string'?JSON.stringify(v):String(v),flat=v=>v===null||typeof v!=='object';
function yaml(v,pad=''){
  if(Array.isArray(v))return v.map(x=>flat(x)?`${pad}- ${scalar(x)}\n`:`${pad}- ${yaml(x,pad+'  ').slice(pad.length+2)}`).join('');
  return Object.entries(v).map(([k,x])=>{if(flat(x))return typeof x==='string'&&x.includes('\n')?`${pad}${k}: |-\n${x.split('\n').map(l=>l?pad+'  '+l:'').join('\n')}\n`:`${pad}${k}: ${scalar(x)}\n`;
    if(Array.isArray(x)?!x.length:!Object.keys(x).length)return `${pad}${k}: ${Array.isArray(x)?'[]':'{}'}\n`;return `${pad}${k}:\n${yaml(x,pad+'  ')}`;}).join('');}
const NOTE='# Gemaakt door scripts/build-infrastructure-dashboard.cjs. Alleen weergave: geen knoppen, geen servicecalls.\n';
const LABEL={ok:'Alles in orde',attention:'Aandacht nodig',action:'Actie nodig',unknown:'Onbekend'};
const sensors={command_line:[{sensor:{name:'Infrastructure Agent',unique_id:'infrastructure_agent_status',icon:'mdi:robot-outline',scan_interval:120,command:"cat /share/infrastructure_agent/status.json 2>/dev/null || echo '{}'",
    json_attributes:['as_of','line','facts','vms','capacity','predictions','advice','energy'],
    value_template:`{% set t=as_datetime(value_json.as_of|default('')) %}{% if t is none %}Geen gegevens{% elif now()-t>timedelta(minutes=20) %}Verouderd{% else %}{{ ${JSON.stringify(LABEL).replaceAll('"',"'")}.get(value_json.verdict,'Onbekend') }}{% endif %}`}}],
  sensor:VMS.flatMap(([id,slug])=>[['in','in'],['uit','out']].map(([nl,en])=>({platform:'derivative',name:`VM ${id} netwerk ${nl}`,source:`sensor.pve_qemu_${id}_${slug}_network_${en}`,unit_time:'s',time_window:'00:05:00',round:3})))};
const files={'infrastructuur_dashboard.yaml':NOTE+yaml({title:'Infrastructuur',views:[overview,...VMS.map(detail)]}),'infrastructuur_sensoren.yaml':NOTE+'# Leest het statusbestand van de Infrastructure Agent en rekent netwerktellers om naar MB/s.\n'+yaml(sensors)};
let bad=false;
for(const [name,text] of Object.entries(files)){const file=path.join(out,name);
  if(process.argv.includes('--check')){if(!fs.existsSync(file)||fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')!==text){console.error('Verschilt van de bouwer: '+name);bad=true;}}
  else{fs.mkdirSync(out,{recursive:true});fs.writeFileSync(file,text);}}
if(bad)process.exitCode=1;
module.exports={VMS,files};
