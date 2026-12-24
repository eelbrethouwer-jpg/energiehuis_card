'use strict';
// Haalt invoer op die in git staat. Alleen lezen: een ondiepe kloon in een wegwerpmap.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {cleanEnv}=require('../quality/process.cjs');
const {Blocked}=require('./runtime.cjs');
const git=(args,cwd,home)=>execFileSync('git',['-c','credential.helper=','-c','core.hooksPath=','-c','core.symlinks=false','-c','protocol.ext.allow=never',...args],
  {cwd,env:cleanEnv(home),timeout:120000,encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
// Adres of pad komt uit de eigen configuratie van de eigenaar, nooit uit taakinvoer.
const address=repo=>{
  if(typeof repo!=='string'||!(/^https:\/\/[^\s]+$/.test(repo)||path.isAbsolute(repo)))throw new Blocked('Gebruik een https-adres of een volledig pad');
  return repo;
};
function fileFromBranch({repo,branch='data',file='state.json'}){
  if(!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(branch)||!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(file)||file.includes('..'))throw new Blocked('Ongeldige branch of bestandsnaam');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aio-bron-'));
  try{
    git(['clone','-q','--depth','1','--single-branch','--no-checkout','--branch',branch,'--',address(repo),'r'],tmp,tmp);
    return git(['show','HEAD:'+file],path.join(tmp,'r'),tmp);
  }catch(error){
    if(error.name==='Blocked')throw error;
    throw new Blocked('Bron niet op te halen: '+String(error.stderr||error.message).trim().split('\n').at(-1).slice(0,150));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
// Laatste commit van de basisbranch in een lokale kloon die de eigenaar zelf bijhoudt.
function headOf(repoPath,branch){
  if(!path.isAbsolute(repoPath||''))throw new Blocked('Lokale kloon ontbreekt');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aio-bron-'));
  try{
    for(const ref of ['origin/'+branch,branch]){
      try{return git(['-C',repoPath,'rev-parse','--verify','--end-of-options',ref+'^{commit}'],tmp,tmp).trim();}catch{}
    }
    throw new Blocked('Basisbranch niet gevonden in de lokale kloon');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
// Actuele commit op de server zelf; een lokale kloon kan achterlopen.
function remoteHead(repo,branch){
  if(!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(branch||''))throw new Blocked('Ongeldige branch');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aio-bron-'));
  try{
    const sha=git(['ls-remote','--',address(repo),'refs/heads/'+branch],tmp,tmp).slice(0,40);
    if(!/^[0-9a-f]{40}$/.test(sha))throw new Blocked('Basisbranch niet gevonden op de server');
    return sha;
  }catch(error){
    if(error.name==='Blocked')throw error;
    throw new Blocked('Begin-commit niet op te halen');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
module.exports={fileFromBranch,headOf,remoteHead};
