'use strict';
// Koppelt Cupra Born- en Alfen-entiteiten aan rollen, alleen uit bestaande kennis (de standaard-id's van de Energiehuis-kaart) en uit herkenning op naam, eenheid en apparaatklasse in de
// BESTAANDE Home Assistant-toestanden. Elke koppeling krijgt een zekerheid en een reden. Alleen 'hoog' en 'middel' worden gebruikt; onduidelijke of dubbelzinnige kandidaten blijven ongekoppeld en
// zichtbaar in Beheer. Niets wordt geraden en onbewezen voertuigdata wordt hier niet voor beslissingen gebruikt (dat bepaalt de validator en de instelling definitions_proven).
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const lower=s=>String(s||'').toLowerCase();
const ownerOf=id=>/cupra|born/.test(id)?'cupra':/alfen|eve/.test(id)?'alfen':null;
// rol: {owner, exact:[id's uit de kaart], id: patroon op object_id, unit: toegestane eenheden, classes: apparaatklassen, domains}
const ROLES={
  socPct:{owner:'cupra',label:'Batterijpercentage',exact:['sensor.garage_cupra_born_accuniveau'],id:/accu(niveau|percentage)|batterij(niveau|percentage)|battery_?level|state_of_charge|\bsoc\b/,units:['%'],domains:['sensor']},
  targetPct:{owner:'cupra',label:'Gewenst laadpercentage',exact:['sensor.garage_cupra_born_laaddoel'],id:/laaddoel|charge_?target|target_?soc|gewenste_?soc/,units:['%'],domains:['sensor','number']},
  odometerKm:{owner:'cupra',label:'Kilometerstand',exact:['sensor.garage_cupra_born_kilometerstand'],id:/kilometerstand|odometer|mileage/,units:['km'],domains:['sensor']},
  rangeKm:{owner:'cupra',label:'Actieradius',exact:['sensor.garage_cupra_born_actieradius'],id:/actieradius|range/,units:['km'],domains:['sensor']},
  capacityKwh:{owner:'cupra',label:'Batterijcapaciteit',id:/capaciteit|capacity/,units:['kwh'],domains:['sensor']},
  availableKwh:{owner:'cupra',label:'Beschikbare batterij-energie',id:/beschikbare?_?(accu_?|batterij_?)?energie|available_?(battery_?)?energy|accu_?energie|batterij_?energie|energie_?in_?(de_?)?(accu|batterij)/,units:['kwh'],domains:['sensor']},
  chargedKwh:{owner:'cupra',label:'Geladen energie (sessie)',exact:['sensor.garage_cupra_born_geladen_energie'],id:/geladen_?energie|charged_?energy/,units:['kwh'],domains:['sensor']},
  climateKwh:{owner:'cupra',label:'Klimaatverbruik',exact:['sensor.garage_cupra_born_klimaatverbruik'],id:/klimaatverbruik|climate_?(usage|consumption)/,units:['kwh','w','kw'],domains:['sensor']},
  onboardKwh:{owner:'cupra',label:'Verbruik boordnet',exact:['sensor.garage_cupra_born_verbruik_boordnet'],id:/boordnet|onboard/,units:['kwh','w','kw'],domains:['sensor']},
  chargePowerKw:{owner:'cupra',label:'Laadvermogen (auto)',id:/laadvermogen|charg(e|ing)_?power/,units:['kw','w'],domains:['sensor']},
  remainingChargeTime:{owner:'cupra',label:'Resterende laadtijd',id:/resterende_?laadtijd|remaining_?(charg\w*_?)?time/,units:['min','h','s'],domains:['sensor']},
  chargeStatus:{owner:'cupra',label:'Laadstatus',id:/laadstatus|charging_?state|charge_?state|laadtoestand/,domains:['sensor']},
  chargeScenario:{owner:'cupra',label:'Laadscenario',id:/laadscenario|charge_?scenario/,domains:['sensor']},
  plugState:{owner:'cupra',label:'Stekkerstatus',id:/stekker|kabel|plug|connector|cable/,domains:['sensor','binary_sensor']},
  departureTimers:{owner:'cupra',label:'Vertrektimers',id:/vertrek|departure|timer|laadschema|charge_?schedule/,domains:['sensor','switch','binary_sensor','select','number']},
  lastContact:{owner:'cupra',label:'Laatste voertuigcontact',id:/laatste_?(voertuig_?)?(contact|update|verbinding|communicatie)|last_?(vehicle_?)?(contact|update|connection|seen|communication)/,classes:['timestamp'],iso:true,domains:['sensor']},
  portalFile:{owner:'cupra',label:'Aanmaak portaalbestand',id:/portal|portaal|aanmaak|file_?created|bestand/,classes:['timestamp'],iso:true,domains:['sensor']},
  receipt:{owner:'cupra',label:'Ontvangst door Home Assistant',id:/ontvangst|received|momentopname|snapshot|ingelezen/,classes:['timestamp'],iso:true,domains:['sensor']},
  alfenPowerW:{owner:'alfen',label:'Alfen laadvermogen',exact:['sensor.alfen_actief_vermogen_totaal'],id:/actief_?vermogen_?totaal|active_?power_?total/,units:['w','kw'],domains:['sensor']},
  alfenEnergyKwh:{owner:'alfen',label:'Alfen geleverde energie (teller)',exact:['sensor.alfen_geleverde_actieve_energie_totaal'],id:/geleverde_?actieve_?energie_?totaal|active_?energy_?delivered_?total/,units:['kwh','wh'],domains:['sensor']},
  alfenCurrentA:{owner:'alfen',label:'Alfen stroom L1',exact:['sensor.alfen_stroom_l1'],id:/stroom_?l1|current_?l1/,units:['a'],domains:['sensor']},
  alfenStatus:{owner:'alfen',label:'Alfen laadpaalstatus',id:/status|laadstatus|charging_?state/,domains:['sensor','binary_sensor']}
};
function discover(states){
  const out={mapping:{},roles:{},candidates:[],unmapped:[],notes:[]};
  const entries=Object.entries(states||{}).map(([id,s])=>({id,s,owner:ownerOf(lower(id)+' '+lower(s?.attributes?.friendly_name))})).filter(e=>e.owner);
  for(const [role,def] of Object.entries(ROLES)){
    const hits=[];
    for(const e of entries){
      if(e.owner!==def.owner)continue;
      const [domain,object]=e.id.split('.');if(def.domains&&!def.domains.includes(domain))continue;
      const exact=(def.exact||[]).includes(e.id),named=def.id&&(def.id.test(lower(object))||def.id.test(lower(e.s?.attributes?.friendly_name).replace(/\s+/g,'_')));
      if(!exact&&!named)continue;
      const unit=lower(e.s?.attributes?.unit_of_measurement),cls=lower(e.s?.attributes?.device_class),state=String(e.s?.state??'');
      const unitOk=!def.units||def.units.includes(unit),clsOk=!def.classes||def.classes.includes(cls)||(def.iso&&ISO.test(state));
      if(def.units&&!unitOk&&!exact)continue;                       // verkeerde eenheid: niet gekoppeld (bv. een percentage voor een kWh-rol)
      if(def.classes&&!clsOk&&!exact)continue;
      hits.push({entity:e.id,confidence:exact||(named&&unitOk&&(def.units||def.classes))?'hoog':'middel',reason:exact?'standaard-id van de Energiehuis-kaart':`naam, ${def.units?'eenheid ('+unit+')':def.classes?'tijdstempel':'domein'} komen overeen`,state:state.slice(0,40),unit,lastUpdated:e.s?.last_updated||null});
    }
    out.roles[role]={label:def.label,candidates:hits};
    if(!hits.length){out.unmapped.push(role);continue;}
    const rank=h=>(h.confidence==='hoog'?0:1);
    hits.sort((a,b)=>rank(a)-rank(b)||a.entity.length-b.entity.length);
    const top=hits.filter(h=>rank(h)===rank(hits[0]));
    if(top.length>1&&!(def.exact||[]).includes(top[0].entity)){out.unmapped.push(role);out.roles[role].ambiguous=true;out.notes.push(`${def.label}: ${top.length} even goede kandidaten (${top.slice(0,3).map(h=>h.entity).join(', ')}); kies er één in vehicle_entities_json.`);continue;}
    out.mapping[role]=hits[0].entity;out.roles[role].chosen=hits[0];
  }
  out.candidates=entries.map(e=>({entity:e.id,owner:e.owner,state:String(e.s?.state??'').slice(0,40),unit:e.s?.attributes?.unit_of_measurement||null,deviceClass:e.s?.attributes?.device_class||null,lastUpdated:e.s?.last_updated||null,role:Object.entries(out.mapping).find(([,v])=>v===e.id)?.[0]||null})).sort((a,b)=>a.entity.localeCompare(b.entity));
  return out;
}
// Handmatige koppeling (vehicle_entities_json) gaat altijd voor de automatische. Alleen bestaande entiteiten tellen; een ontbrekende wordt gemeld.
function effectiveMapping(auto,manual,states){
  const mapping={...auto.mapping},source={};const problems=[];
  for(const k of Object.keys(auto.mapping))source[k]='automatisch';
  for(const [k,id] of Object.entries(manual||{})){
    if(!id){delete mapping[k];delete source[k];continue;}
    if(!(states&&states[id]))problems.push(`${k}: ${id} bestaat niet in Home Assistant`);
    mapping[k]=id;source[k]='handmatig';
  }
  return {mapping,source,problems};
}
module.exports={discover,effectiveMapping,ROLES};
