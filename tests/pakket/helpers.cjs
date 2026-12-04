'use strict';
// Laadt de gegenereerde bundel in een vm-context (zoals de bestaande tests) en geeft de globale functies terug.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(process.env.EH_BUNDLE||path.join(__dirname,'..','..','energiehuis-card.js'),'utf8');
function load(names,extra){
 const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
 const store=new Map();
 const ls={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v));},removeItem:k=>store.delete(k)};
 const ctx=Object.assign({console,Date,Math,Map,Set,Array,Object,Number,String,JSON,Intl,window:{customCards:[],localStorage:ls},customElements:{get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)},HTMLElement:FE},extra||{});
 vm.runInNewContext(src+';globalThis.__T={'+names.join(',')+'}',ctx);
 return Object.assign({},ctx.__T,{__store:store,__ctx:ctx});
}
// Eenvoudige, deterministische PRNG (LCG) voor vaste seeds.
function rng(seed){let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
module.exports={load,rng,src};
