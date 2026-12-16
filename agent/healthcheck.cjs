'use strict';
// Healthcheck voor systemd (timer): vraagt de lokale status-API (alleen loopback) en faalt bij een verouderde heartbeat of een foutstatus.
//   node healthcheck.cjs [poort=8765] [max-leeftijd-seconden=300]
const http=require('node:http');
const port=Number(process.argv[2]||8765),maxAge=Number(process.argv[3]||300)*1000;
if(!Number.isInteger(port)||port<1||port>65535||!Number.isFinite(maxAge)||maxAge<30000){console.error('ongeldige parameters');process.exit(2);}
const req=http.get({host:'127.0.0.1',port,path:'/status',timeout:5000,headers:{host:`127.0.0.1:${port}`}},res=>{
  let body='';res.on('data',c=>{if(body.length<1e6)body+=c;});
  res.on('end',()=>{
    try{
      const a=JSON.parse(body).agent||{},age=Date.now()-Date.parse(a.heartbeat||'');
      if(res.statusCode!==200)throw Error('HTTP '+res.statusCode);
      if(a.status==='error')throw Error('agent meldt een fout');
      if(!Number.isFinite(age)||age<-60000||age>maxAge)throw Error('heartbeat ontbreekt of is verouderd');
      console.log(`OK heartbeat ${Math.round(age/1000)} s oud`);process.exit(0);
    }catch(e){console.error('NIET OK: '+e.message);process.exit(1);}
  });
});
req.on('timeout',()=>{req.destroy();console.error('NIET OK: time-out');process.exit(1);});
req.on('error',e=>{console.error('NIET OK: '+e.message);process.exit(1);});
