'use strict';
// Start van de Energiehuis Energy Agent BETA: de bestaande, ongewijzigde EnergyAgent (alleen lezen) plus de voorspellende laag. Gebruik: node beta-run.cjs <runtime-config.json>
const fs=require('node:fs'),path=require('node:path');
const {validateConfig,JsonStore,acquireLock,HomeAssistantReader,EnergyAgent}=require('../lib.cjs');
const {BetaPredictive,VERSION}=require('./beta-predictive.cjs');
const {createBetaServer}=require('./beta-server.cjs');
const {StatsSocket,wsUrl}=require('./ha-ws-readonly.cjs');
const {fetchWeather,fetchClimate}=require('./weather-client.cjs');
const {writeYearSnapshot,YEAR_SNAPSHOT_PATH,writeAdviceSnapshot,ADVICE_SNAPSHOT_PATH,writePriceSnapshot,PRICE_SNAPSHOT_PATH,writeFloorSnapshot,FLOOR_SNAPSHOT_PATH,writeBoilerSnapshot,BOILER_SNAPSHOT_PATH,writeStandbySnapshot,STANDBY_SNAPSHOT_PATH}=require('./year-export.cjs');
const OPEN_CHECKS=[
  'Voertuigmeetdefinities (SoC, capaciteit, beschikbare energie) zijn onbewezen: zonder bewijs gebruikt de Beta alleen de handmatig opgegeven laadenergie.',
  'De prijsverwachting toetst dagelijks drie methoden op eigen historie (profiel, prijsniveau, wind en zon) en gebruikt een uitgebreidere methode alleen als die aantoonbaar beter is. De werking met de echte sensoren is nog niet beoordeeld.',
  'Wachten wordt alleen geadviseerd; de herbeoordeling vindt plaats bij het openen van deze pagina of bij de volgende periodieke berekening.',
  'Kostenprognose, besparing en leren zijn schattingen op uur- en kwartiermetingen en zijn geen bewezen besparing.',
  'Jaarbudget: het maanddoel is een gemiddelde (jaarbudget/12). Zonder 12 verschillende volledige kalendermaanden of een opgegeven profiel is de seizoensverdeling gelijkmatig en dus geen werkelijk patroon; voorschotten en werkelijke kosten blijven gescheiden.',
  'Alle vijf R2-reviewbevindingen blijven open voor technische beoordeling en praktijkacceptatie (zie docs/predictive-intelligence/OPEN-PUNTEN-BETA.md).'];
