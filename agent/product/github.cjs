'use strict';
// Alleen-lezende GitHub-adapter. Er bestaat geen schrijfmethode. Een token is optioneel en komt alleen uit de omgeving.
const API='https://api.github.com';
const MAX_PAGES=10;
class GitHubReader{
  constructor({token=null,fetcher=fetch,timeoutMs=20000}={}){this.token=token;this.fetcher=fetcher;this.timeoutMs=timeoutMs;}
  // Zelf volgen en alleen binnen de GitHub-API: zo gaat het token nooit naar een ander adres.
  async #follow(url,headers){
    for(let hop=0;;hop++){
      const response=await this.fetcher(url,{method:'GET',headers,redirect:'manual',signal:AbortSignal.timeout(this.timeoutMs)});
      if(![301,302,303,307,308].includes(response.status))return response;
      let next=null;try{next=new URL(response.headers?.get?.('location')??'',url);}catch{}
      if(hop>=3||!next||next.origin!==API||next.username||next.password)throw Error('Doorverwijzing buiten de GitHub-API geweigerd');
      url=next.href;
    }
  }
  async get(path,{raw=false,optional=false}={}){
    const headers={accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','user-agent':'product-agent','x-github-api-version':'2022-11-28'};
    if(this.token)headers.authorization=`Bearer ${this.token}`;
    const response=await this.#follow(API+path,headers);
    if(optional&&response.status===404)return null;
    if(!response.ok){
      const header=name=>response.headers?.get?.(name)??null;
      const retryAfter=Number(header('retry-after'))||0;
      const limited=(response.status===403||response.status===429)&&(header('x-ratelimit-remaining')==='0'||retryAfter>0||response.status===429);
      const reset=retryAfter?Date.now()+retryAfter*1000:Number(header('x-ratelimit-reset'))*1000||null;
      const message=limited?'GitHub-limiet bereikt'+(reset?' tot '+new Date(reset).toISOString():''):response.status===404?'Niet gevonden of niet toegankelijk':`GitHub HTTP ${response.status}`;
      throw Object.assign(Error(message),{limited,reset,transient:response.status>=500});
    }
    return raw?response.text():response.json();
  }
  // Alle pagina's met een bovengrens. Een fout halverwege levert een lijst die als onvolledig is gemerkt.
  async pages(path){
    const items=new Map();
    for(let page=1;page<=MAX_PAGES;page++){
      let batch;
      try{batch=await this.get(`${path}&per_page=100&page=${page}`);}
      catch(error){
        if(page===1)throw error;
        return {items:[...items.values()],incomplete:`pagina ${page}: ${error.message}`,limitedUntil:error.limited?error.reset:null};
      }
      for(const item of batch)items.set(item.number,item);
      if(batch.length<100)return {items:[...items.values()],incomplete:null};
    }
    return {items:[...items.values()],incomplete:`meer dan ${MAX_PAGES*100} items`};
  }
  async repository(name,statusFiles,{includePrivate=false}={}){
    const base=`/repos/${name}`;
    const repo=await this.get(base);
    // Onbekende zichtbaarheid geldt als privé. Zonder toestemming wordt dan niets verder opgehaald.
    const isPrivate=repo.private!==false;
    if(isPrivate&&!includePrivate)return {private:true,excluded:true};
    // Mislukt iets hierna, dan is de zichtbaarheid al bekend; die gaat met de fout mee.
    try{return await this.#details(repo,base,statusFiles,isPrivate);}
    catch(error){error.private=isPrivate;throw error;}
  }
  async #details(repo,base,statusFiles,isPrivate){
    const commit=await this.get(`${base}/commits/${encodeURIComponent(repo.default_branch)}`);
    const pulls=await this.pages(`${base}/pulls?state=open`);
    const releases=await this.get(`${base}/releases?per_page=1`);
    let status=null;
    for(const file of statusFiles){
      // Vastgezet op de gecontroleerde commit, ook als de branch intussen verandert.
      const text=await this.get(`${base}/contents/${file}?ref=${encodeURIComponent(commit.sha)}`,{raw:true,optional:true});
      if(text!==null){status={file,text:String(text).slice(0,20000)};break;}
    }
    return {
      private:isPrivate,branch:repo.default_branch,
      head:{sha:commit.sha,date:commit.commit?.committer?.date||null},
      pulls:pulls.items.map(p=>({number:p.number,title:p.title,draft:p.draft===true,createdAt:p.created_at,updatedAt:p.updated_at})),
      incomplete:pulls.incomplete,limitedUntil:pulls.limitedUntil||null,
      release:releases[0]?{tag:releases[0].tag_name,date:releases[0].published_at}:null,
      status
    };
  }
}
module.exports={GitHubReader};
