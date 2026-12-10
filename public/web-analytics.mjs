// Native Vercel page-view analytics. No game events, answer text, names or IDs.
export function analyticsAllowed(location,navigator){
 return location.protocol==='https:'&&location.hostname==='openkrillion-brown.vercel.app'&&!navigator.webdriver&&navigator.globalPrivacyControl!==true&&navigator.doNotTrack!=='1';
}
export function sanitizeAnalyticsEvent(event){
 if(event.type!=='pageview')return null;
 try{
  const url=new URL(event.url);url.search='';url.hash='';
  return {type:'pageview',url:url.href};
 }catch{return null}
}
export function installAnalytics(win,doc){
 if(!analyticsAllowed(win.location,win.navigator)||doc.getElementById('vercel-web-analytics'))return false;
 win.va=win.va||function(){(win.vaq=win.vaq||[]).push(arguments)};
 win.va('beforeSend',sanitizeAnalyticsEvent);
 const script=doc.createElement('script');
 script.id='vercel-web-analytics';script.defer=true;script.src='/_vercel/insights/script.js';
 doc.head.append(script);return true;
}
if(typeof window!=='undefined')installAnalytics(window,document);