const [configPath='beta-config.json']=process.argv.slice(2);
try{
  const file=path.resolve(configPath),config=validateConfig(JSON.parse(fs.readFileSync(file,'utf8')));
  const dir=path.dirname(file);config.stateFile=path.resolve(dir,config.stateFile||'beta-agent-state.json');
  const store=new JsonStore(config.stateFile);store.loadOrRecover();
  const releaseLock=acquireLock(config.stateFile);
  const agent=new EnergyAgent({config,store,reader:new HomeAssistantReader(config.homeAssistantUrl,process.env.HA_TOKEN)});
  const beta=new BetaPredictive({dir,config,history:agent.history});
  let cached={schema:'energy-agent-beta/1',version:VERSION,readOnly:true,snapshot:null,decisions:[],learning:{evaluatedDecisions:0,note:'Nog geen berekening.'},errors:[],openChecks:OPEN_CHECKS};
  const advice=()=>beta.advice(store.data.decisions,store.data.latest);
  // Optioneel: adviezen voor een HA-sensor (alleen een bestand in de gedeelde map), elke berekening ververst zodat verlopen adviezen verdwijnen.
  const publishAdvice=()=>{if(config.publishAdviceSnapshot!==true)return;try{writeAdviceSnapshot(advice(),ADVICE_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: adviezen konden niet naar het gedeelde bestand');}};
  // Optioneel: verwachte uurprijzen voor een HA-sensor. Alleen na een geslaagde berekening; bij een storing veroudert het bestand.
  const publishPrices=()=>{if(config.publishPriceSnapshot!==true)return;try{writePriceSnapshot(cached,PRICE_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: prijsverwachting kon niet naar het gedeelde bestand');}};
  // Optioneel: vloerverwarming voor HA-sensoren. Elke berekening opnieuw, zodat vandaag en gisteren na middernacht kloppen.
  const publishFloor=()=>{if(config.publishFloorSnapshot!==true)return;try{writeFloorSnapshot(beta.floorView(),FLOOR_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: vloerverwarming kon niet naar het gedeelde bestand');}};
  // Optioneel: cv-ketel en aantal douches voor HA-sensoren, op dezelfde manier.
  const publishBoiler=()=>{if(config.publishBoilerSnapshot!==true)return;try{writeBoilerSnapshot(beta.boilerView(),BOILER_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: cv-ketel kon niet naar het gedeelde bestand');}};
  // Optioneel: sluipverbruik voor een HA-sensor, op dezelfde manier.
  const publishStandby=()=>{if(config.publishStandbySnapshot!==true)return;try{writeStandbySnapshot(store.data.latest,STANDBY_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: sluipverbruik kon niet naar het gedeelde bestand');}};
  const tick=async()=>{try{const states=await agent.reader.states();cached={...beta.tick(states,store.data.latest),openChecks:OPEN_CHECKS};publishPrices();}catch(error){cached={...cached,errors:[String(error.message||error)]};console.error('Energy Agent Beta:',String(error.message||error));}publishAdvice();publishFloor();publishBoiler();publishStandby();};
  // Historie-import (alleen lezen): eerst kort na de start, daarna dagelijks. Een fout blokkeert niets en wordt in Beheer getoond.
  let importing=false;
  const runImport=async()=>{if(importing||config.predictive?.importHistory===false)return;importing=true;let sock=null;
    try{sock=await new StatsSocket({url:wsUrl(config.homeAssistantUrl),token:process.env.HA_TOKEN}).connect();await beta.runImport(sock);}
    catch(error){beta.state.imports={...(beta.state.imports||{}),at:new Date().toISOString(),errors:[String(error.message||error)],months:beta.state.imports?.months||{}};console.error('Energy Agent Beta import:',String(error.message||error));}
    finally{try{sock?.close();}catch{}importing=false;}};
  // Openbare weersverwachting (wind en zon): bij de start en elke zes uur. Lukt het niet, dan blijft de prijsverwachting zonder weer werken.
  let weatherBusy=false;
  const runWeather=async()=>{if(weatherBusy||config.weatherForecast===false)return;weatherBusy=true;
    try{beta.setWeather(await fetchWeather());}
    catch(error){beta.weatherError=String(error.message||error);console.error('Energy Agent Beta weer:',beta.weatherError);}
    try{beta.setClimate(await fetchClimate());}        // los van de verwachting: een storing raakt alleen de vergelijking met vorig jaar
    catch(error){beta.climateError=String(error.message||error);console.error('Energy Agent Beta buitentemperatuur:',beta.climateError);}
    finally{weatherBusy=false;}};
  setTimeout(runWeather,Number(config.predictive?.firstWeatherMs)||5000);const weatherTimer=setInterval(runWeather,6*3600e3);
  // Vergelijking met vorig jaar: kort na de start en daarna elk uur (alleen lezen).
  let comparing=false;
  // Optioneel: kleine momentopname voor een HA-sensor (alleen een bestand in de gedeelde map; geen token, geen ruwe metingen).
  const publishYear=()=>{if(config.publishYearSnapshot!==true)return;try{writeYearSnapshot(beta.yearCmp,YEAR_SNAPSHOT_PATH);}catch{console.error('Energy Agent Beta: jaarvergelijking kon niet naar het kaartbestand');}};
  const runYear=async()=>{if(comparing||config.predictive?.importHistory===false)return;comparing=true;let sock=null;
    try{sock=await new StatsSocket({url:wsUrl(config.homeAssistantUrl),token:process.env.HA_TOKEN}).connect();await beta.refreshYearComparison(sock);await beta.refreshFloor(sock);await beta.refreshBoiler(sock,agent.reader);publishYear();publishAdvice();publishFloor();publishBoiler();publishStandby();}
    catch(error){console.error('Energy Agent Beta vergelijking:',String(error.message||error));}
    finally{try{sock?.close();}catch{}comparing=false;}};
  setTimeout(runYear,(Number(config.predictive?.firstImportMs)||45000)+20000);const yearTimer=setInterval(runYear,3600e3);
  setTimeout(runImport,Number(config.predictive?.firstImportMs)||45000);const importTimer=setInterval(runImport,24*3600e3);
  agent.start();
  const interval=Math.max(1,Math.min(60,Number(config.predictive?.intervalMinutes)||5))*60000,timer=setInterval(tick,interval);setTimeout(tick,Number(config.predictive?.firstTickMs)||15000);
  const server=createBetaServer({store,getBeta:()=>({...cached,...advice(),floorHeating:beta.floorView(),boiler:beta.boilerView()}),port:config.statusPort,host:config.statusHost||'127.0.0.1',allowedPeer:config.statusAllowedPeer||null,agent});
  server.on('error',e=>{console.error('Energy Agent Beta status server:',e.message);agent.stop();releaseLock();process.exitCode=1;});
  for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{clearInterval(timer);clearInterval(importTimer);clearInterval(yearTimer);clearInterval(weatherTimer);agent.stop();server.close();releaseLock();process.exit(0);});
  process.stdout.write(`Energy Agent Beta ${VERSION} gestart (alleen lezen).\n`);
}catch(error){console.error(error.message);process.exitCode=1;}
