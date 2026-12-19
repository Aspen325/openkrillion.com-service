import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
for(const v of ['base','next'])for(const mode of ['combined','legacy','optout']){
 const read=path=>fs.readFileSync(v+'/'+path,'utf8');
 const app=read('public/app.mjs').split('const onlineCount=')[1].split("$('request-btn')")[0];
 const analytics=read('src/site-analytics.mjs').split('const blocked')[1].split('  const queue=[]')[0];
 const banner=read('public/site-banner.mjs').replace('export const bannerConfig','const bannerConfig');
 let t=0,get=0,post=0,count=0;
 const tasks=[],online={},local=new Map();
 const window={okPlay:()=>['Browsing',''],addEventListener(){}};
 const ctx=vm.createContext({window,AbortSignal,crypto,VERCEL_ANALYTICS_OPTIONS:{},addEventListener(){},Date:class extends Date {static now(){return 1700000000000+t}},performance:{now:()=>t},document:{documentElement:{lang:'en'},getElementById:id=>id==='online-count'?online:id==='site-banner'?{}:null,addEventListener(){}},ResizeObserver:class{observe(){}},localStorage:{getItem:k=>local.get(k),setItem:(k,val)=>local.set(k,val)},location:{hostname:'example.test'},navigator:{globalPrivacyControl:mode==='optout'},process:{env:{VERCEL_ENV:'production'}},clearTimeout(){},setInterval:(fn,interval)=>tasks.push({fn,at:t+interval,interval}),setTimeout:(fn,delay)=>tasks.push({fn,at:t+delay}),fetch:async(path,opts)=>{
  if(path.includes('?online=1')){count++;return Response.json({online:5})}
  if(opts.method==='POST')post++;else get++;
  return Response.json({generation:0,...(mode==='combined'&&path.includes('includeOnline=1')?{online:5}:{})})
 }});
 vm.runInContext('const blocked'+analytics+'}',ctx);
 vm.runInContext("let phase='intro';const onlineCount="+app,ctx);
 vm.runInContext(banner,ctx);
 await new Promise(r=>setImmediate(r));
 while(true){
  tasks.sort((a,b)=>a.at-b.at);const next=tasks.shift();if(!next||next.at>=60000)break;
  t=next.at;await next.fn();await new Promise(r=>setImmediate(r));
  if(next.interval)tasks.push({...next,at:t+next.interval});
 }
 console.log({v,mode,get,post,count,display:online.textContent});assert.equal(online.textContent,'5 online');if(mode==='optout')assert.equal(post,0)
}
