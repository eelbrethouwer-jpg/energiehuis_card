'use strict';
// Bouwt de inhoud van het betakanaal (branch `beta-apps`): alleen repository.yaml (naam "Energiehuis Beta apps"), een README en energy_agent_beta_app/.
// De Home Assistant Supervisor behandelt ELK bestand config.(yaml|yml|json) in de repository als een app; daarom mag er in het kanaal precies één zijn.
// Gebruik: node scripts/build-beta-channel.cjs <doelmap>      (de doelmap moet leeg zijn of niet bestaan)
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'');
if(!process.argv[2])throw Error('Gebruik: node scripts/build-beta-channel.cjs <doelmap>');
if(fs.existsSync(out)&&fs.readdirSync(out).length)throw Error('doelmap is niet leeg');
const copy=(from,to)=>{fs.mkdirSync(path.dirname(to),{recursive:true});fs.cpSync(from,to,{recursive:true});};
copy(path.join(root,'beta_channel','repository.yaml'),path.join(out,'repository.yaml'));
copy(path.join(root,'beta_channel','README.md'),path.join(out,'README.md'));
copy(path.join(root,'energy_agent_beta_app'),path.join(out,'energy_agent_beta_app'));
// Zelfde selectie als de Supervisor: **/config.* met suffix .yaml/.yml/.json, zonder paden met een punt-map of rootfs.
const found=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);
  if(e.isDirectory()){if(!e.name.startsWith('.')&&e.name!=='rootfs')walk(p);}else if(/^config\..*/.test(e.name)&&['.yaml','.yml','.json'].includes(path.extname(e.name)))found.push(path.relative(out,p));}})(out);
if(found.length!==1||found[0]!==path.join('energy_agent_beta_app','config.yaml'))throw Error('het betakanaal moet precies één app-config bevatten, gevonden: '+JSON.stringify(found));
console.log('Betakanaal gebouwd in '+out+' (1 app: energy_agent_beta)');
