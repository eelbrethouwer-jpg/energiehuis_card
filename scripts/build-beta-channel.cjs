'use strict';
// Bouwt de inhoud van het betakanaal (branch `beta-apps`): alleen repository.yaml (naam "Energiehuis Beta apps"), een README en de apps uit APPS.
// De Home Assistant Supervisor behandelt ELK bestand config.(yaml|yml|json) in de repository als een app; daarom mag het kanaal precies die ene config per app uit APPS bevatten.
// Gebruik: node scripts/build-beta-channel.cjs <doelmap>      (de doelmap moet leeg zijn of niet bestaan)
const fs=require('node:fs'),path=require('node:path');
const APPS=['energy_agent_beta_app','infrastructure_agent_app'];
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'');
if(!process.argv[2])throw Error('Gebruik: node scripts/build-beta-channel.cjs <doelmap>');
if(fs.existsSync(out)&&fs.readdirSync(out).length)throw Error('doelmap is niet leeg');
const copy=(from,to)=>{fs.mkdirSync(path.dirname(to),{recursive:true});fs.cpSync(from,to,{recursive:true});};
copy(path.join(root,'beta_channel','repository.yaml'),path.join(out,'repository.yaml'));
copy(path.join(root,'beta_channel','README.md'),path.join(out,'README.md'));
for(const app of APPS)copy(path.join(root,app),path.join(out,app));
// Zelfde selectie als de Supervisor: **/config.* met suffix .yaml/.yml/.json, zonder paden met een punt-map of rootfs.
const found=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);
  if(e.isDirectory()){if(!e.name.startsWith('.')&&e.name!=='rootfs')walk(p);}else if(/^config\..*/.test(e.name)&&['.yaml','.yml','.json'].includes(path.extname(e.name)))found.push(path.relative(out,p));}})(out);
const wanted=APPS.map(a=>path.join(a,'config.yaml'));
if(JSON.stringify(found.sort())!==JSON.stringify(wanted.sort()))throw Error('het betakanaal moet precies '+JSON.stringify(wanted)+' bevatten, gevonden: '+JSON.stringify(found));
console.log('Betakanaal gebouwd in '+out+' ('+APPS.length+' apps: '+APPS.join(', ')+')');
