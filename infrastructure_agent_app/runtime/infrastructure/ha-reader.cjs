'use strict';
// Leest uitsluitend GET /api/states. Overgenomen uit HomeAssistantReader (agent/lib.cjs), zonder de rest van de Energy Agent:
// zo verandert een wijziging aan laden of advies deze app niet. Een test bewaakt dat beide zich gelijk gedragen.
class HaReader{
  constructor(url,token,fetcher=fetch,{timeoutMs=20000,retryDelayMs=1000}={}){this.url=url.replace(/\/$/,'');this.token=typeof token==='string'?token.trim():token;this.fetcher=fetcher;this.timeoutMs=timeoutMs;this.retryDelayMs=retryDelayMs;}
  #check(){
    if(!this.token)throw Error('HA_TOKEN is required');
    // Een token met spaties of regeleinden zou letterlijk in de foutmelding van de HTTP-laag belanden.
    if(!/^[\x21-\x7e]+$/.test(this.token))throw Error('HA_TOKEN contains invalid characters');
  }
  // Uitsluitend GET, en nooit een doorverwijzing volgen: het token gaat alleen naar het ingestelde adres.
  #get(url,timeoutMs){return this.fetcher(url,{method:'GET',redirect:'manual',headers:{Authorization:`Bearer ${this.token}`},signal:AbortSignal.timeout(timeoutMs)});}
  #clean(error){
    const message=String(error?.message||error).split(this.token).join('[token]').replace(/Bearer\s+\S+/g,'Bearer [token]');
    return Object.assign(Error(message),{name:error?.name||'Error'});
  }
  async #rows(response,label){
    let rows;try{rows=await response.json();}catch{throw Error(`Invalid HA ${label} response`);}
    if(!Array.isArray(rows))throw Error(`Invalid HA ${label} response`);
    return rows;
  }
  async states(){
    this.#check();
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await this.#get(`${this.url}/api/states`,this.timeoutMs);
        if(!response.ok){
          if(attempt===0&&[502,503,504].includes(response.status)){await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));continue;}
          throw Error(`Home Assistant HTTP ${response.status}`);
        }
        const rows=await this.#rows(response,'states');
        return Object.fromEntries(rows.filter(x=>x&&typeof x.entity_id==='string').map(x=>[x.entity_id,x]));
      }catch(error){
        if(attempt===1||!(error.name==='AbortError'||error.name==='TimeoutError'||error instanceof TypeError))throw this.#clean(error);
        await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));
      }
    }
  }
}
module.exports={HaReader};
