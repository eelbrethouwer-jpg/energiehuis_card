'use strict';
// Lokale kalender (Europe/Amsterdam), onafhankelijk van de tijdzone van de host. Dagen duren 23, 24 of 25 uur.
const ZONE='Europe/Amsterdam';
const formatter=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'});
function localParts(ms){return Object.fromEntries(formatter.formatToParts(new Date(ms)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));}
const pad=n=>String(n).padStart(2,'0');
function dateKey(ms){const p=localParts(ms);return `${p.year}-${pad(p.month)}-${pad(p.day)}`;}
function offsetAt(ms){const p=localParts(ms);return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)-Math.floor(ms/60000)*60000;}
// Bij de dubbele uur (herfst) de eerste keer; bij het ontbrekende uur (lente) schuift de tijd een uur door.
// Alle momenten waarop de klok deze tijd toont: twee bij de dubbele uur, anders één (verschoven bij het ontbrekende uur).
function occurrences(year,month,day,hour,minute){
  const wall=Date.UTC(year,month-1,day,hour,minute);
  const offsets=[offsetAt(wall-86400000),offsetAt(wall+86400000)];
  const matches=[...new Set(offsets.map(o=>wall-o).filter(t=>offsetAt(t)===wall-t))].sort((a,b)=>a-b);
  return matches.length?matches:[wall-Math.min(...offsets)];
}
function zonedToUtc(year,month,day,hour,minute){return occurrences(year,month,day,hour,minute)[0];}
// Eerstvolgende moment na `now` waarop de lokale klok HH:MM aangeeft.
function nextLocalTime(now,clockText){
  const match=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(clockText||'');
  if(!match)throw Error('Time must be HH:MM');
  const p=localParts(now);
  for(let add=0;add<3;add++){
    const d=new Date(Date.UTC(p.year,p.month-1,p.day+add));
    // Vertrek is de eerstvolgende keer dat de klok dit toont, dus ook de tweede 02:30 in de herfstnacht.
    const t=occurrences(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),Number(match[1]),Number(match[2])).find(x=>x>now);
    if(t!==undefined)return t;
  }
  throw Error('No next local time');
}
module.exports={ZONE,localParts,dateKey,zonedToUtc,nextLocalTime};
