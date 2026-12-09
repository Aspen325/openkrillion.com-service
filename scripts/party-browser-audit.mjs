import {chromium} from 'playwright';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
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
async function client(name,viewport,isMobile=false,path='/party.html'){
 const c=await browser.newContext({viewport,isMobile,hasTouch:isMobile,reducedMotion:'reduce'});contexts.push(c);
 const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base+path);if(name)await p.locator('#name').fill(name);return p;
}
async function phase(p,value){await p.waitForFunction(v=>document.body.dataset.partyPhase===v,value,{timeout:45000});}
async function divePhase(p,value){await p.waitForFunction(v=>document.body.dataset.phase===v,value,{timeout:25000});}
async function keyboardAudit(p,full,short,mode){
 await p.locator('#answer').click();await p.locator('#answer').fill('France');
 const before=await p.locator('#ocean').evaluate(c=>({w:c.width,h:c.height}));
 await p.setViewportSize({width:full.width,height:short});
 await p.waitForFunction(()=>document.body.classList.contains('keyboard-open'));
 await p.waitForFunction(h=>document.getElementById('ocean').clientHeight===h,short);
 await p.waitForFunction(()=>!document.getElementById('ocean').classList.contains('ocean-unavailable'));
 const state=await p.evaluate(()=>{
  const c=document.getElementById('ocean'),ctx=c.getContext('2d'),rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}};
  const pixels=Array.from({length:9},(_,i)=>Array.from(ctx.getImageData(Math.floor(c.width*(.2+.3*(i%3))),Math.floor(c.height*(.18+.25*Math.floor(i/3))),1,1).data));
  return {w:c.width,h:c.height,pixels,prompt:rect('prompt-card'),answer:rect('answer'),dock:rect('answer-form'),height:visualViewport.height,top:visualViewport.offsetTop,value:document.getElementById('answer').value,focus:document.activeElement.id};
 });
 assert.equal(state.w,before.w,mode+' backing width');
 assert.equal(state.h,before.h,mode+' backing height must not reset');
 assert.ok(state.pixels.some(pixel=>pixel[2]>20&&pixel[3]===255),mode+' ocean must not be blank');
 assert.ok(state.prompt.top>=state.top&&state.prompt.bottom<state.dock.top,mode+' question remains above answer field: '+JSON.stringify(state));
 assert.ok(state.answer.bottom<=state.top+state.height&&state.answer.top>=state.top,mode+' answer is visible');
 assert.equal(state.value,'France');assert.equal(state.focus,'answer');
 await p.screenshot({path:out+'/'+mode+'-keyboard.png'});
 await p.locator('#answer').blur();await p.setViewportSize(full);
 await p.waitForFunction(()=>!document.body.classList.contains('keyboard-open'));
 assert.equal(await p.locator('#answer').inputValue(),'France');
 checks.push(mode+' keyboard resize, visible question/input, intact canvas and draft');
}
try{
 for(const [name,full,short] of [['ipad-portrait',{width:820,height:1180},730],['ipad-landscape',{width:1180,height:820},420],['iphone',{width:390,height:844},390]]){
  const page=await client(null,full,true,'/?test=1');
  await page.locator('#practice-btn').click();
  await divePhase(page,'preview');
  await page.evaluate(()=>window.advanceTime(3100));
  await divePhase(page,'answering');
  await page.waitForFunction(()=>{const c=document.getElementById('ocean');return c.clientWidth>0&&c.clientHeight>0&&!c.classList.contains('ocean-unavailable')});
  await keyboardAudit(page,full,short,name);
  await page.context().close();contexts.splice(contexts.indexOf(page.context()),1);
 }
 const a=await client('Audit Host',{width:1440,height:900}),b=await client('Audit Guest',{width:390,height:844},true);
 await a.locator('#visibility').selectOption('private');
 await a.locator('#capacity').selectOption('2');
 await a.locator('#custom-rules summary').click();
 for(const [id,value] of [['start-hearts','1'],['max-hearts','1'],['min-fuse','5'],['max-fuse','5'],['pass-floor','3']])await a.locator('#'+id).fill(value);
 await a.locator('#create').click();await phase(a,'lobby');
 const code=await a.locator('#room-code').textContent();
 await b.locator('#code').fill(code);await b.locator('#join').click();await phase(b,'lobby');
 await a.waitForFunction(()=>!document.getElementById('start').disabled);
 assert.match(await b.locator('#room-rules').textContent(),/1 starting hearts/);
 await a.locator('#start').click();await Promise.all([phase(a,'playing'),phase(b,'playing')]);
 assert.equal(await a.locator('#answer').isEnabled(),true);
 assert.equal(await b.locator('#answer').isEnabled(),false);
 const state=await b.evaluate(async code=>await(await fetch('/api/party/status?code='+code)).json(),code);
 assert.ok(!('deadline' in state));assert.ok(!('puzzle' in state));assert.ok(!('id' in state.players[0]));
 await b.screenshot({path:out+'/mobile-match.png'});await a.screenshot({path:out+'/desktop-match.png'});
 assert.equal(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await Promise.all([phase(a,'finished'),phase(b,'finished')]);
 assert.equal(await a.locator('#winner').textContent(),'Audit Guest WINS!');
 assert.equal(await b.locator('#winner').textContent(),'Audit Guest WINS!');
 checks.push('private lobby, custom rules, turn ownership, hidden fuse, synchronized pop and winner, mobile width');
 await a.locator('#rematch').click();await Promise.all([phase(a,'playing'),phase(b,'playing')]);
 await b.reload();await b.waitForFunction(()=>!document.getElementById('room').hidden);assert.equal(await b.locator('#room-code').textContent(),code);
 checks.push('rematch');
 const c=await client('Quick A',{width:1180,height:820},true),d=await client('Quick B',{width:390,height:844},true);
 await c.locator('#quick-size').selectOption('2');await d.locator('#quick-size').selectOption('2');
 await c.locator('#quick').click();await phase(c,'lobby');
 await d.locator('#quick').click();await Promise.all([phase(c,'playing'),phase(d,'playing')]);
 assert.equal(await c.locator('#room-code').textContent(),await d.locator('#room-code').textContent());
 checks.push('two-client Quick Play auto-start');
 await c.locator('#answer').click();await c.locator('#answer').fill('France');
 await c.setViewportSize({width:1180,height:420});
 await c.waitForFunction(()=>document.body.classList.contains('keyboard-open'));
 await c.waitForFunction(()=>{const r=document.getElementById('answer').getBoundingClientRect();return r.bottom<=visualViewport.offsetTop+visualViewport.height&&r.top>=visualViewport.offsetTop});
 const partyInput=await c.locator('#answer').inputValue();assert.equal(partyInput,'France');
 await c.screenshot({path:out+'/puffer-ipad-keyboard.png'});
 checks.push('Puffer Party tablet keyboard and answer field');
 const e=await client('MP Tablet',{width:1180,height:820},true,'/multiplayer.html'),f=await client('MP Phone',{width:390,height:844},true,'/multiplayer.html');
 await e.locator('#create').click();await e.locator('#room-code').waitFor({state:'visible'});
 await f.locator('#code').fill(await e.locator('#room-code').textContent());await f.locator('#join').click();
 await e.waitForFunction(()=>!document.getElementById('start').disabled);await e.locator('#start').click();
 await Promise.all([divePhase(e,'answering'),divePhase(f,'answering')]);
 await keyboardAudit(e,{width:1180,height:820},420,'multiplayer-ipad');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,checks,errors}));await writeFile(out+'/report.json',JSON.stringify({checks,errors},null,2));
}finally{for(const c of contexts)await c.close();await browser.close();}
