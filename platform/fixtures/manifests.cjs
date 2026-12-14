'use strict';
// Fictieve manifesten voor tests en de lokale Control Center-demo. Alles is testdata (source: fixture).
const base={coreVersion:'1.0.0',level:3,effects:['read','local_write','propose'],connectors:['fixture'],schedule:{intervalSec:900},source:'fixture'};
module.exports={
  demoOnline:{...base,id:'demo-online',name:'Demo-agent (testdata)',version:'0.0.1',entry:'fixtures/fake-agent.cjs'},
  demoCrash:{...base,id:'demo-crash',name:'Demo-crashagent (testdata)',version:'0.0.1',entry:'fixtures/crash-agent.cjs'},
  // Fictieve agents die elk een wachtstatus tonen. Bewust GEEN productienamen: dit zijn testdata, nooit de echte agents.
  demoReview:{...base,id:'demo-review',name:'Demo: wacht op review (testdata)',version:'0.0.1',entry:'fixtures/fake-agent.cjs',gates:{review:'pending'}},
  demoConsent:{...base,id:'demo-consent',name:'Demo: wacht op toestemming (testdata)',version:'0.0.1',level:4,entry:'fixtures/fake-agent.cjs',gates:{review:'passed',consent:'pending'}},
  demoField:{...base,id:'demo-praktijk',name:'Demo: wacht op praktijkvalidatie (testdata)',version:'0.0.1',level:4,entry:'fixtures/fake-agent.cjs',gates:{review:'passed',consent:'granted',fieldValidation:'pending'}},
  // Een agent met source 'live' zonder doorstane gates: nooit 'Online' (alleen voor tests van de regel).
  liveUnreviewed:{...base,id:'live-unreviewed',name:'Live zonder review (test)',version:'0.0.1',entry:'fixtures/fake-agent.cjs',source:'live',gates:{review:'pending'}}
};
