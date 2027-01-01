'use strict';
// Maakt van metingen drie gescheiden lijsten: facts (gemeten), predictions (berekend uit historie) en advice (voorstel). Advies wordt nooit uitgevoerd: er is geen uitvoeringspad.
const {fresh}=require('./inventory.cjs');
const {trend,evening,anomaly,peak,MIN_TREND_DAYS}=require('./trends.cjs');
const {recurring}=require('./events.cjs');
const {localParts,dateKey}=require('../energy/time.cjs');
const HOUR=3600000,DAY=24*HOUR,finite=Number.isFinite;
// Grenzen uit het eerdere capaciteitsplan (geheugen 85 %, processor 80 %, schijf 70 %).
const LIMITS=Object.freeze({hostMemory:[85,95],cpu:[80,95],guestMemory:[90,97],swap:[50,80],storage:[70,85],diskFull:95,temperature:[60,70],wear:[80,95],ioWait:[20,40]});
const RANK={critical:0,warning:1,tip:2};
const nl=(v,d=0)=>finite(v)?v.toLocaleString('nl-NL',{maximumFractionDigits:d,minimumFractionDigits:0,useGrouping:true}):'onbekend';
const gib=mib=>finite(mib)?`${nl(mib/1024,1)} GB`:'onbekend';
const when=ms=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(ms));
const day=ms=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',day:'numeric',month:'long',year:'numeric'}).format(new Date(ms));
const level=(v,[warn,bad])=>!finite(v)?'unknown':v>=bad?'critical':v>=warn?'warning':'ok';
const MANUAL='Alleen na akkoord van de eigenaar, met de hand. De agent voert niets uit.';

