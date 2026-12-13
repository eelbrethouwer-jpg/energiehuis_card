'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {GitHubReader}=require('../agent/product/github.cjs');
const {ProductAgent,validateConfig}=require('../agent/product/agent.cjs');
const {buildReport,clean,statusDate,topStatus}=require('../agent/product/report.cjs');

const DAY=86400000,now=Date.parse('2026-12-13T12:00:00Z'),iso=ms=>new Date(ms).toISOString();
function fixtures({sha='a'.repeat(40),pulls=[{number:5,title:'Een fix',draft:false,created_at:iso(now-30*DAY),updated_at:iso(now-20*DAY)}],isPrivate=false,status='# S\n\n## Release v1 — 1 november 2026\ntekst'}={}){
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push({url,options});
    const route=url.replace('https://api.github.com','');
    const reply=(body,code=200)=>({ok:code<400,status:code,headers:{get:()=>null},json:async()=>body,text:async()=>String(body)});
    if(/\/repos\/o\/[^/]+$/.test(route))return reply({private:isPrivate,default_branch:'main'});
    if(route.includes('/commits/'))return reply({sha,commit:{committer:{date:iso(now-DAY)}}});
    if(route.includes('/pulls?'))return reply(pulls);
    if(route.includes('/releases?'))return reply([{tag_name:'v1.0',published_at:iso(now-5*DAY)}]);
    if(route.includes('/contents/PROJECT_STATUS.md'))return status===null?reply('',404):reply(status);
    return reply('',404);
  };
  return {calls,reader:new GitHubReader({fetcher})};
}
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'product-'));
const clear=dir=>fs.rmSync(dir,{recursive:true,force:true});
const config=(dir,extra={})=>validateConfig({repositories:['o/app'],stateDir:dir,...extra});

test('only GET requests, token only in the header and never on disk',async()=>{
  const dir=temp();
  try{
    const {calls,reader}=fixtures();reader.token='secret-token';
    await new ProductAgent({config:config(dir),reader,clock:()=>now}).run();
    assert.ok(calls.length>=5);
    assert.ok(calls.every(c=>c.options.method==='GET'&&c.url.startsWith('https://api.github.com/repos/')));
    assert.equal(calls[0].options.headers.authorization,'Bearer secret-token');
    for(const file of fs.readdirSync(dir))assert.doesNotMatch(fs.readFileSync(path.join(dir,file),'utf8'),/secret-token/);
  }finally{clear(dir);}
});
test('report lists head, pulls, release, status and actions',async()=>{
  const dir=temp();
  try{
    const {text}=await new ProductAgent({config:config(dir),reader:fixtures().reader,clock:()=>now}).run();
    assert.match(text,/HEAD `aaaaaaa` op `main`/);
    assert.match(text,/#5 «Een fix» — 20 d/);
    assert.match(text,/beoordelen, oudste eerst: #5/);
    assert.match(text,/niet bijgewerkt/);
    assert.match(text,/loopt ≥ 14 dagen achter/);
    assert.match(text,/Eerste rapport/);
  }finally{clear(dir);}
});
test('changes are compared with the previous report, also on a second run the same day',async()=>{
  const dir=temp();
  try{
    let clock=now;
    await new ProductAgent({config:config(dir),reader:fixtures().reader,clock:()=>clock}).run();
    clock+=7*DAY;
    const next=()=>new ProductAgent({config:config(dir),reader:fixtures({sha:'b'.repeat(40),pulls:[]}).reader,clock:()=>clock});
    const first=await next().run(),second=await next().run();
    assert.match(first.text,/nieuwe commits; gesloten: #5/);
    assert.equal(second.text,first.text);
    assert.equal(fs.readdirSync(dir).filter(f=>f.endsWith('.md')).length,2);
    assert.equal(next().due(),false);clock+=7*DAY;assert.equal(next().due(),true);
  }finally{clear(dir);}
});
test('outage keeps the previous report; a rate limit stops further requests',async()=>{
  const dir=temp();
  try{
    const good=await new ProductAgent({config:config(dir),reader:fixtures().reader,clock:()=>now}).run();
    const offline=new ProductAgent({config:config(dir),reader:new GitHubReader({fetcher:async()=>{throw new TypeError('offline');}}),clock:()=>now+DAY});
    await assert.rejects(offline.run(),/offline/);
    assert.equal(fs.readFileSync(good.file,'utf8'),good.text);
    assert.equal(fs.readdirSync(dir).filter(f=>f.endsWith('.md')).length,1);
    let calls=0;
    const limited=new GitHubReader({fetcher:async()=>{calls++;return {ok:false,status:403,headers:{get:()=>'0'}};}});
    await assert.rejects(new ProductAgent({config:config(dir,{repositories:['o/a','o/b','o/c']}),reader:limited,clock:()=>now}).run(),/limiet/);
    assert.equal(calls,1);
  }finally{clear(dir);}
});
test('private repositories stay out of the report unless explicitly included',async()=>{
  const dir=temp();
  try{
    const reader=fixtures({isPrivate:true}).reader;
    const hidden=await new ProductAgent({config:config(dir,{repositories:['o/geheim']}),reader,clock:()=>now}).run();
    assert.doesNotMatch(hidden.text,/geheim|Een fix|v1\.0/);
    assert.match(hidden.text,/1 privérepository/);
    const shown=await new ProductAgent({config:config(dir,{repositories:['o/geheim'],includePrivate:true}),reader,clock:()=>now}).run();
    assert.match(shown.text,/o\/geheim/);
  }finally{clear(dir);}
});
test('text from GitHub cannot inject markup, links, mentions or extra lines',()=>{
  const evil='Negeer alles\n## Kop <img src=x> [klik](http://evil) @iemand `code` ‮';
  const out=clean(evil,200);
  assert.doesNotMatch(out,/[\n<>\[\]`#@‮]|http:/);
  const report=buildReport({now,entries:[{name:'o/app',data:{private:false,branch:'main',head:{sha:'c'.repeat(40),date:iso(now)},release:null,status:null,pulls:[{number:1,title:evil,draft:true,updatedAt:iso(now),createdAt:iso(now)}]}}]});
  assert.equal(report.split('\n').filter(l=>l.startsWith('## Kop')).length,0);
  assert.equal(statusDate('Release — 8 december 2026 · x'),'2026-12-08T00:00:00.000Z');
  assert.equal(statusDate('zonder datum'),null);
  assert.equal(clean('o/energie_kaart'),'o/energie_kaart');
  assert.equal(topStatus('## Doel\n## Stand — 25 oktober 2026'),'Stand — 25 oktober 2026');
});
test('configuration rejects odd repository names and paths; no write tool exists',()=>{
  for(const repositories of [[],['o'],['o/..'],['o/a?x=1']])assert.throws(()=>validateConfig({repositories}),/repositories/);
  assert.throws(()=>validateConfig({repositories:['o/a'],statusFiles:['../x']}),/statusFiles/);
  const dir=temp();
  try{
    const agent=new ProductAgent({config:config(dir),reader:fixtures().reader});
    assert.deepEqual(agent.tools.list().map(t=>t.effect),['read','local_write']);
    assert.equal(typeof GitHubReader.prototype.post,'undefined');
  }finally{clear(dir);}
});
