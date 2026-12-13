'use strict';
// Alleen-lezende GitHub-adapter. Er bestaat geen schrijfmethode. Een token is optioneel en komt alleen uit de omgeving.
const API='https://api.github.com';
class GitHubReader{
  constructor({token=null,fetcher=fetch,timeoutMs=20000}={}){this.token=token;this.fetcher=fetcher;this.timeoutMs=timeoutMs;}
  async get(path,{raw=false,optional=false}={}){
    const headers={accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','user-agent':'product-agent','x-github-api-version':'2022-11-28'};
    if(this.token)headers.authorization=`Bearer ${this.token}`;
    const response=await this.fetcher(API+path,{method:'GET',headers,redirect:'follow',signal:AbortSignal.timeout(this.timeoutMs)});
    if(optional&&response.status===404)return null;
    if(!response.ok){
      const limited=(response.status===403||response.status===429)&&response.headers?.get?.('x-ratelimit-remaining')==='0';
      throw Object.assign(Error(limited?'GitHub-limiet bereikt':response.status===404?'Niet gevonden of niet toegankelijk':`GitHub HTTP ${response.status}`),{limited});
    }
    return raw?response.text():response.json();
  }
  async repository(name,statusFiles){
    const base=`/repos/${name}`;
    const repo=await this.get(base);
    const commit=await this.get(`${base}/commits/${encodeURIComponent(repo.default_branch)}`);
    const pulls=await this.get(`${base}/pulls?state=open&per_page=100`);
    const releases=await this.get(`${base}/releases?per_page=1`);
    let status=null;
    for(const file of statusFiles){
      const text=await this.get(`${base}/contents/${file}`,{raw:true,optional:true});
      if(text!==null){status={file,text:String(text).slice(0,20000)};break;}
    }
    return {
      private:repo.private!==false,branch:repo.default_branch,
      head:{sha:commit.sha,date:commit.commit?.committer?.date||null},
      pulls:pulls.map(p=>({number:p.number,title:p.title,draft:p.draft===true,createdAt:p.created_at,updatedAt:p.updated_at})),
      release:releases[0]?{tag:releases[0].tag_name,date:releases[0].published_at}:null,
      status
    };
  }
}
module.exports={GitHubReader};
