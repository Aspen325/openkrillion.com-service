import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.argv[2]||'http://localhost:3051';
const out='output/playwright/qol';await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})});
const errors=[],checks=[];
const phase=(page,value)=>page.waitForFunction(v=>document.body.dataset.phase===v,value);
const state=page=>page.evaluate(()=>JSON.parse(window.render_game_to_text()));
async function home(page){await page.locator('#menu-btn').click();await page.locator('[data-action="home"]').click();await phase(page,'intro');}
async function start(page){await page.goto(base+'/');await page.locator('#start-btn').click();await phase(page,'answering');}
async function context(options){const c=await browser.newContext(options);c.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));return c;}
try{
 const c=await context({viewport:{width:1440,height:1000}}),p=await c.newPage();
 await start(p);await p.locator('#answer').fill('draft to preserve');
 await home(p);await p.waitForTimeout(1000);assert.equal((await state(p)).phase,'intro');
 await p.reload();await p.locator('#resume-btn').waitFor({state:'visible'});assert.equal((await state(p)).phase,'intro');
 await p.locator('#resume-btn').click();await phase(p,'answering');assert.equal(await p.locator('#answer').inputValue(),'draft to preserve');
 checks.push('return, refresh and resume preserve draft and menu');
 // A response already committed by the server arrives after leaving the game.
 let delayAnswer=true;await p.route('**/api/answer',async route=>{const response=await route.fetch();if(delayAnswer)await new Promise(r=>setTimeout(r,800));await route.fulfill({response});});
 await p.locator('#answer').fill('mashed');const request=p.waitForRequest('**/api/answer');await p.locator('#submit-btn').click();await request;await home(p);
 await p.waitForTimeout(1300);assert.equal((await state(p)).phase,'intro');assert.equal((await state(p)).results.length,1);
 await p.locator('#resume-btn').click();await phase(p,'landed');assert.equal((await state(p)).results[0].answer,'Mashed potatoes');delayAnswer=false;
 checks.push('late answer response stays at menu and preserves accepted score');
 await p.locator('#next-btn').click();await phase(p,'answering');await p.locator('#answer').fill('Mara');await p.locator('#submit-btn').click();await phase(p,'plunge');
 await home(p);await p.waitForTimeout(3400);assert.equal((await state(p)).phase,'intro');
 await p.locator('#resume-btn').click();await phase(p,'landed');assert.equal((await state(p)).results.length,2);
 checks.push('leaving during descent cancels animation without losing score');
 await home(p);const oldRun=await p.evaluate(()=>JSON.parse(localStorage.getItem('ok:run')).runId);
 await p.locator('#archive-edition').selectOption('2026-07-16');
 const startRequest=p.waitForRequest(r=>r.url().endsWith('/api/start')&&r.method()==='POST');
 await p.locator('#start-btn').click();
 assert.deepEqual((await startRequest).postDataJSON(),{practice:true,edition:'2026-07-16'});
 await phase(p,'answering');
 assert.equal((await state(p)).round,0);assert.equal((await state(p)).results.length,0);assert.equal((await state(p)).mode,'practice');
 assert.notEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('ok:run')).runId),oldRun);
 checks.push('changing historical edition and pressing primary dive starts a new run');
 await p.locator('#answer').fill('kagnaroo');await p.locator('#submit-btn').click();await p.waitForFunction(()=>document.getElementById('answer-status').textContent.includes('corrects to'));
 assert.equal((await p.locator('#answer').inputValue()).toLowerCase(),'kangaroo');await p.locator('#submit-btn').click();await phase(p,'landed');
 await home(p);await p.reload();await p.locator('#resume-btn').waitFor({state:'visible'});await p.locator('#resume-btn').click();await phase(p,'landed');
 assert.equal((await state(p)).mode,'practice');assert.equal((await state(p)).results[0].score,10);
 checks.push('historical typo confirmation and resume after refresh');
 await home(p);await p.screenshot({path:out+'/desktop-menu.png'});
 const mobile=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'}),mp=await mobile.newPage();
 await start(mp);await mp.locator('#answer').fill('mashed');await mp.locator('#submit-btn').click();await phase(mp,'landed');
 await mp.waitForTimeout(150);assert.equal((await state(mp)).depth,100);
 await home(mp);await mp.locator('#resume-btn').click();await phase(mp,'landed');
 await mp.screenshot({path:out+'/mobile-landing.png'});assert.equal(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 checks.push('mobile return/resume and reduced motion');
 // Two real clients, then leave while the host start request is pending.
 const host=await c.newPage(),guest=await mobile.newPage();await host.goto(base+'/multiplayer.html');await guest.goto(base+'/multiplayer.html');
 await host.locator('#name').fill('QOL Host');await host.locator('#create').click();await host.locator('#room').waitFor({state:'visible'});
 const code=await host.locator('#room-code').textContent();await guest.locator('#name').fill('QOL Guest');await guest.locator('#code').fill(code);await guest.locator('#join').click();await guest.locator('#room').waitFor({state:'visible'});
 await host.waitForFunction(()=>!document.getElementById('start').disabled);
 await host.route('**/api/multiplayer/start',async route=>{const response=await route.fetch();await new Promise(r=>setTimeout(r,900));await route.fulfill({response});});
 const starting=host.waitForRequest('**/api/multiplayer/start');await host.locator('#start').click();await starting;await host.locator('#leave').click();await host.locator('#entry').waitFor({state:'visible'});
 await host.waitForTimeout(1600);assert.equal(await host.locator('#room').isVisible(),false);assert.equal(await host.locator('#create').isEnabled(),true);
 checks.push('multiplayer leave works during an in-flight start');
 assert.deepEqual(errors,[]);await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({ok:true,checks,errors}));
}finally{await browser.close();}
