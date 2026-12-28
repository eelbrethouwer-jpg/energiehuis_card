'use strict';
// Zet de sensoren van de Proxmox-integratie (proxmoxve_custom, entiteit-ID's "Extended") om in één overzicht. Alleen lezen, geen eigen Proxmox-verbinding.
// Regel: een ontbrekende of verouderde waarde is nooit nul. Elke meting houdt haar bron, tijdstip en kwaliteit.
const MIB=1048576,TO_MIB={B:1/MIB,kB:1e3/MIB,MB:1e6/MIB,GB:1e9/MIB,TB:1e12/MIB,KiB:1/1024,MiB:1,GiB:1024,TiB:1048576};
const DEAD=new Set(['unavailable','unknown','none','']);
const NONE=Object.freeze({value:null,entity:null,at:null,quality:'unknown',attributes:{}});
// Home Assistant schrijft last_reported bij elke geslaagde peiling, ook als de waarde gelijk bleef.
function measure(states,id,now,maxAgeMs,convert=Number){
  const s=id&&states[id];if(!s)return NONE;
  const at=s.last_reported||s.last_updated||s.last_changed||null,age=now-Date.parse(at||''),raw=String(s.state??'');
  const base={entity:id,at,attributes:s.attributes||{}};
  if(DEAD.has(raw.toLowerCase()))return {...base,value:null,quality:'unknown'};
  const value=convert(raw,s.attributes||{});
  if(value===null||(typeof value==='number'&&!Number.isFinite(value)))return {...base,value:null,quality:'unknown'};
  return {...base,value,quality:Number.isFinite(age)&&age<=maxAgeMs&&age>-300000?'measured':'stale'};
}
const text=v=>v,onOff=v=>v==='on'?true:v==='off'?false:null,date=v=>Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const mib=(v,a)=>{const f=TO_MIB[a.unit_of_measurement];return f&&v.trim()!==''?Number(v)*f:null;};
// Bruikbaar = vers gemeten. Alleen deze waarden tellen mee in oordeel en advies.
const fresh=m=>m&&m.quality==='measured'?m.value:null;
function guestList(attributes,key){const v=attributes?.[key];const list=Array.isArray(v)?v:String(v??'').split(',');return list.map(Number).filter(n=>Number.isInteger(n)&&n>0);}
function readInventory(states,{prefix='pve',node='pve',vms={},now=Date.now(),maxAgeMs=600000}={}){
  const ids=Object.keys(states).sort((a,b)=>a.length-b.length||a.localeCompare(b));
  const get=(id,convert)=>measure(states,id,now,maxAgeMs,convert);
  const find=(domain,head,item)=>ids.find(id=>id.startsWith(`${domain}.${head}`)&&id.endsWith('_'+item))||null;
  const n=`${prefix}_node_${node}`,num=item=>get(`sensor.${n}_${item}`);
  const total=(used,perc)=>fresh(used)!==null&&fresh(perc)>0?fresh(used)/fresh(perc)*100:null;
  const last=get(`sensor.${n}_backup_last`,date),problem=get(`binary_sensor.${n}_backup_status`,onOff),running=get(`binary_sensor.${n}_backup_running`,onOff),failed=num('failed_tasks_count');
  const host={online:get(`sensor.${n}_node_status`,text),cpu:num('cpu_used'),memory:num('memory_used_perc'),memoryUsed:get(`sensor.${n}_memory_used`,mib),swap:num('swap_used_perc'),disk:num('disk_used_perc'),
    ioWait:num('io_wait'),load:num('load_1m'),boot:get(`sensor.${n}_uptime`,date),version:get(`sensor.${n}_version`,text),failedTasks:failed,
    failures:(Array.isArray(failed.attributes.recent_failures)?failed.attributes.recent_failures:[]).slice(0,10),
    backup:{last,problem,running,guests:guestList(last.attributes,'guests')}};
  host.memoryTotalMib=total(host.memoryUsed,host.memory);
  const numbers=new Set(Object.keys(vms).map(Number));
  for(const id of ids){const m=id.match(new RegExp(`^sensor\\.${prefix}_qemu_(\\d+)_.*_status_raw$`));if(m)numbers.add(Number(m[1]));}
  const guests=[...numbers].sort((a,b)=>a-b).map(id=>{
    const head=`${prefix}_qemu_${id}_`,s=(item,convert)=>get(find('sensor',head,item),convert);
    const g={id,label:vms[id]?.label||`VM ${id}`,expected:vms[id]?.expected||'any',status:s('status_raw',text),cpu:s('cpu_used'),cpuOfHost:s('cpu_of_host'),memory:s('memory_used_perc'),memoryUsed:s('memory_used',mib),
      memoryTotal:s('memory_total',mib),disk:s('disk_used_perc'),boot:s('uptime',date),agent:get(find('binary_sensor',head,'guest_agent'),onOff)};
    g.running=fresh(g.status)===null?null:fresh(g.status)==='running';
    g.memoryTotalMib=fresh(g.memoryTotal)??total(g.memoryUsed,g.memory);
    return g;
  });
  const group=(kind,item)=>ids.map(id=>id.match(new RegExp(`^sensor\\.(${prefix}_${kind}_${node}_(.+))_${item}$`))).filter(Boolean).map(m=>({head:m[1],name:m[2]}));
  const storages=group('storage','disk_used_perc').map(({head,name})=>({name:name.replaceAll('_','-'),used:get(`sensor.${head}_disk_used_perc`),active:get(`binary_sensor.${head}_storage_active`,onOff)}));
  const disks=group('disk','node').map(({head,name})=>({name,temperature:get(`sensor.${head}_temperature`),wear:get(`sensor.${head}_disk_wearout`),problem:get(`binary_sensor.${head}_health`,onOff)}));
  return {host,guests,storages,disks,present:ids.some(id=>id.startsWith(`sensor.${prefix}_node_`))};
}
module.exports={readInventory,measure,fresh,TO_MIB};
