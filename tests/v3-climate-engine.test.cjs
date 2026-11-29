'use strict';
// Klimaatmotor: zuivere rekenfuncties (nog niet in de bundel).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const E=require('../src/engines/climate-engine.cjs');
const H=E.EH_CL_HOUR_MS,T0=Date.UTC(2026,10,28,0,0),close=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,a+' ≉ '+b);

test('type sensor: teller, dagwaarde en onbekend',()=>{
 const counter=[{t:T0,v:100},{t:T0+H,v:101},{t:T0+2*H,v:103},{t:T0+3*H,v:103.5}];
 assert.equal(E.ehClDetectKind(counter),'counter');
 const daily=[{t:T0,v:0},{t:T0+10*H,v:5},{t:T0+20*H,v:9},{t:T0+24*H,v:0},{t:T0+34*H,v:4},{t:T0+44*H,v:8}];
 assert.equal(E.ehClDetectKind(daily),'daily');
 assert.equal(E.ehClDetectKind([{t:T0,v:1},{t:T0+H,v:2}]),'unknown','te weinig punten');
 assert.equal(E.ehClDetectKind([{t:T0,v:5},{t:T0+H,v:5},{t:T0+2*H,v:5}]),'unknown','geen verandering');
 assert.equal(E.ehClDetectKind([{t:T0,v:50},{t:T0+H,v:20},{t:T0+2*H,v:60},{t:T0+3*H,v:10}]),'unknown','dalingen zonder reset naar nul');
});

test('verbruik in een venster: teller, reset en onbekend zonder twee punten',()=>{
 const counter=[{t:T0,v:100},{t:T0+H,v:101},{t:T0+2*H,v:103},{t:T0+3*H,v:103.5}];
 close(E.ehClUsage(counter,T0,T0+4*H).value,3.5);
 close(E.ehClUsage(counter,T0+H,T0+4*H).value,2.5);
 const reset=[{t:T0,v:8},{t:T0+H,v:9},{t:T0+2*H,v:0.5},{t:T0+3*H,v:1.5}];
 const u=E.ehClUsage(reset,T0,T0+4*H);close(u.value,2.5);assert.equal(u.resets,1);
 assert.equal(E.ehClUsage([{t:T0,v:1}],T0,T0+H),null);
 assert.equal(E.ehClUsage([],T0,T0+H),null);
 assert.equal(E.ehClUsage([{t:T0,v:'unknown'},{t:T0+H,v:'x'}],T0,T0+2*H),null);
});

test('verbruik per dag: dagen zonder metingen blijven onbekend',()=>{
 const pts=[{t:T0+H,v:10},{t:T0+20*H,v:14},{t:T0+30*H,v:15}];
 const days=E.ehClDaily(pts,[T0,T0+24*H,T0+48*H]);
 close(days[0].value,4);assert.ok(days[1].value!==null&&days[1].value>=0);
 assert.equal(days[2].value,null);
});

test('rendement: delivered gedeeld door consumed, onbekend bij weinig verbruik',()=>{
 close(E.ehClCop(9,3),3);
 assert.equal(E.ehClCop(5,0),null);assert.equal(E.ehClCop(5,0.05),null);assert.equal(E.ehClCop('unknown',2),null);assert.equal(E.ehClCop(-1,2),null);
});

test('gradendagen: onbekende dagen tellen niet mee en worden geteld',()=>{
 const g=E.ehClDegreeDays([10,'unknown',20,18,0],18);
 assert.equal(g.value,8+0+0+18);assert.equal(g.known,4);assert.equal(g.unknown,1);
 assert.deepEqual(E.ehClDegreeDays([],18),{value:0,known:0,unknown:0});
});

test('draaitijd per toestand; tijd vóór de eerste bekende toestand is onbekend',()=>{
 const ev=[{t:T0+2*H,state:'heating'},{t:T0+5*H,state:'idle'},{t:T0+8*H,state:'cooling'},{t:T0+9*H,state:'unavailable'}];
 const r=E.ehClRuntime(ev,T0,T0+12*H);
 close(r.hours.heating,3);close(r.hours.idle,3);close(r.hours.cooling,1);
 close(r.unknownHours,12-7);
});

test('temperatuursnelheid: helling in graden per uur',()=>{
 const pts=Array.from({length:6},(_,i)=>({t:T0+i*H/2,v:18+i*0.5}));
 close(E.ehClTempRate(pts).perHour,1);
 assert.equal(E.ehClTempRate([{t:T0,v:1},{t:T0+H,v:2}]),null);
 close(E.ehClTempRate(Array.from({length:5},(_,i)=>({t:T0+i*H,v:21-i*0.3}))).perHour,-0.3);
});

test('energiehandtekening: helling, basis, r² en afwijkende dag',()=>{
 const days=[];for(let i=0;i<10;i++)days.push({t:i,degreeDays:i,energy:5+2*i+(i===7?30:0)});
 const s=E.ehClSignature(days);
 assert.ok(s.r2>0.3);assert.ok(s.slope>2);assert.deepEqual(s.outliers,[7]);
 const clean=[];for(let i=0;i<8;i++)clean.push({t:i,degreeDays:i,energy:5+2*i});
 const c=E.ehClSignature(clean);close(c.slope,2);close(c.intercept,5);close(c.r2,1);assert.deepEqual(c.outliers,[]);
 assert.equal(E.ehClSignature(clean.slice(0,4)),null,'minder dan 5 dagen');
 assert.equal(E.ehClSignature(Array.from({length:6},(_,i)=>({t:i,degreeDays:3,energy:i}))),null,'geen spreiding');
});

test('verwarmen en koelen tegelijk: overlap in uren',()=>{
 const heat=[{t:T0,state:'idle'},{t:T0+2*H,state:'heating'},{t:T0+6*H,state:'idle'}];
 const cool=[{t:T0,state:'idle'},{t:T0+4*H,state:'cooling'},{t:T0+8*H,state:'idle'}];
 close(E.ehClOverlapHours(heat,cool,T0,T0+12*H),2);
 close(E.ehClOverlapHours([],cool,T0,T0+12*H),0);
});

test('motor is zuiver: geen HA, DOM, opslag of netwerk',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','engines','climate-engine.cjs'),'utf8');
 assert.doesNotMatch(src,/\bdocument\b|\bwindow\b|localStorage|fetch\(|callWS|callService|hass/);
});
