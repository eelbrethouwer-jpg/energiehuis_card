'use strict';
// Eenvoudig regelverschil (LCS) tussen twee canonieke JSON-weergaven. Geen afhankelijkheden.
const {canonicalJson}=require('./guard.cjs');
function diff(oldConfig,newConfig){
  const a=oldConfig==null?[]:canonicalJson(oldConfig).split('\n'),b=canonicalJson(newConfig).split('\n'),n=a.length,m=b.length;
  if(n*m>4e6)return {summary:{added:null,removed:null,note:'te groot voor regelverschil'},lines:[]};
  const L=Array.from({length:n+1},()=>new Int32Array(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=a[i]===b[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const lines=[];let i=0,j=0,added=0,removed=0;
  while(i<n&&j<m){if(a[i]===b[j]){i++;j++;}else if(L[i+1][j]>=L[i][j+1]){lines.push('- '+a[i++]);removed++;}else{lines.push('+ '+b[j++]);added++;}}
  while(i<n){lines.push('- '+a[i++]);removed++;}while(j<m){lines.push('+ '+b[j++]);added++;}
  return {summary:{added,removed,identical:added===0&&removed===0},lines};
}
module.exports={diff};
