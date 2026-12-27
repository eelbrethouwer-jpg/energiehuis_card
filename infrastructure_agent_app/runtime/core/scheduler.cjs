'use strict';
// Shared Agent Core: intervaltaken met bescherming tegen dubbele uitvoering en oplopende wachttijd na fouten.
class Scheduler{
  constructor({clock=()=>Date.now(),logger=console,setTimer=setTimeout,clearTimer=clearTimeout}={}){this.clock=clock;this.logger=logger;this.setTimer=setTimer;this.clearTimer=clearTimer;this.jobs=new Map();this.stopped=false;}
  every(name,intervalMs,run,{backoffMaxMs=intervalMs,retryMs=intervalMs}={}){
    if(this.jobs.has(name))throw Error('Job already scheduled: '+name);
    const job={name,intervalMs,run,backoffMaxMs,retryMs,failures:0,timer:null,inflight:null};
    this.jobs.set(name,job);this.#arm(job,intervalMs);
    return job;
  }
  delayFor(job){return job.failures?Math.min(job.backoffMaxMs,job.retryMs*2**(job.failures-1)):job.intervalMs;}
  #arm(job,delay){
    if(this.stopped)return;
    job.timer=this.setTimer(async()=>{await this.trigger(job.name);this.#arm(job,this.delayFor(job));},delay);
  }
  trigger(name){
    const job=this.jobs.get(name);
    if(!job)return Promise.reject(Error('Unknown job: '+name));
    if(job.inflight)return job.inflight;
    job.inflight=(async()=>{
      try{await job.run();job.failures=0;return true;}
      catch(error){job.failures++;this.logger.error(`Agent job ${name}:`,error.message);return false;}
    })().finally(()=>{job.inflight=null;});
    return job.inflight;
  }
  stop(){this.stopped=true;for(const job of this.jobs.values()){if(job.timer!==null)this.clearTimer(job.timer);job.timer=null;}}
}
module.exports={Scheduler};
