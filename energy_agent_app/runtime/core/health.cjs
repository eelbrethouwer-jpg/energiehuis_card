'use strict';
// Shared Agent Core: gezondheid op basis van heartbeat en opeenvolgende fouten.
function health(agent,{now=Date.now(),staleAfterMs=180000}={}){
  const beat=Date.parse(agent?.heartbeat||''),ok=Date.parse(agent?.lastAnalysis||'');
  const fresh=Number.isFinite(beat)&&now-beat>=-60000&&now-beat<staleAfterMs;
  const failures=agent?.consecutiveFailures||0;
  const state=!fresh?'offline':agent.status==='error'?'failing':agent.status==='paused'?'paused':failures?'degraded':'healthy';
  return {state,fresh,consecutiveFailures:failures,lastSuccess:Number.isFinite(ok)?new Date(ok).toISOString():null};
}
module.exports={health};