function analyse({inventory,series={},memory,config,now=Date.now()}){
  const {host,guests,storages,disks}=inventory,facts=[],predictions=[],advice=[];
  const fact=(id,label,m,unit,lvl)=>{facts.push({id,label,value:m.value,unit,quality:m.quality,level:m.quality==='measured'?lvl:'unknown',source:m.entity,at:m.at});return id;};
  const predict=p=>{predictions.push(p);return p.id;};
  const advise=(id,severity,title,why,basedOn,proposal)=>advice.push({id,severity,title,why,basedOn,proposal:{...proposal,approval:MANUAL}});
  const total=host.memoryTotalMib,used=fresh(host.memoryUsed),free=finite(total)&&finite(used)?total-used:null,reserve=finite(total)?total*0.1:null;
  const hostKnown=host.online.quality==='measured'&&fresh(host.memory)!==null&&fresh(host.cpu)!==null;

  // 1. Feiten
  fact('host.online','Server bereikbaar',host.online,'',fresh(host.online)==='online'?'ok':'critical');
  fact('host.cpu','Processor',host.cpu,'%',level(fresh(host.cpu),LIMITS.cpu));
  fact('host.memory','Werkgeheugen',host.memory,'%',level(fresh(host.memory),LIMITS.hostMemory));
  if(host.swap.entity)fact('host.swap','Wisselgeheugen (swap)',host.swap,'%',level(fresh(host.swap),LIMITS.swap));
  fact('host.io','Wachten op schijf',host.ioWait,'%',level(fresh(host.ioWait),LIMITS.ioWait));
  fact('host.tasks','Mislukte taken (24 uur)',host.failedTasks,'',fresh(host.failedTasks)>0?'warning':'ok');
  for(const s of storages)fact(`storage.${s.name}`,`Opslag ${s.name}`,s.used,'%',level(fresh(s.used),LIMITS.storage));
  for(const d of disks){if(d.temperature.entity)fact(`disk.${d.name}.temperature`,`Temperatuur ${d.name}`,d.temperature,'°C',level(fresh(d.temperature),LIMITS.temperature));
    if(d.wear.entity)fact(`disk.${d.name}.wear`,`Slijtage ${d.name}`,d.wear,'%',level(fresh(d.wear),LIMITS.wear));}
  const running=guests.filter(g=>g.running),allocated=guests.every(g=>g.running!==null)&&running.every(g=>finite(g.memoryTotalMib))?running.reduce((a,g)=>a+g.memoryTotalMib,0):null;
  const over=finite(allocated)&&finite(total)?allocated/total*100:null;
  facts.push({id:'host.allocated',label:'Toegewezen geheugen aan draaiende VM’s',value:finite(over)?Math.round(over):null,unit:'%',quality:finite(over)?'measured':'unknown',level:!finite(over)?'unknown':over>100?'warning':'ok',source:'berekend uit de sensoren van de VM’s',at:host.memory.at});
  for(const g of guests){
    const lvl=g.running===null?'unknown':g.running===false&&g.expected==='on'?'critical':'ok';
    fact(`vm-${g.id}.status`,g.label,g.status,'',lvl);
    if(g.running){fact(`vm-${g.id}.memory`,`${g.label}: geheugen`,g.memory,'%','ok');fact(`vm-${g.id}.cpu`,`${g.label}: processor`,g.cpu,'%',level(fresh(g.cpu),LIMITS.cpu));
      if(g.disk.entity)fact(`vm-${g.id}.disk`,`${g.label}: schijf`,g.disk,'%',level(fresh(g.disk),[80,90]));}
  }

  // 2. Beschikbaarheid
  if(!inventory.present||!hostKnown)advise('source','critical','Servergegevens ontbreken of zijn verouderd',['De Proxmox-sensoren in Home Assistant geven geen verse waarde. Zonder die waarden beoordeelt de agent niets.'],['host.online'],
    {steps:['Open Instellingen → Apparaten & diensten → Proxmox VE Custom en lees de foutmelding.','Controleer of de Proxmox-server bereikbaar is.'],effect:'Weer zicht op de server.',risk:'Geen.',undo:'Niet nodig.'});
  for(const g of guests)if(g.running===false&&g.expected==='on')advise(`vm-${g.id}.down`,'critical',`${g.label} staat uit terwijl hij aan hoort te staan`,[`Status volgens Proxmox: ${fresh(g.status)}.`],[`vm-${g.id}.status`],
    {steps:['Bekijk in Proxmox bij deze VM het taaklogboek: is hij met opzet uitgezet?',`Zo niet, start hem met de hand (qm start ${g.id}).`],effect:'De VM is weer beschikbaar.',risk:'Laag; gebruikt weer het toegewezen geheugen.',undo:`qm shutdown ${g.id}`});

  // 3. Back-ups
  const lastBackup=Date.parse(fresh(host.backup.last)||''),limit=config.backupMaxAgeHours*HOUR;
  if(hostKnown){
    if(!finite(lastBackup))advise('backup.none','warning','Geen back-up gevonden',['Er is geen afgeronde back-uptaak zichtbaar, of de sensor “Last backup” staat uit.'],[],
      {steps:['Zet de sensoren “Last backup” en “Backup status” aan (installatieplan, stap 5).','Controleer in Proxmox onder Datacenter → Backup of er een taak is.'],effect:'Zekerheid over back-ups.',risk:'Geen.',undo:'Niet nodig.'});
    else if(fresh(host.backup.problem)===true)advise('backup.failed','critical','De laatste back-up is mislukt',[`Laatste back-uptaak: ${when(lastBackup)}, met resultaat “${String(host.backup.problem.attributes.status||'fout').slice(0,60)}”.`],[],
      {steps:['Open in Proxmox de mislukte taak (vzdump) en lees de laatste regels.','Herstel de oorzaak (vaak opslag vol) en start de back-up met de hand opnieuw.'],effect:'Weer een bruikbare herstelkopie.',risk:'Een back-up belast de schijf tijdelijk.',undo:'Niet nodig.'});
    else if(now-lastBackup>limit)advise('backup.old','warning','De laatste back-up is te oud',[`Laatste geslaagde back-up: ${when(lastBackup)}; ingestelde grens ${config.backupMaxAgeHours} uur.`],[],
      {steps:['Controleer in Proxmox onder Datacenter → Backup of de taak nog aan staat.'],effect:'Actuele herstelkopie.',risk:'Geen.',undo:'Niet nodig.'});
    // Alleen iets over een VM zeggen als hij eerder wél in een back-up zat: het taaklogboek noemt niet altijd welke VM's meededen.
    for(const g of guests){const b=memory.backups[g.id];if(b&&now-b.at>Math.max(limit,3*DAY)&&finite(lastBackup)&&lastBackup-b.at>2*DAY)advise(`backup.vm-${g.id}`,'warning',`${g.label} zat niet in de laatste back-ups`,[`Laatst gezien in een back-up op ${when(b.at)}.`],[],
      {steps:['Controleer in Proxmox of deze VM in de back-uptaak is aangevinkt.'],effect:'Deze VM is weer te herstellen.',risk:'Meer opslagruimte nodig.',undo:'Vinkje weghalen.'});}
  }

  // 4. Capaciteit van de server
  const memBusy=fresh(host.memory);
  if(finite(over)&&over>100){
    const idle=running.filter(g=>g.expected==='any'),pick=idle[0];
    advise('memory.overcommit',memBusy>=LIMITS.hostMemory[0]?'warning':'tip',`Er is meer geheugen uitgedeeld dan de server heeft (${nl(over)} %)`,
      [`Draaiende VM’s mogen samen ${gib(allocated)} gebruiken; de server heeft ${gib(total)}.`,`Nu in gebruik: ${gib(used)} (${nl(memBusy)} %). Dit gaat goed zolang niet alle VM’s tegelijk druk zijn.`],['host.allocated','host.memory'],
      pick?{steps:[`Zet ${pick.label} uit wanneer je er niet mee test (qm shutdown ${pick.id}).`],effect:`Maakt tot ${gib(pick.memoryTotalMib)} vrij en brengt de uitgifte op ${nl((allocated-pick.memoryTotalMib)/total*100)} %.`,risk:`${pick.label} is dan niet beschikbaar voor tests.`,undo:`qm start ${pick.id}`}
        :{steps:['Verlaag het geheugen van de VM met het laagste gebruik, of breid het servergeheugen uit.'],effect:'Minder kans op vastlopen.',risk:'Wijzigen vraagt een herstart van die VM.',undo:'Oude waarde terugzetten.'});
  }
  if(memBusy>=LIMITS.hostMemory[0])advise('memory.high',memBusy>=LIMITS.hostMemory[1]?'critical':'warning',`Het geheugen van de server is bijna vol (${nl(memBusy)} %)`,[`Nog ${gib(free)} vrij. Bij vol geheugen kan Proxmox een VM hard stoppen.`],['host.memory'],
    {steps:['Start nu geen extra VM of zware taak.',...guests.filter(g=>g.running&&g.expected==='any').map(g=>`Overweeg ${g.label} uit te zetten (qm shutdown ${g.id}).`)],effect:'Voorkomt dat Home Assistant of een agent uitvalt.',risk:'Geen bij wachten.',undo:'Niet nodig.'});
  if(level(fresh(host.swap),LIMITS.swap)!=='ok'&&fresh(host.swap)!==null)advise('memory.swap','warning',`De server gebruikt veel wisselgeheugen (${nl(fresh(host.swap))} %)`,['Dit wijst op een tekort aan werkgeheugen, nu of kort geleden.'],['host.swap'],
    {steps:['Kijk welke VM het meeste geheugen gebruikt en volg het geheugenadvies.'],effect:'Snellere server.',risk:'Geen.',undo:'Niet nodig.'});
  for(const s of storages){const v=fresh(s.used);if(finite(v)&&v>=LIMITS.storage[0])advise(`storage.${s.name}.high`,v>=LIMITS.diskFull?'critical':v>=LIMITS.storage[1]?'warning':'tip',`Opslag ${s.name} is ${nl(v)} % vol`,[v>=LIMITS.storage[1]?'Een volle opslag kan VM’s laten vastlopen.':'Boven 70 % is het tijd om opruimen of een grotere schijf te plannen.'],[`storage.${s.name}`],
    {steps:['Bekijk in Proxmox bij deze opslag wat de meeste ruimte inneemt: oude back-ups, ISO’s of schijven van ongebruikte VM’s.','Verwijder pas iets na controle dat het niet meer nodig is.'],effect:'Ruimte voor back-ups en groei.',risk:'Verwijderen is onomkeerbaar.',undo:'Geen; daarom eerst controleren.'});}
  for(const d of disks){const t=fresh(d.temperature),w=fresh(d.wear);
    if(fresh(d.problem)===true||w>=LIMITS.wear[0])advise(`disk.${d.name}.replace`,fresh(d.problem)===true||w>=LIMITS.wear[1]?'critical':'warning',`Schijf ${d.name} vraagt aandacht`,[fresh(d.problem)===true?'De schijf meldt zelf een probleem (SMART).':`Slijtage ${nl(w)} %.`],[`disk.${d.name}.wear`],
      {steps:['Controleer eerst of er een geslaagde back-up is.','Plan vervanging van de schijf.'],effect:'Voorkomt gegevensverlies.',risk:'Vervangen vraagt uitval van de server.',undo:'Niet van toepassing.'});
    if(t>=LIMITS.temperature[0])advise(`disk.${d.name}.hot`,t>=LIMITS.temperature[1]?'critical':'warning',`Schijf ${d.name} is warm (${nl(t)} °C)`,['Langdurig boven 60 °C verkort de levensduur.'],[`disk.${d.name}.temperature`],{steps:['Controleer luchtstroom en stof in de server.'],effect:'Langere levensduur.',risk:'Geen.',undo:'Niet nodig.'});}

  // 5. Voorspellingen
  const forecastFill=(id,label,rows,limitValue)=>{const t=trend(rows,limitValue);if(!t.available){predict({id,label,available:false,reason:t.reason});return null;}
    const text=t.daysToLimit===null?`Geen duidelijke stijging richting ${limitValue} %.`:`Bereikt ${limitValue} % rond ${day(now+t.daysToLimit*DAY)}${finite(t.earliest)&&finite(t.latest)?` (tussen ${nl(t.earliest)} en ${nl(t.latest)} dagen)`:''} als de groei zo doorgaat.`;
    predict({id,label,available:true,text,daysToLimit:t.daysToLimit,perWeek:Math.round(t.perDay*70)/10,basedOn:`${t.days} dagen historie`});return t;};
  for(const s of storages){const id=`forecast.storage.${s.name}`,t=forecastFill(id,`Groei opslag ${s.name}`,series[s.used.entity],90);
    if(t&&t.daysToLimit!==null&&t.daysToLimit<=60&&fresh(s.used)!==null&&fresh(s.used)<LIMITS.storage[1])advise(`storage.${s.name}.growth`,t.daysToLimit<=14?'warning':'tip',`Opslag ${s.name} raakt vol als de groei doorgaat`,[`Verwacht 90 % over ongeveer ${nl(t.daysToLimit)} dagen (${nl(t.perDay*7,1)} procentpunt per week).`],[`storage.${s.name}`,id],
      {steps:['Bepaal wat groeit: back-ups, een VM-schijf of losse bestanden.','Plan opruimen of uitbreiden vóór die datum.'],effect:'Geen verrassing met een volle schijf.',risk:'Geen.',undo:'Niet nodig.'});}
  forecastFill('forecast.memory','Groei geheugengebruik server',series[host.memory.entity],95);
  // Eén opslag, één tip: met een datum erbij is de algemene tip "boven 70 %" overbodig.
  for(const s of storages)if(advice.some(a=>a.id===`storage.${s.name}.growth`)){const i=advice.findIndex(a=>a.id===`storage.${s.name}.high`&&a.severity==='tip');if(i>=0)advice.splice(i,1);}
  const start=config.evening.startMs,hours=config.evening.hours,window=evening(series[host.memory.entity],start,hours),cpuWindow=evening(series[host.cpu.entity],start,hours);
  predict(window.available?{id:'forecast.evening.memory',label:`Geheugen server ${config.evening.start}`,available:true,text:`Normaal ${nl(window.typical)} %, op een drukke avond ${nl(window.busy)} %.`,typical:window.typical,busy:window.busy,basedOn:`${window.evenings} avonden`}
    :{id:'forecast.evening.memory',label:`Geheugen server ${config.evening.start}`,available:false,reason:window.reason});
  if(cpuWindow.available)predict({id:'forecast.evening.cpu',label:`Processor server ${config.evening.start}`,available:true,text:`Normaal ${nl(cpuWindow.typical)} %, op een drukke avond ${nl(cpuWindow.busy)} %.`,typical:cpuWindow.typical,busy:cpuWindow.busy,basedOn:`${cpuWindow.evenings} avonden`});
  for(const [id,label,m] of [['host.cpu','De processor van de server',host.cpu],['host.memory','Het geheugen van de server',host.memory],...running.map(g=>[`vm-${g.id}.cpu`,`De processor van ${g.label}`,g.cpu])]){
    const a=anomaly(series[m.entity],fresh(m),now);
    if(a)advise(`${id}.unusual`,'warning',`${label} is ongewoon druk`,[`Nu ${nl(a.value)} %, op dit uur normaal ${nl(a.usual)} % (${a.days} dagen vergeleken).`],[id],{steps:['Kijk of er een geplande taak, update of back-up loopt.','Blijft het zo, zoek dan in die VM welk proces het veroorzaakt.'],effect:'Een vastgelopen proces wordt vroeg gevonden.',risk:'Geen.',undo:'Niet nodig.'});}

  // 6. Verdeling tussen VM's (pas na minstens twee weken meten)
  const full=[];
  for(const g of running){
    const p=peak(series[g.memory.entity]),mb=g.memoryTotalMib;if(!p||p.days<MIN_TREND_DAYS||!finite(mb))continue;
    // De review-VM houdt altijd ruimte voor een volledige review, ook als die in de meetperiode weinig gebruikte.
    const work=g.id===config.reviewVm?peak(series[g.memory.entity],0.5).value/100*mb+config.reviewMemoryMib:0,needed=Math.max(1024,Math.ceil(Math.max(p.highest/100*mb*1.3,work)/512)*512),saves=Math.round(mb/512)*512-needed;
    const id=`share.vm-${g.id}`;
    if(p.highest<60&&saves>=512)advise(id,'tip',`${g.label} heeft waarschijnlijk te veel geheugen`,[`Hoogste gebruik in ${nl(p.hours/24)} dagen: ${nl(p.highest)} % van ${gib(mb)}.`],[`vm-${g.id}.memory`],
      {steps:['Controleer eerst binnen de VM met “free -m” of dit klopt.',`Verlaag het geheugen naar ${nl(needed)} MiB en herstart de VM op een rustig moment.`],effect:`Maakt ${nl(saves)} MiB vrij voor andere VM’s.`,risk:'Zware taken kunnen later alsnog meer vragen; de VM is kort weg.',undo:`Terug naar ${nl(Math.round(mb))} MiB en opnieuw starten.`});
    else if(p.value>=LIMITS.guestMemory[0])full.push({g,p});
  }
  // Proxmox meet een VM van buitenaf: tijdelijke bestanden (cache) tellen mee, dus een VM die al lang draait lijkt vanzelf vol. Daarom één tip om te controleren, nooit een waarschuwing.
  if(full.length)advise('memory.guests','tip',`Controleer één keer het geheugen van ${full.map(x=>`VM ${x.g.id}`).join(' en ')}`,[full.map(x=>`${x.g.label}: ${nl(Math.min(100,x.p.value))} % volgens Proxmox.`).join(' '),'Dat is van buitenaf gemeten en telt tijdelijke bestanden mee; het lijkt vaak vol zonder dat er iets mis is.'],full.map(x=>`vm-${x.g.id}.memory`),
    {steps:['Kijk binnen de VM met “free -m” naar de kolom “available”. Voor Home Assistant: Instellingen → Systeem → Hardware.','Is er minder dan ongeveer 10 % beschikbaar, geef de VM dan meer geheugen als de server dat toelaat.','Is er genoeg, zet dan “memory.guests” bij de genegeerde adviezen van de app.'],effect:'Zekerheid of een VM echt krap zit. Is er in de VM minder dan ongeveer 10 % “available” geheugen, dan is er wel meer geheugen nodig.',risk:'Controleren heeft geen risico.',undo:'Niet nodig.'});
  const cpuPeak=peak(series[host.cpu.entity]);
  if(cpuPeak&&cpuPeak.value>=LIMITS.cpu[0])advise('cpu.high','warning','De processor is regelmatig vol',[`5 % van de uren zit boven ${nl(cpuPeak.value)} %.`],['host.cpu'],{steps:['Verplaats zware taken naar verschillende tijden.'],effect:'Rustiger server.',risk:'Geen.',undo:'Niet nodig.'});

  // 7. Terugkerende storingen
  const repeats=recurring(memory.events,now);
  for(const r of repeats){const what={restart:'is steeds opnieuw gestart',down:'valt steeds uit',task:'mislukt steeds'}[r.kind];
    advise(`repeat.${r.kind}.${r.subject}`,'warning',`${r.label} ${what} (${r.count}× in ${r.days} dagen)`,[`Laatste keer: ${when(r.last)}.`,...(r.sameHour===null?[]:[`Telkens rond ${r.sameHour}:00 uur; dat wijst op een geplande taak.`]),...(r.detail?[`Laatste melding: “${r.detail}”.`]:[])],[],
      {steps:['Open in Proxmox het taaklogboek rond dat tijdstip.','Laat de oorzaak onderzoeken voordat er iets opnieuw wordt gestart.'],effect:'De oorzaak wordt opgelost in plaats van het gevolg.',risk:'Geen.',undo:'Niet nodig.'});}

  const reviewWindow=evening(series[guests.find(g=>g.id===config.reviewVm)?.memory.entity],start,hours);
  const capacity=capacityCheck({inventory,window,reviewWindow,config,free,reserve,total,hostKnown,over});
  const shown=advice.filter(a=>!config.ignoredAdvice.includes(a.id)).sort((a,b)=>RANK[a.severity]-RANK[b.severity]);
  const verdict=!hostKnown?'unknown':shown.some(a=>a.severity==='critical')?'action':shown.some(a=>a.severity==='warning')?'attention':'ok';
  return {verdict,facts,predictions,advice:shown,ignored:advice.filter(a=>config.ignoredAdvice.includes(a.id)).map(a=>a.id),recurring:repeats,capacity};
}

