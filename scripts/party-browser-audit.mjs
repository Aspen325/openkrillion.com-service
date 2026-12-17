import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {bannerConfig} from '../public/site-banner.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
const base=(process.argv[2]||'http://localhost:3051').replace(/\/$/,'');
const out='output/playwright/party';await mkdir(out,{recursive:true});
let launch={headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})};
if(process.env.PARTY_SERVERLESS_CHROMIUM){
 const require=createRequire(process.env.PARTY_SERVERLESS_CHROMIUM+'/package.json');
 const binary=(await import(pathToFileURL(require.resolve('@sparticuz/chromium')).href)).default;
 // Independent browser contexts require separate renderer processes.
 launch={...launch,executablePath:await binary.executablePath(),args:binary.args.filter(a=>a!=='--single-process')};
}
const browser=await chromium.launch(launch);
const contexts=[],errors=[],checks=[];
async function client(name,viewport,isMobile=false){
 const c=await browser.newContext({viewport,isMobile,hasTouch:isMobile,reducedMotion:'reduce'});contexts.push(c);
 const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/party.html');await p.locator('#name').fill(name);return p;
}
async function phase(p,value){await p.waitForFunction(v=>document.body.dataset.partyPhase===v,value,{timeout:45000});}
try{
 // Advance an isolated page through a full banner cycle without waiting for each ten-minute slot.
 const phone = await browser.newPage({viewport:{width:320,height:700},isMobile:true});
 await phone.clock.install({time:new Date('2026-01-01T11:59:00Z')});
 await phone.clock.pauseAt(new Date('2026-01-01T12:00:00Z'));
 await phone.goto(base+'/about');
 const greeting = phone.locator('#site-banner');
 const source = await (await phone.request.get(base+'/site-banner.mjs')).text();
 const pinned = source.match(/const pinnedMessage = '([^']+)'/ )?.[1];
 if (pinned) {
   assert.equal(await greeting.textContent(),pinned);
   await phone.clock.fastForward(600000);
   assert.equal(await greeting.textContent(),pinned);
   // Exercise the saved rotation in this page only.
   await phone.route('**/site-banner.mjs*',route=>route.fulfill({
     contentType:'application/javascript',body:source.replace(/const pinnedMessage = .*?;/,'const pinnedMessage = null;')
   }));
   await phone.reload();
 }
 const seen = new Set();
 for (let slot=0; slot<bannerConfig.messages.length; slot++) {
   const message = await greeting.textContent();
   if(slot>0&&message===[...seen][0])break;
   assert.ok(message && !seen.has(message));
   seen.add(message);
   await phone.clock.fastForward(599999);
   assert.equal(await greeting.textContent(),message);
   await phone.clock.fastForward(1);
 }
 assert.deepEqual(seen,new Set(bannerConfig.messages),'all configured messages must appear before the cycle repeats');
 assert.equal(await greeting.textContent(),[...seen][0]);
 await phone.clock.fastForward(50*60000);
 await phone.clock.resume();
 await phone.evaluate(()=>document.fonts.ready.then(()=>true));
 await phone.waitForFunction(()=>{
   const b=document.getElementById('site-banner');
   return b.scrollWidth<=b.clientWidth && b.scrollHeight<=b.clientHeight &&
     b.getBoundingClientRect().bottom<=document.querySelector('main').getBoundingClientRect().top;
 },null,{polling:50,timeout:5000});
 await phone.close();
 checks.push(seen.size+' ten-minute banner slots, full repeat and narrow phone layout');
 // Only exercise writes on the test runner's private in-memory database.
 if (process.env.ISOLATED_BOARD_TEST==='1' && new URL(base).hostname==='127.0.0.1') {
   const desktop = await browser.newPage({viewport:{width:1120,height:800},reducedMotion:'reduce'});
   const mobile = await browser.newPage({viewport:{width:375,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
   for (const p of [desktop,mobile]) p.on('pageerror',e=>errors.push(e.message));
   const openBoardHome = async p => {
     await p.goto(base+'/',{waitUntil:'domcontentloaded'});
     await p.waitForFunction(()=>document.getElementById('unlock-banner')?.dataset.secretTaps==='0');
   };
   // Complete a daily through the real worker in this browser's cookie context.
   const post = (p,path,data) => p.request.post(base+'/api/'+path,{data});
   const start = await post(desktop,'start',{practice:false});
   assert.equal(start.status(),200);
   const {runId} = await start.json();
   const entry = {runId,name:'Test Diver'};
   assert.equal((await post(desktop,'leaderboard',entry)).status(),403);
   for(let round=0;round<7;round++){
     if(round) assert.equal((await post(desktop,'next',{runId})).status(),200);
     const answer = await post(desktop,'answer',{runId,round,answer:round===0?'Mashed potatoes':'',timeout:true,confirm:true});
     assert.equal(answer.status(),200);
     const {state}=await answer.json();
     assert.equal(state.completed,round===6);
     assert.equal(state.score,10);
   }
   assert.equal((await post(desktop,'leaderboard',{...entry,score:700})).status(),400);
   assert.equal((await post(mobile,'leaderboard',entry)).status(),403);
   await openBoardHome(desktop);
   assert.equal(await desktop.locator('#scores-add,#scores-new,#post-result').count(),0);
   await desktop.locator('#daily-results-btn').click();
   await desktop.locator('#post-result').click();
   assert.equal(await desktop.locator('#scores-form input,#scores-form select').count(),1);
   assert.match(await desktop.locator('#scores-summary').textContent(),/^10 pts · Daily/);
   await desktop.locator('#scores-submit').click();
   assert.equal(await desktop.locator('#scores-name:invalid').count(),1);
   await desktop.locator('#scores-name').fill(entry.name);
   await desktop.locator('#scores-submit').click();
   await desktop.locator('#scores-list li.score-highlight').waitFor({timeout:15000});
   assert.equal(await desktop.locator('#scores-list li strong').textContent(),'10');
   assert.equal(await desktop.locator('#post-result').isDisabled(),true);
   assert.equal((await post(desktop,'leaderboard',{...entry,name:'Changed'})).status(),409);
   const saved=await desktop.request.get(base+'/api/state?run='+runId);
   assert.equal((await saved.json()).leaderboard.posted,true);
   await desktop.locator('#scores-dialog [data-close]').click();
   await desktop.locator('#results [data-action="home"]').first().click();
   await desktop.locator('#scores-top li').waitFor({timeout:15000});
   assert.ok(await desktop.evaluate(()=>{
     const card=document.getElementById('scores-card');
     const rect=card.getBoundingClientRect();
     return rect.right<document.getElementById('intro').getBoundingClientRect().left &&
       rect.top>=0 && rect.bottom<=innerHeight && card.scrollWidth<=card.clientWidth;
   }));
   await desktop.close();
   await openBoardHome(mobile);
   await mobile.waitForFunction(()=>!!document.querySelector('#scores-top li'));
   await mobile.locator('#scores-toggle').tap();
   await mobile.locator('#scores-list li').waitFor({timeout:15000});
   assert.match(await mobile.locator('#scores-list').innerText(),/Test Diver/);
   assert.match(await mobile.locator('#scores-list').innerText(),/Daily/);
   assert.equal(await mobile.locator('#scores-form').isVisible(),false);
   assert.ok(await mobile.locator('#scores-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth));
   await mobile.close();
   checks.push('only completed dives can post once from results, with server points, required nickname and a read-only mobile board');
 }
 const home=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true,reducedMotion:'reduce'});home.on('pageerror',e=>errors.push(e.message));await home.route(/\/(?:app\.mjs|style\.css)$/,route=>route.abort());await home.goto(base+'/');assert.match(await home.locator('script[src*="/app.mjs"],script[src^="/bundles/home-"]').getAttribute('src'),/^\/(?:app\.mjs\?v=.+|bundles\/home-[a-f0-9]{24}\.mjs)$/);assert.match(await home.locator('link[href*="/style.css"],link[href^="/bundles/home-"]').getAttribute('href'),/^\/(?:style\.css\?v=.+|bundles\/home-[a-f0-9]{24}\.css)$/);assert.equal(await home.locator('.home-party').getAttribute('href'),'/party.html');assert.equal(await home.locator('#mode-daily').getAttribute('aria-pressed'),'true');await home.locator('#wardrobe-btn').click();assert.ok(await home.locator('#buddy-list button:disabled').count()>0);await home.locator('#wardrobe-dialog [data-close]').click();
 const banner=home.locator('#unlock-banner .hero-word');
 await banner.scrollIntoViewIfNeeded();
 const rect=await banner.boundingBox();assert.ok(rect);
 const point={x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2)};
 await home.evaluate(()=>{window.auditTapEvents=[];const b=document.getElementById('unlock-banner');for(const type of ['pointerdown','pointerup','pointercancel','click'])b.addEventListener(type,e=>window.auditTapEvents.push([type,e.detail,e.pointerType,e.isPrimary,e.button]));});
 for(let i=0;i<19;i++){await home.touchscreen.tap(point.x,point.y);assert.equal(await home.locator('#unlock-banner').getAttribute('data-secret-taps'),String(i+1),'tap '+(i+1));}
 assert.equal(await home.evaluate(()=>localStorage.getItem('ok:all-buddies')),null);
 await home.touchscreen.tap(point.x,point.y);
 const flag=await home.evaluate(()=>localStorage.getItem('ok:all-buddies'));
 if(flag!=='true')console.log('Banner gesture diagnostics:',JSON.stringify(await home.evaluate(()=>({events:window.auditTapEvents,count:document.getElementById('unlock-banner').dataset.secretTaps,phase:document.body.dataset.phase,hit:document.elementFromPoint(innerWidth/2,document.querySelector('.hero-word').getBoundingClientRect().top+20)?.outerHTML.slice(0,200)}))),errors);
 assert.equal(flag,'true');await home.locator('#buddy-unlock-note').waitFor({state:'visible'});assert.equal(await home.locator('#buddy-list button:disabled').count(),0);assert.equal(await home.locator('#buddy-list button').count(),6);await home.locator('#buddy-list [data-buddy=krill-gold]').click();assert.equal(await home.locator('#buddy-list [data-buddy=krill-gold]').getAttribute('aria-pressed'),'true');await home.reload({waitUntil:'domcontentloaded'});await home.waitForFunction(()=>document.getElementById('unlock-banner')?.dataset.secretTaps==='0');await home.locator('#wardrobe-btn').click();assert.equal(await home.locator('#buddy-list button:disabled').count(),0);assert.equal(await home.locator('#buddy-list [data-buddy=krill-gold]').getAttribute('aria-pressed'),'true');await home.locator('#wardrobe-dialog [data-close]').click();checks.push('20 tablet banner taps unlock all six buddies and persist selection');await home.locator('.home-party').click();await home.waitForURL('**/party.html');assert.equal(await home.locator('.party-mode-nav [aria-current=page]').textContent(),'PUFFER PARTY');await home.close();
 // Test both mouse and real touch input at other viewport sizes.
 for(const [label,size,touch] of [['desktop',{width:1440,height:900},false],['phone',{width:390,height:844},true],['tablet landscape',{width:1180,height:820},true]]){
  const page=await browser.newPage({viewport:size,hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/');
  await page.waitForFunction(()=>document.getElementById('unlock-banner').dataset.secretTaps==='0');
  const title=page.locator('#unlock-banner .hero-word');await title.waitFor({state:'visible'});
  await page.waitForFunction(()=>{const el=document.querySelector('#unlock-banner .hero-word'),r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return y>0&&y<innerHeight&&!!document.elementFromPoint(x,y)?.closest('#unlock-banner')});
  const rect=await title.boundingBox(),x=Math.round(rect.x+rect.width/2),y=Math.round(rect.y+rect.height/2);
  for(let i=0;i<20;i++){if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);}
  await page.locator('#buddy-unlock-note').waitFor({state:'visible',timeout:5000});assert.equal(await page.locator('#buddy-list button:disabled').count(),0);await page.close();checks.push(label+' banner unlock');
 }
 checks.push('versioned homepage assets load without cached unversioned entrypoints');
 const a=await client('Audit Host',{width:1440,height:900}),b=await client('Audit Guest',{width:390,height:844},true);
 await a.locator('#visibility').selectOption('private');
 await a.locator('#capacity').selectOption('2');
 await a.locator('#custom-rules summary').click();
 for(const [id,value] of [['start-hearts','1'],['max-hearts','1'],['min-fuse','5'],['max-fuse','5'],['pass-floor','3']])await a.locator('#'+id).fill(value);
 await a.locator('#create').click();await phase(a,'lobby');
 await a.locator('#party-ocean').waitFor({state:'visible'});await a.waitForFunction(()=>document.getElementById('party-ocean').width>50);assert.equal(await a.locator('#ring .party-seat').count(),2);assert.equal(await a.locator('#ring .party-seat.empty').count(),1);
 await a.locator('#edit-rules').click();await a.locator('#edit-seats').fill('6');await a.locator('#save-rules').click();await a.waitForFunction(()=>document.querySelectorAll('#ring .party-seat').length===6);assert.equal(await a.locator('#ring .party-seat.empty').count(),5);await a.screenshot({path:out+'/desktop-lobby.png'});
 await a.locator('#edit-rules').click();await a.locator('#edit-seats').fill('2');await a.locator('#save-rules').click();await a.waitForFunction(()=>document.querySelectorAll('#ring .party-seat').length===2);
 const code=await a.locator('#room-code').textContent();
 await b.locator('#code').fill(code);await b.locator('#join').click();await phase(b,'lobby');
 await a.waitForFunction(()=>!document.getElementById('start').disabled);assert.equal(await b.locator('#ring .party-seat.empty').count(),0);assert.equal(await b.locator('#ring .party-seat.local').count(),1);await b.screenshot({path:out+'/mobile-lobby.png'});
 assert.match(await b.locator('#room-rules').textContent(),/1 starting hearts/);
 await a.locator('#tab-chat').click();await b.locator('#tab-chat').click();await a.locator('#chat-message').fill('<hello>');await a.locator('#chat-send').click();await b.locator('#chat-log').getByText('<hello>',{exact:true}).waitFor();assert.equal(await b.locator('#chat-log hello').count(),0);await b.locator('#chat-hide').click();assert.match(await b.locator('#chat-log').textContent(),/Chat hidden/);await b.locator('#chat-hide').click();await b.locator('#tab-players').click();await a.locator('#tab-players').click();checks.push('member chat synchronization, literal rendering, local hide');
 await a.locator('#start').click();await Promise.all([phase(a,'playing'),phase(b,'playing')]);
 assert.equal(await a.locator('#answer').isEnabled(),true);
 assert.equal(await b.locator('#answer').isEnabled(),false);
 const state=await b.evaluate(async code=>await(await fetch('/api/party/status?code='+code)).json(),code);
 assert.ok(!('deadline' in state));assert.ok(!('puzzle' in state));assert.ok(!('id' in state.players[0]));
 await b.screenshot({path:out+'/mobile-match.png'});await a.screenshot({path:out+'/desktop-match.png'});
 assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await Promise.all([phase(a,'finished'),phase(b,'finished')]);
 assert.equal(await a.locator('#winner').textContent(),'Audit Guest WINS!');assert.equal(await a.locator('#finish-placements li').count(),2);assert.match(await a.locator('#finish-summary').textContent(),/YOUR PLACE #2/);
 assert.equal(await b.locator('#winner').textContent(),'Audit Guest WINS!');
 checks.push('private lobby, live room settings, visible empty seats, local diver anchoring, custom rules, turn ownership, hidden fuse, synchronized pop and winner, mobile width');
 await a.locator('#ready-next').click();await b.locator('#next-ready').getByText('1/2 divers ready',{exact:true}).waitFor();await b.locator('#ready-next').click();await Promise.all([phase(a,'playing'),phase(b,'playing')]);
 await b.reload({waitUntil:'domcontentloaded'});await b.waitForFunction(()=>!document.getElementById('room').hidden);assert.equal(await b.locator('#room-code').textContent(),code);
 checks.push('unanimous ready-vote rematch and reconnect');
 const c=await client('Quick A',{width:1180,height:820},true),d=await client('Quick B',{width:390,height:844},true);
 await c.locator('#quick-size').selectOption('2');await d.locator('#quick-size').selectOption('2');
 await c.locator('#quick').click();await phase(c,'lobby');
 await d.locator('#quick').click();await Promise.all([phase(c,'playing'),phase(d,'playing')]);
 assert.equal(await c.locator('#room-code').textContent(),await d.locator('#room-code').textContent());
 checks.push('two-client Quick Play auto-start');
 await c.locator('#answer').fill('test draft');await c.setViewportSize({width:1180,height:420});await c.waitForFunction(()=>document.body.classList.contains('keyboard-open'));await c.waitForFunction(()=>{const r=document.getElementById('answer').getBoundingClientRect();return r.top>=visualViewport.offsetTop&&r.bottom<=visualViewport.offsetTop+visualViewport.height});assert.equal(await c.locator('#answer').inputValue(),'test draft');assert.equal(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await c.screenshot({path:out+'/ipad-keyboard.png'});checks.push('iPad landscape keyboard resize preserves answer');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,checks,errors}));await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));
}finally{for(const c of contexts)await c.close();await browser.close();}
