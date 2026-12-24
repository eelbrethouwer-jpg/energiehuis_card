'use strict';
// Herkomst van beslissingen en oordelen: Ed25519-handtekeningen per rol. Het platform kent alleen de
// publieke sleutels. Zonder ingestelde sleutel wordt niets geaccepteerd. Sleutels worden hier niet
// aangemaakt of bewaard; wie de privésleutel van een rol heeft, is die rol.
const crypto=require('node:crypto');
const {canonical,isObject}=require('./contract.cjs');
const ROLES=Object.freeze(['eigenaar','quality','codex']);
// Komt uit de eigen configuratie van het platform, nooit uit taakinvoer.
function createTrust({keys={},revoked=[]}={}){
  const out={},seen=new Set();
  for(const [role,key] of Object.entries(keys)){
    if(!ROLES.includes(role))throw Error('Onbekende rol: '+role);
    const publicKey=key?.type==='public'?key:crypto.createPublicKey(key);
    if(publicKey.asymmetricKeyType!=='ed25519')throw Error('Alleen Ed25519-sleutels');
    const id=publicKey.export({type:'spki',format:'der'}).toString('base64');
    if(seen.has(id))throw Error('Elke rol heeft een eigen sleutel');
    seen.add(id);out[role]=publicKey;
  }
  return Object.freeze({keys:Object.freeze(out),revoked:new Set(revoked)});
}
const NO_TRUST=createTrust();
const body=({signature,...rest})=>Buffer.from(canonical(rest));
const sign=(statement,privateKey)=>({...statement,signature:crypto.sign(null,body(statement),privateKey).toString('base64')});
function verifyStatement(statement,{type,role},trust=NO_TRUST){
  const key=trust?.keys?.[role];
  if(!key)return {ok:false,reason:`geen sleutel voor ${role} ingesteld`};
  if(!isObject(statement)||statement.type!==type||statement.by!==role)return {ok:false,reason:`geen verklaring van ${role}`};
  // Alleen de ene standaardschrijfwijze: anders past dezelfde handtekening langs de intreklijst.
  const bytes=typeof statement.signature==='string'?Buffer.from(statement.signature,'base64'):null;
  if(!bytes||bytes.toString('base64')!==statement.signature||!crypto.verify(null,body(statement),key,bytes))return {ok:false,reason:'handtekening klopt niet'};
  if(trust.revoked.has(statement.signature))return {ok:false,reason:'ingetrokken'};
  return {ok:true};
}
module.exports={ROLES,createTrust,NO_TRUST,sign,verifyStatement};
