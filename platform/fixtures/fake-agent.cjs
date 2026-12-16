'use strict';
// FICTIEVE agent voor tests: stuurt een hartslag en doet verder niets. Geen echte gegevens, geen connectors.
const interval=Number(process.env.FAKE_BEAT_MS||100);
const beat=()=>process.send&&process.send({type:'heartbeat',lastAnalysis:new Date().toISOString()});
beat();setInterval(beat,interval);
process.on('SIGTERM',()=>process.exit(0));