// Is er ruimte voor werk? Adviserend: deze uitkomst start, stopt of blokkeert niets.
// Voorzichtig rekenen: het werk komt met zijn volle grens bovenop het bestaande gebruik, en "ja" mag alleen als ook alle draaiende VM's tegelijk naar hun maximum kunnen groeien.
function capacityCheck({inventory,window,reviewWindow,config,free,reserve,total,hostKnown,over}){
  const vm=id=>inventory.guests.find(g=>g.id===id),starter=vm(config.starterVm),reviewer=vm(config.reviewVm);
  const off=(g,id,what)=>g?.running===false?{verdict:'no',reason:`${g.label} staat uit; ${what}.`}:g?.running!==true||!hostKnown?{verdict:'unknown',reason:`Status van VM ${id} is onbekend.`}:null;
  const cloudBuild=off(starter,config.starterVm,'daar start de avondrun')||{verdict:'yes',reason:'Bouwen gebeurt in de cloud; deze server hoeft de opdracht alleen te starten.'};
  // promised = deel van het servergeheugen dat na dit werk aan draaiende VM's is toegezegd (in %).
  const job=(need,mib,promised,limits=[])=>{
    if(!finite(mib)||!finite(reserve))return {verdict:'unknown',reason:'Geen verse geheugenmeting.'};
    const size=`${gib(mib)} vrij, tot ${gib(need)} nodig`;
    if(mib<need)return {verdict:'no',reason:`Past niet zeker: ${size}.`};
    const doubts=[...(mib-need<reserve?['er blijft minder dan 10 % over']:[]),...(!finite(promised)?['niet van elke VM is bekend hoeveel geheugen hij mag gebruiken']:promised>100?[`als alle VM’s tegelijk groeien is er te weinig (${nl(promised)} % uitgedeeld)`]:[]),...limits];
    return doubts.length?{verdict:'tight',reason:`Past nu, maar krap (${size}): ${doubts.join('; ')}.`}:{verdict:'yes',reason:`Past: ${size}.`};
  };
  const room=reviewer&&finite(reviewer.memoryTotalMib)&&fresh(reviewer.memoryUsed)!==null?reviewer.memoryTotalMib-fresh(reviewer.memoryUsed):null;
  const review=(mib,inside,limits=[])=>off(reviewer,config.reviewVm,'daar draait de review')||job(config.reviewMemoryMib,mib,over,[...(finite(inside)&&inside>=config.reviewMemoryMib?[]:[`binnen ${reviewer.label} is mogelijk te weinig geheugen vrij (cache telt mee)`]),...limits]);
  // Avond: de krapste van nu en een drukke avond. Of het gewone avondwerk al in de historie zit is niet te bewijzen; daarom telt de review er altijd bij. Dat kan te streng zijn, maar niet te gunstig.
  const least=(...v)=>v.every(finite)?Math.min(...v):null,known=window.available&&finite(total),eveningFree=known?least(free,total*(1-window.busy/100)):free;
  const eveningRoom=reviewWindow.available&&finite(reviewer?.memoryTotalMib)?least(room,reviewer.memoryTotalMib*(1-reviewWindow.busy/100)):room;
  const predicted=known&&finite(free)&&eveningFree<free,spare=inventory.guests.filter(g=>g.running===false&&g.expected==='any');
  const eveningNote=(!finite(free)?'Geen verse meting van de server.':known?`Rekent met de krapste stand: nu of een drukke avond (${window.evenings} avonden).`:`Nog geen voorspelling: ${window.reason||'geen meting'}.`)+(spare.length&&finite(free)?` Geldt zolang ${spare.map(g=>g.label).join(' en ')} uit blijft.`:'');
  const extraOver=finite(over)&&finite(total)?over+config.extraVmMib/total*100:null;
  const last=Date.parse(fresh(inventory.host.backup.last)||''),lp=finite(last)?localParts(last):null,[h,m]=config.evening.start.split(':').map(Number);
  const clash=lp?(((lp.hour*60+lp.minute)-(h*60+m)+1440)%1440)<config.evening.hours*60:false;
  return {now:{cloudBuild,review:review(free,room),extraVm:{...job(config.extraVmMib,free,extraOver),assumedMib:config.extraVmMib}},
    evening:{start:config.evening.start,at:new Date(config.evening.startMs).toISOString(),basis:predicted?'predicted':'measured',note:eveningNote,cloudBuild,review:review(eveningFree,eveningRoom,known?[]:['er zijn nog te weinig avonden gemeten']),
      backupNote:inventory.host.backup.running.value===true&&inventory.host.backup.running.quality==='measured'?'Er loopt nu een back-up.':clash?'De laatste back-up eindigde binnen het avondvenster; ze kunnen elkaar vertragen.':null},
    freeMib:finite(free)?Math.round(free):null,reserveMib:finite(reserve)?Math.round(reserve):null,allocatedPercent:finite(over)?Math.round(over):null,advisoryOnly:true};
}
module.exports={analyse,capacityCheck,LIMITS};
