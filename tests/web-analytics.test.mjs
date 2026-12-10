import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticsAllowed,sanitizeAnalyticsEvent,installAnalytics} from '../public/web-analytics.mjs';
const prod=new URL('https://openkrillion-brown.vercel.app/party.html');
test('analytics is production-only, disabled for tests and privacy preferences',()=>{
 assert.equal(analyticsAllowed(prod,{}),true);
 for(const nav of [{webdriver:true},{globalPrivacyControl:true},{doNotTrack:'1'}])assert.equal(analyticsAllowed(prod,nav),false);
 for(const url of ['http://localhost:3051/','https://openkrillion-preview.vercel.app/','https://krillion.website/'])assert.equal(analyticsAllowed(new URL(url),{}),false);
});
test('pageviews exclude room codes and custom event data',()=>{
 assert.deepEqual(sanitizeAnalyticsEvent({type:'pageview',url:prod.href+'?room=SECRET#draft',data:{name:'Player'}}),{type:'pageview',url:prod.href});
 assert.equal(sanitizeAnalyticsEvent({type:'event',url:prod.href,data:{answer:'private'}}),null);
});
test('installs native script once and registers privacy filter first',()=>{
 const appended=[],win={location:prod,navigator:{}},doc={getElementById:id=>appended.find(el=>el.id===id),createElement:()=>({}),head:{append:el=>appended.push(el)}};
 assert.equal(installAnalytics(win,doc),true);
 assert.equal(appended[0].src,'/_vercel/insights/script.js');
 assert.equal(win.vaq[0][0],'beforeSend');
 assert.equal(installAnalytics(win,doc),false);
});
