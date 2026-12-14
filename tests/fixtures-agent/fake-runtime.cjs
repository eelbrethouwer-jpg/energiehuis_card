'use strict';
// Testfixture: doet alsof het docker/podman is. 'leaky' voert alles gewoon op de host uit (geen isolatie),
// 'sealed' simuleert een dichte worker, 'hang' blijft hangen, 'exit1' geeft een goed rapport met foutcode,
// 'slow' geeft het rapport en blijft hangen, 'rmfail' kan niet opruimen. Dit is geen bewijs van echte isolatie.
const fs=require('node:fs');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const [mode,log,command,...args]=process.argv.slice(2);
fs.appendFileSync(log,JSON.stringify([command,...args])+'\n');
if(mode==='rmfail'&&command==='rm')process.exit(1);
if(mode==='rmfail'&&command==='ps'&&args.some(a=>a.startsWith('name=')))console.log('abcdef123456');
if(command!=='run')process.exit(0);
const inner=args.slice(args.indexOf('tar -xf - && exec "$@"')+2);
let bytes=0;
process.stdin.on('data',d=>bytes+=d.length);
process.stdin.on('end',()=>{
  fs.appendFileSync(log,JSON.stringify(['stdin',bytes])+'\n');
  if(mode==='hang')return setInterval(()=>{},1000);
  if(['sealed','exit1','slow','rmfail','strings','busy'].includes(mode)){
    if(inner[2]?.includes('EHPROBE'))console.log('EHPROBE '+JSON.stringify({proof:crypto.createHash('sha256').update(inner[4]).digest('hex'),hostSecretRead:false,dropped:false,credential:false,interfaces:0,uid:1000,rootWritable:false,memoryLimit:2147483648,pidsLimit:mode==='strings'?'512':512,connected:false}));
    else{console.log('gesimuleerde worker');if(mode==='busy')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1500);}
    if(mode==='exit1')process.exitCode=1;
    if(mode==='slow')setInterval(()=>{},1000);
    return;
  }
  const result=spawnSync(process.execPath,inner.slice(1),{encoding:'utf8'});
  process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');process.exit(result.status??1);
});
