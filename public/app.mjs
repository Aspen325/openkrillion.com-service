import {installDiver} from './diver.mjs';
import { TIERS, BANDS, ROUND_MS, bandFor, shareText, etDate } from './rules.mjs';
import { Ocean } from './ocean.mjs';
import { installViewport, focusAnswer } from './viewport.mjs';
import { diveStartRequest, preferredEdition, defaultDailySelection } from './dive-selection.mjs';
import { Sound } from './sound.mjs';
import {allBuddiesUnlocked,bindBuddyUnlock} from './buddy-unlock.mjs?v=buddy-fix-2';
import { DROP_MS,chipMotion, easeInOut, easeOut, iconFor, tierImage, diveChart, distributionChart } from './presentation.mjs';

const $=id=>document.getElementById(id);
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const runtime=JSON.parse($('runtime-config').textContent);
const testMode=runtime.local&&new URLSearchParams(location.search).has('test');
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{/* Private browsing can limit storage. */}};
const settings={lowPower:false,colorblind:false,clearRejected:false,shareLink:true,buddy:'krill',...read('ok:settings',{})};
const scene=new Ocean($('ocean'),$('mascot')),sound=new Sound();
let today=null,game=null,phase='intro',busy=false,clockOffset=0,autoSent=false,lastTick=-1,review=null,currentScore=0,paused=false,dialogPausePending=null,clockAtServer=0,visualScore=0,scoreAnimation=null,promptExitTimer=null;
const now=()=>Date.now()+clockOffset+clockAtServer;
let flowVersion=0,gameRequest=null,homePending=null,resumePending=null,dropFrame=null,finishDrop=null;
const effectTimers=new Set();
function later(fn,ms){const version=flowVersion,id=setTimeout(()=>{effectTimers.delete(id);if(version===flowVersion)fn();},testMode?Math.min(ms,40):ms);effectTimers.add(id);return id;}
function cancelPresentation(){clearTimeout(promptExitTimer);cancelAnimationFrame(scoreAnimation);cancelAnimationFrame(dropFrame);scoreAnimation=dropFrame=null;finishDrop?.(false);finishDrop=null;for(const timer of effectTimers)clearTimeout(timer);effectTimers.clear();$('prompt-card').classList.remove('leaving');$('mascot').classList.remove('celebrate');$('score').classList.remove('slam');$('game').classList.remove('shake');document.querySelector('.flash').classList.remove('on');}
async function gameApi(path,data){const request=api(path,data);gameRequest=request;try{return await request;}finally{if(gameRequest===request)gameRequest=null;}}
function updateResume(){
 const button=$('resume-btn');button.hidden=!game;
 const label=game?.originalDate?(game.mode==='daily'?'Daily · ':'')+game.originalDate:game?.mode==='daily'?'Today':game?.mode==='practice'?'Practice':'';
 button.textContent=(game?.completed?'VIEW LAST RESULTS':'RESUME DIVE ▼')+(label?' · '+label:'');
}
function selectedEdition(){return $('archive-picker').hidden?'daily':$('archive-edition').value||'daily';}
function selectEdition(value){const select=$('archive-edition');if(Array.from(select.options).some(option=>option.value===value)){select.value=value;write('ok:edition',value);if(today?.date)write('ok:edition-date',today.date);updateEditionButton();}}
function updateEditionButton(){const value=selectedEdition(),daily=value==='daily';$('start-btn').textContent=daily?'▼ BEGIN DESCENT ▼':value==='random'?'▼ RANDOM DIVE ▼':'▼ ARCHIVE DIVE ▼';$('mode-daily').setAttribute('aria-pressed',String(daily));$('mode-random').setAttribute('aria-pressed',String(!daily));$('home-tagline').textContent=daily?'THE DAILY DIVE':value==='random'?'THE RANDOM DIVE':'THE HISTORICAL DIVE';$('home-subline').textContent=daily?'7 prompts · 25 seconds each · rarer answers sink deeper':'Explore the archive · unlimited practice · no daily score';}
function updateDailyControls(){
 const completed=!!today?.dailyCompleted,option=$('archive-edition').querySelector('option[value="daily"]');
 if(option){option.textContent=today?.dailyPending?'Today’s dive · pending':completed?'Today’s dive · completed':'Today’s dive';option.disabled=!!today?.dailyPending||(completed&&!!today?.archiveAvailable);}
 $('daily-results-btn').hidden=!completed||!today?.dailyRunId;$('daily-mode-caption').textContent=today?.dailyPending?'PENDING':completed?'COMPLETED':'TODAY';$('mode-daily').setAttribute('aria-label',completed?'View today’s completed dive':'Select daily dive');
 $('daily-status').hidden=!completed&&!today?.dailyPending;$('daily-status').textContent=today?.dailyPending?'Today’s dive is pending · historical practice is available.':completed?'Daily dive complete · a new challenge arrives at midnight Eastern.':'';
}
function markDailyComplete(runId){
 if(!today||!runId)return;
 const changed=!today.dailyCompleted;today.dailyCompleted=true;today.dailyRunId=runId;
 if(changed)write('ok:daily-change',Date.now());
 if(changed&&today.archiveAvailable)selectEdition('random');updateDailyControls();
}
let dailyRefresh=null,dailyDirty=false,dailyCheckedAt=0;
async function refreshDaily(){
 if(dailyRefresh)return dailyRefresh;
 dailyDirty=false;
 dailyRefresh=(async()=>{const next=await api('today'),previous=today;today=next;dailyCheckedAt=Date.now();
  $('day-number').textContent='DIVE #'+today.dayNumber;$('sample-note').hidden=!today.sample;
  const stored=read('ok:edition','daily'),day=read('ok:edition-date',null);
  if(today.archiveAvailable){const selection=today.dailyPending?'random':defaultDailySelection({completed:today.dailyCompleted,newDay:day!==today.date||previous?.dailyPending===true,previous:stored});selectEdition(selection);}
  updateDailyControls();return previous?.date!==today.date;
 })().catch(e=>{dailyDirty=true;throw e}).finally(()=>dailyRefresh=null);
 return dailyRefresh;
}
async function viewDailyResults(){
 if(busy||!today?.dailyRunId)return;busy=true;const version=++flowVersion;
 try{await homePending;const response=await gameApi('state?run='+encodeURIComponent(today.dailyRunId));if(version!==flowVersion)return;cancelPresentation();setGame(response);paused=false;await showResults();}catch(e){if(version===flowVersion){$('boot-error').textContent=e.message;$('boot-error').hidden=false;}}finally{if(version===flowVersion)busy=false;}
}

function track(name,props={}){
 const count=window.okMetric;
 if(!count)return;
 const mode=props.mode==='daily'?'daily':game?.originalDate?'historical':'practice';
 if(name==='Dive Started'&&!game.completed)count('Started:'+mode);
 if(name==='Dive Completed'){
   count('Completed:'+mode);
   count('Score:'+Math.floor(props.score/100)+'00');
 }
 if(name==='Answer Scored'){
   count('Round:'+props.round);
   count('Tier:'+(Object.hasOwn(TIERS,props.tier)?props.tier:'miss'));
 }
 if(name==='Result Copied')count('Feature:Copied');
 if(name==='Guide Opened')count('Feature:Guide');
}
async function api(path,data){
 try {
  const response=await fetch('/api/'+path,{credentials:'same-origin',cache:path==='archive'?'default':'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),signal:AbortSignal.timeout(15000)});
  const body=await response.json();if(!response.ok)throw new Error(body.error||'The signal is lost. Please retry.');return body;
 }catch(error){window.okMetric?.('Problem:API');throw error;}
}
function setPhase(value){const card=$('prompt-card'),exiting=value==='plunge'&&!card.hidden;clearTimeout(promptExitTimer);card.classList.toggle('leaving',exiting);if(exiting)promptExitTimer=setTimeout(()=>{if(phase==='plunge')card.hidden=true;},testMode?40:650);phase=value;if(value!=='answering'){document.body.classList.remove('timer-hot');if(document.activeElement===$('answer'))$('answer').blur();}document.body.dataset.phase=value;scene.setPhase(value);$('hero').hidden=false;$('intro').hidden=value!=='intro';if(value!=='intro')studioNotice.hidden=true;card.hidden=!exiting&&!['preview','answering'].includes(value);$('answer-dock').hidden=value!=='answering';$('preview-label').hidden=value!=='preview';$('landing').hidden=value!=='landed';$('next-wrap').hidden=value!=='landed';$('results').hidden=value!=='done';$('falling-answer').hidden=value!=='plunge';$('tier-ladder').hidden=value!=='plunge';}
function applySettings(){scene.lowPower=settings.lowPower;document.body.classList.toggle('low-power',settings.lowPower);document.body.classList.toggle('colorblind',settings.colorblind);document.querySelectorAll('[data-setting]').forEach(input=>input.checked=!!settings[input.dataset.setting]);sound.mute(!!settings.muted);$('mute-btn').setAttribute('aria-pressed',String(!!settings.muted));$('mute-btn').setAttribute('aria-label',settings.muted?'Turn sound on':'Turn sound off');$('mute-btn').innerHTML=`<svg viewBox="0 0 20 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><path d="M2 6h3l4-4v12l-4-4H2z"/>${settings.muted?'<path d="m12 5 5 6m0-6-5 6" stroke="currentColor" stroke-width="2"/>':'<path d="M11 6h2v4h-2zm4-3h2v10h-2z"/>'}</svg>`;$('mascot').dataset.buddy=settings.buddy;const buddy=buddyOptions.find(b=>b.id===settings.buddy)||buddyOptions[0];$('mascot').querySelector('img').src=buddy.src;$('mascot').querySelector('img').alt=buddy.name;syncBuddyGold();}
let secretBuddies=false;try{secretBuddies=allBuddiesUnlocked(localStorage)}catch{}
const buddyOptions=[{id:'krill',name:'The Krill',streak:0,src:'/assets/krill.svg'},{id:'schooler',name:'Schooler',streak:5,src:'/assets/schooler.svg'},{id:'rare',name:'Rare Squid',streak:14,src:'/assets/rare.svg'},{id:'deepcut',name:'Deep Cut Angler',streak:30,src:'/assets/deepcut.svg'},{id:'evil',name:'Evil Krill',streak:45,src:'/assets/evil.svg'},{id:'krill-gold',name:'Gold Krill',secret:true,src:'/assets/krill-gold.svg'}];
buddyOptions.push({id:'puffer',name:'Puffer',badges:10,src:'/assets/puffer.svg'},{id:'orb',name:'Boss Octopus',badges:49,src:'/assets/orb.svg'});
applySettings();
let tappedRun='',taps=0;
const receipt=installDiver({api,openDialog,read,write,wardrobe:openWardrobe});
function updateHud(){const results=game?.results||[];currentScore=results.reduce((s,r)=>s+r.score,0);$('score').textContent=Math.round(visualScore);$('depth').textContent=Math.round(scene.depth).toLocaleString('en-US')+'m';$('round-label').textContent=game?(game.completed?'DIVE COMPLETE':`PROMPT ${Math.min(7,game.round+1)} OF 7`):'SURFACE';document.querySelectorAll('#round-dots i').forEach((dot,i)=>{const r=results.find(r=>r.round===i);dot.className=r?'done':i===(game?.round??-1)?'active':'';dot.style.setProperty('--dot-color',r?'#ffd166':'#26364b')});}
function saveRun(atMenu=false){if(!game)return;write('ok:run',{runId:game.runId,date:game.date,mode:game.mode,completed:!!game.completed,atMenu});}
function setGame(value){game=value;if(value.mode==='daily'&&value.completed&&value.date===today?.date&&(!today?.dailySync||value.verifiedDaily))markDailyComplete(value.runId);else if(value.dailyCompleted&&value.dailyRunId&&today?.date===etDate())markDailyComplete(value.dailyRunId);clockOffset=0;clockAtServer=typeof game.serverNow==='number'?game.serverNow-Date.now():0;visualScore=game.results.reduce((sum,r)=>sum+r.score,0);saveRun();updateHud();updateResume();}
async function begin(practice=false,edition=selectedEdition()){
 if(busy)return;busy=true;const version=++flowVersion;cancelPresentation();$('start-btn').disabled=true;$('boot-error').hidden=true;
 try{
  await homePending;if(version!==flowVersion)return;
  if(today&&Date.now()>=today.resetsAt){const changed=await refreshDaily();if(changed&&!practice)edition=selectedEdition();}
  if(version!==flowVersion)return;
  const payload=diveStartRequest(edition,practice);
  await sound.init();if(version!==flowVersion)return;
  let response=await gameApi('start',payload);
  if(version!==flowVersion)return;
  if(response.pausedAt)response=await gameApi('pause',{runId:response.runId,paused:false});
  if(version!==flowVersion)return;
  setGame(response);paused=false;sound.event('begin');scene.targetActive=1;review=null;
  await displayGame();track('Dive Started',{mode:game.mode,day:game.dayNumber});
 }catch(e){if(version===flowVersion){setPhase('intro');$('boot-error').textContent=e.message;$('boot-error').hidden=false;}}
 finally{if(version===flowVersion){busy=false;$('start-btn').disabled=false;}}
}
async function displayGame(){
 if(game.completed){await showResults();return;}
 if(game.roundStart===null&&game.results.length){const last=game.results.at(-1);scene.setDepth(currentScore*10);showLanding({...last,promptText:game.prompts[last.round]?.text},currentScore);}
 else showRound();
}
async function resumeDive(restore=false){if(!restore)window.okMetric?.('Feature:Resume');
 if(busy)return;busy=true;const version=++flowVersion;$('boot-error').hidden=true;
 try{
  await homePending;if(version!==flowVersion||!game)return;
  if(restore!==true)await sound.init();let response=await gameApi('state?run='+encodeURIComponent(game.runId));
  if(version!==flowVersion)return;
  if(response.pausedAt)response=await gameApi('pause',{runId:response.runId,paused:false});
  if(version!==flowVersion)return;
  cancelPresentation();setGame(response);paused=false;await displayGame();
 }catch(e){if(version===flowVersion){$('boot-error').textContent=e.message;$('boot-error').hidden=false;}}
 finally{if(version===flowVersion)busy=false;}
}
function returnToMenu(){window.okMetric?.('Feature:Menu');
 const previousHome=homePending,pending=gameRequest,pausePending=dialogPausePending,resuming=resumePending,snapshot=game,version=++flowVersion;
 cancelPresentation();busy=false;paused=true;autoSent=false;
 setPhase('intro');checkDaily();scene.fx=null;scene.roundIndex=0;scene.setDepth(0);scene.particles=[];
 delete document.body.dataset.tier;document.body.classList.remove('timer-hot');
 $('answer').blur();$('answer-status').textContent='';$('start-btn').disabled=false;
 $('guide').open=false;document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 saveRun(true);updateResume();$('start-btn').focus({preventScroll:true});
 // Finish any accepted submission, then pause its authoritative run. Navigation
 // happens immediately; late responses never start another animation.
 homePending=(async()=>{
  let saved=snapshot;
  try{
   if(previousHome)await previousHome;
   if(pending){try{const response=await pending;saved=response.state|| (response.runId?response:saved);}catch{}}
   if(pausePending)await pausePending;
   if(resuming)await resuming;
   if(!saved)return;
   saved=await api('pause',{runId:saved.runId,paused:true});
   // A new start/resume awaits this promise and can use the saved snapshot.
   if(game===snapshot||flowVersion===version){setGame(saved);saveRun(true);}
  }catch(e){if(phase==='intro'){$('boot-error').textContent='Returned to menu, but the dive could not be paused. '+e.message;$('boot-error').hidden=false;}}
 })();
}

function showRound(){cancelPresentation();saveRun();setPhase('preview');syncBuddyGold();$('submit-btn').textContent='DIVE';autoSent=false;lastTick=-1;$('answer-status').textContent='';$('answer-status').className='answer-status';const p=game.prompts[game.round];$('prompt-number').textContent=`PROMPT ${game.round+1} OF 7`;$('prompt-text').textContent=p.text;$('answer').value=read('ok:draft:'+game.runId+':'+game.round,'');$('answer').disabled=true;$('submit-btn').disabled=true;scene.setDepth(currentScore*10);scene.roundBase=currentScore*10;scene.roundIndex=game.round;scene.round(currentScore*10);tick();}
async function submit(timeout=false){if(!game||busy||!['preview','answering'].includes(phase)||paused)return;const raw=$('answer').value.trim();if(!raw&&!timeout)return;const elapsed=now()-game.roundStart;busy=true;const version=flowVersion;$('submit-btn').disabled=true;try{const response=await gameApi('answer',{runId:game.runId,round:game.round,answer:raw,timeout,buddy:settings.buddy,poked:tappedRun===game.runId&&taps>=20});if(version!==flowVersion)return;if(response.rejected){window.okMetric?.('Feature:Rejected');$('answer-status').className='answer-status';$('answer-status').textContent=response.message;sound.event('reject');$('answer').classList.remove('shake');void $('answer').offsetWidth;$('answer').classList.add('shake');if(settings.clearRejected)$('answer').value='';}else if(response.alreadyScored){setGame(response.state);if(game.completed)await showResults();else if(game.roundStart===null)showLanding(game.results.at(-1));else showRound();}else{const oldScore=currentScore;setGame(response.state);sound.event('submit');{const rect=$('answer').getBoundingClientRect();for(let i=0;i<12;i++)scene.typeAt(rect.left+Math.random()*rect.width,rect.top+Math.random()*rect.height,1);}if(timeout)window.okMetric?.('Feature:Timeout');
window.okMetric?.('Time:'+(elapsed<5000?'0-5s':elapsed<10000?'5-10s':elapsed<20000?'10-20s':'20s+'));
track('Answer Scored',{mode:game.mode,round:response.result.round+1,tier:response.result.tier||'miss'});if(game.results.length===7)track('Dive Completed',{mode:game.mode,score:game.results.reduce((sum,r)=>sum+r.score,0)});
await plunge(response.result,oldScore);}}catch(e){if(version===flowVersion){$('answer-status').textContent=e.message;$('answer-status').className='answer-status';}}finally{if(version===flowVersion)busy=false;if(version===flowVersion&&phase==='answering'){$('submit-btn').disabled=!$('answer').value.trim();focusAnswer($('answer'));}}}
function animateScore(from,to,gold=false){
  if(scoreAnimation)cancelAnimationFrame(scoreAnimation);
  const started=performance.now(),version=flowVersion,duration=testMode||scene.reduced?1:gold?1000:600;
  const frame=t=>{if(version!==flowVersion)return;const p=Math.min(1,(t-started)/duration),e=1-(1-p)**4;visualScore=from+(to-from)*e;$('score').textContent=Math.round(visualScore);if(p<1)scoreAnimation=requestAnimationFrame(frame);else{visualScore=to;if(gold){$('score').classList.add('slam');later(()=>$('score').classList.remove('slam'),520);}}};
  scoreAnimation=requestAnimationFrame(frame);
}
async function plunge(result,oldScore){
  const version=flowVersion;cancelPresentation();setPhase('plunge');document.body.dataset.tier=result.tier||'miss';visualScore=oldScore;updateHud();scene.roundIndex=game.round;
  const fall=$('falling-answer'),ladder=$('tier-ladder');fall.textContent=result.answer?`“${result.answer.toUpperCase()}”`:'';fall.style.color=TIERS[result.tier]?.color||'#7d93b8';fall.style.setProperty('--chip-color',TIERS[result.tier]?.color||'#7d93b8');
  ladder.innerHTML=result.tier?Object.entries(TIERS).map(([id,t])=>`<div class="tier-line" data-tier="${id}" data-score="${t.score}" style="--line-color:${t.color}"><span>${tierImage(id)}${t.name.toUpperCase()} · ${t.score}</span></div>`).join(''):'';
  scene.startDrop();const duration=testMode?80:scene.reduced?1:DROP_MS[result.tier||'miss'],began=performance.now();let lastPassed=-1;
  if(result.tier)sound.event('sink');else{sound.event('miss');$('game').classList.add('shake');later(()=>$('game').classList.remove('shake'),500);}
  const completed=await new Promise(resolve=>{finishDrop=resolve;const frame=t=>{if(version!==flowVersion){resolve(false);return;}const p=Math.min(1,(t-began)/duration),e=chipMotion(result.tier,p,scene.reduced).progress;scene.drop(oldScore*10,result,p);const {sway,tilt}=chipMotion(result.tier,p,scene.reduced);scene.chipX=scene.layout().center+sway;scene.chipY=scene.layout().height/2-60;fall.style.transform=`translate3d(${sway}px,0,0) translate(-50%,-50%) rotate(${tilt}deg)`;fall.style.top=scene.chipY+'px';
    const travelled=90+(result.score*10-90)*e;Array.from(ladder.children).forEach((line,i)=>{if(travelled>=Number(line.dataset.score)*10-4&&!line.classList.contains('active')){line.classList.add('active');if(i>lastPassed){sound.event('tier');lastPassed=i;}}});
    if(p<1)dropFrame=requestAnimationFrame(frame);else{scene.cameraDepth=scene.cameraTarget;finishDrop=null;resolve(true);}};dropFrame=requestAnimationFrame(frame);});
  if(completed&&version===flowVersion)showLanding(result,oldScore);
}
function showLanding(result,oldScore=currentScore-result.score){
  saveRun();setPhase('landed');scene.depth=currentScore*10;const tier=TIERS[result.tier];document.body.dataset.tier=result.tier||'miss';document.documentElement.style.setProperty('--tier',tier?.color||'#7d93b8');
  const icon=$('land-icon');icon.hidden=!tier;icon.src='/assets/'+(iconFor(result.tier)||'plankton')+'.svg';icon.style.visibility=result.tier==='krillion'?'hidden':'visible';
  $('land-tier').textContent=tier?.name.toUpperCase()||'NOTHING LANDED';$('land-answer').textContent=result.answer?`“${result.answer}”`:'—';$('land-points').innerHTML=`<b>+${result.score} PTS</b>${result.score?' · sink '+(result.score*10).toLocaleString('en-US')+'m':''}`;
  $('land-quip').textContent=result.quip||tier?.blurb||(result.rawAnswer?'never made it onto the reef.':'the clock beat you to it.');$('next-btn').textContent=game.completed?'SURFACE ▲':'DESCEND ▼';
  if(tier)sound.event(result.tier);scene.target=currentScore*10;scene.roundIndex=game.round;
  if(!scene.fx)scene.fx={tier:result.tier,progress:1};
  scene.moveCamera(currentScore*10+30,testMode?1:500);
  const gold=result.tier==='krillion';visualScore=oldScore;
  if(gold){$('mascot').classList.remove('celebrate');void $('mascot').offsetWidth;$('mascot').classList.add('celebrate');later(()=>$('mascot').classList.remove('celebrate'),1250);scene.goldLandAt=performance.now();later(()=>{if(phase!=='landed'||game?.results.at(-1)?.round!==result.round)return;syncBuddyGold();scene.burst('#ffd166',42);animateScore(oldScore,currentScore,true);},testMode?20:1000);}else animateScore(oldScore,currentScore);
  if(['rare','tooclever'].includes(result.tier)){$('game').classList.add('shake');later(()=>$('game').classList.remove('shake'),500);}
  if(result.score>=60){scene.burst(tier.color,result.score===100?36:22);document.querySelector('.flash').style.background=tier.color;document.querySelector('.flash').classList.remove('on');void document.querySelector('.flash').offsetWidth;document.querySelector('.flash').classList.add('on');}
  if(!gold)syncBuddyGold();updateHud();
}
async function next(){
 if(busy||!game)return;busy=true;const version=flowVersion;
 try{
  if(game.completed){sound.event('surface');const duration=Math.min(9000,Math.max(2500,(currentScore*10+30)*3));scene.moveCamera(-45,testMode?1:duration,easeOut);await showResults();return;}
  const data=await gameApi('next',{runId:game.runId});if(version!==flowVersion)return;
  sound.event('begin');setGame(data);showRound();
 }catch(e){if(version===flowVersion)$('land-quip').textContent=e.message;}
 finally{if(version===flowVersion)busy=false;}
}
function syncBuddyGold(){const gold=game?.results.some(r=>r.tier==='krillion');$('mascot').classList.toggle('gold',!!gold||settings.buddy==='krill-gold');if(settings.buddy==='krill')$('mascot').querySelector('img').src=gold?'/assets/krill-gold.svg':'/assets/krill.svg';}
function historyStats(){const history=read('ok:history',{}),daily=Object.values(Object.fromEntries(Object.entries(history).filter(([k,r])=>r.mode==='daily'&&(!history['live:'+r.date]||k.startsWith('live:'))))).sort((a,b)=>a.date.localeCompare(b.date));let bestStreak=0,streak=0,last=null;for(const r of daily){streak=last&&Date.parse(r.date)-Date.parse(last)===86400000?streak+1:1;bestStreak=Math.max(bestStreak,streak);last=r.date;}const diff=last?(Date.parse(etDate())-Date.parse(last))/86400000:Infinity;const current=diff<=1?streak:0;return{history,daily,played:daily.length,current,bestStreak,best:Math.max(0,...daily.map(r=>r.score)),average:daily.length?Math.round(daily.reduce((s,r)=>s+r.score,0)/daily.length):0};}
function storeHistory(){const history=read('ok:history',{}),key=game.mode==='daily'?(game.verifiedDaily?'live:':'')+game.date:game.runId;history[key]={date:game.date,dayNumber:game.dayNumber,mode:game.mode,score:currentScore,results:game.results};write('ok:history',history);}
function chart(results){return diveChart(results,escape);}
function postScoreButton(dive) {
  if (!dive.completed || !dive.leaderboard) return '';
  const {mode,edition,posted} = dive.leaderboard;
  if (posted) return '<button class="quiet" disabled>Score posted ✓</button>';
  return `<button class="quiet" id="post-result" aria-haspopup="dialog" data-run-id="${escape(dive.runId)}" data-score="${dive.score}" data-mode="${escape(mode)}" data-edition="${escape(edition)}">Post score</button>`;
}
async function showResults(){const version=flowVersion,runId=game.runId;saveRun();setPhase('done');visualScore=currentScore;syncBuddyGold();scene.setDepth(0);review=null;storeHistory();const band=bandFor(currentScore),stats=historyStats();document.documentElement.style.setProperty('--tier',TIERS[band.tier].color);$('results').innerHTML=`<header class="result-header"><span class="result-brand">OPENKRILLION</span><span>${game.mode==='practice'?'Practice · ':''}Dive #${game.dayNumber} complete</span></header><div class="result-score"><strong>${currentScore}</strong><span>-${(currentScore*10).toLocaleString('en-US')}m</span></div><button id="xp-receipt" aria-haspopup="dialog">View achievements →</button><div class="distribution" id="distribution"><p>Sounding this ocean’s depths…</p></div><p class="rule">DIVE LOG · DEEPER = RARER</p>${chart(game.results)}<p class="rule">THE BEARING</p><ul class="band-list">${BANDS.map(b=>`<li class="${b===band?'current':''}">${tierImage(b.tier)}<span class="band-range" style="color:${TIERS[b.tier].color}">${b.min}${b.min===450?'+':'–'+b.max}</span><span>${b.name}. ${b.text}</span></li>`).join('')}</ul><div class="share-actions">${postScoreButton(game)}<button class="quiet" id="copy-result">Copy result</button>${navigator.share?'<button class="quiet" id="native-share">Share…</button>':''}</div><div class="actions"><button class="quiet" data-action="home">RETURN TO MENU</button><button class="quiet" data-action="practice">KEEP DIVING ∞</button><button class="quiet" data-action="logbook">LOGBOOK ⟲</button><button class="quiet" data-action="guide">GUIDE & DOCS →</button></div><a href="/party.html" class="result-party-link">TRY PUFFER PARTY ▸ · PLAY WITH FRIENDS</a><p class="rule">THE CATCH · TAP A ROUND FOR EVERY ANSWER</p><ul class="answer-review">${game.results.map((r,i)=>`<li><button class="review-toggle" aria-expanded="false" data-review="${i}" style="--dot-color:${TIERS[r.tier]?.color||'#43556b'}"><span class="review-number">${i+1}</span><i class="review-dot">${tierImage(r.tier)}</i><span class="review-question">${escape(game.prompts[i].text)}<small>${escape(r.answer||'—')}</small></span><span class="review-points">${r.score}</span><span class="review-sign">+</span></button><div class="review-expanded" hidden></div></li>`).join('')}</ul><p class="rule">LOGBOOK</p><p class="logbook-line">streak ${stats.current} · played ${stats.played} · avg ${stats.average} · best ${stats.best}</p><p class="reset-countdown" id="reset-countdown"></p><form class="suggestion" id="suggestion-form"><label for="suggestion">got an idea for a question? tell us what to ask</label><div><input id="suggestion" placeholder="name a type of cloud…" maxlength="1000"><button class="quiet" type="submit">submit</button></div><p class="muted" id="suggestion-status"></p></form><div><p class="muted">how was that dive? 1 = meh · 5 = great</p><div class="rating" role="group" aria-label="Rate your dive">${[1,2,3,4,5].map(n=>`<button data-rating="${n}" aria-pressed="false" aria-label="${n} out of 5">${n}</button>`).join('')}</div><p class="muted" id="rating-status"></p></div><footer class="original-footer result-footer"><p>one in a krillion. Open source. Open ocean.</p><nav><a href="https://github.com/VulcanEon/openkrillion.com-service" target="_blank" rel="noopener noreferrer">GitHub ↗</a><a href="https://github.com/VulcanEon/openkrillion.com-service/issues" target="_blank" rel="noopener noreferrer">Report a bug</a><a href="/privacy">Privacy</a><a href="/about">About</a><button class="text-button" data-action="guide">AI & Agent Docs</button></nav><p class="independent">Independent Krillion-inspired game. Not affiliated with krillion.io.</p></footer>`;$('results').scrollTop=0;void receipt(runId);updateHud();try{const loaded=await api('review?run='+encodeURIComponent(runId));if(version!==flowVersion||game?.runId!==runId||phase!=='done')return;review=loaded;const d=$('distribution');if(review.betterThan===null||game.mode!=='daily'){d.innerHTML=distributionChart([],currentScore,0)+`<p>${game.mode==='practice'?'Practice dive · your daily score stays unchanged.':'YOUR SCORE · MORE DAILY DIVES NEEDED FOR COMPARISON'}</p>`;}else{d.innerHTML=distributionChart(review.dist,currentScore,review.population)+`<p>BETTER THAN ${review.betterThan}% OF ${review.population} OTHER OPENKRILLION DIVERS</p>`;}}catch{if(version===flowVersion&&phase==='done')$('distribution').innerHTML='<p>Comparison temporarily unavailable. Your score is saved.</p>';}}
function resultText(){let text=shareText(game.dayNumber,game.results);text=text.replace('\nhttps://openkrillion.com',settings.shareLink?'\n'+location.origin:'');if(game.mode==='practice')text=text.replace('OpenKrillion #','OpenKrillion practice #');return text;}
async function copyResult(button){try{await navigator.clipboard.writeText(resultText());button.textContent='Copied ✓';track('Result Copied',{score:currentScore});setTimeout(()=>button.textContent='Copy result',2200);}catch{button.textContent='Select and copy below';const box=document.createElement('textarea');box.value=resultText();box.readOnly=true;box.style.width='100%';button.parentElement.after(box);box.select();}}
async function expandReview(button){window.okMetric?.('Feature:Review');const version=flowVersion,runId=game.runId;const i=Number(button.dataset.review),box=button.nextElementSibling,open=button.getAttribute('aria-expanded')==='true';button.setAttribute('aria-expanded',String(!open));button.querySelector('.review-sign').textContent=open?'+':'−';box.hidden=open;if(open)return;if(!review){box.innerHTML='<p class="muted">Loading accepted answers…</p>';try{const loaded=await api('review?run='+encodeURIComponent(runId));if(version!==flowVersion||game?.runId!==runId)return;review=loaded;}catch{box.innerHTML='<p class="muted">Could not load answers. Close and try again.</p>';return;}}if(review.archived){renderArchiveReview(box,i);return;}const answers=review.prompts[i].answers,own=game.results[i].answer;box.innerHTML=`${answers.length>30?'<input class="search-answers" aria-label="Search accepted answers" placeholder="search '+answers.length+' answers…">':''}<ul class="review-list">${answers.map(a=>`<li data-answer="${escape(a.answer.toLowerCase())}" style="color:${TIERS[a.tier].color}"><span>${escape(a.answer)}${a.answer===own?'<b class="you">YOU</b>':''}${a.quip?'<small>'+escape(a.quip)+'</small>':''}</span><span>+${a.score}</span></li>`).join('')}</ul>`;}
function openLogbook(){window.okMetric?.('Feature:Logbook');const s=historyStats();$('logbook-content').innerHTML=`<div class="stats-grid"><div><strong>${s.current}</strong><span>Current streak</span></div><div><strong>${s.bestStreak}</strong><span>Best streak</span></div><div><strong>${s.played}</strong><span>Daily dives</span></div><div><strong>${s.best}</strong><span>Best daily score</span></div></div><ul class="history-list">${Object.values(s.history).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30).map(r=>`<li><span>${escape(r.date)} <small>${r.mode}</small></span><span>${r.score} pts · ${r.score*10}m</span></li>`).join('')||'<li>Your next dive starts your logbook.</li>'}</ul>`;openDialog('logbook-dialog');}
function openWardrobe(){
 window.okMetric?.('Feature:Wardrobe');
 const best=historyStats().bestStreak,earned=read('ok:medal-count',0);
 try{secretBuddies=secretBuddies||allBuddiesUnlocked(localStorage)}catch{}
 $('buddy-unlock-note').hidden=!secretBuddies;
 // Keep the original six-buddy secret. Extra achievement buddies join the
 // wardrobe when earned and are previewed in Profile / Rewards until then.
 $('buddy-list').innerHTML=buddyOptions.filter(b=>b.badges?earned>=b.badges:!b.secret||secretBuddies||earned>=25).map(b=>{
   const available=!!b.badges||secretBuddies||b.secret||best>=b.streak;
   return `<button data-buddy="${b.id}" aria-pressed="${settings.buddy===b.id}" ${available?'':'disabled'}><img src="${b.src}" alt=""><span>${b.name}</span><small>${available?'Unlocked':b.streak+'-day streak'}</small></button>`;
 }).join('');
 openDialog('wardrobe-dialog');
}
bindBuddyUnlock($('unlock-banner'),{enabled:()=>phase==='intro',onUnlock:()=>{secretBuddies=true;openWardrobe();$('unlock-banner').classList.add('buddy-unlocked');try{scene.burst('#ffd166',42)}catch{}void sound.init().then(()=>sound.event('krillion')).catch(()=>{})}});
async function pauseGame(){
 if(!game||!['preview','answering'].includes(phase)||paused)return;
 const version=flowVersion,rid=game.runId;paused=true;
 const request=api('pause',{runId:rid,paused:true});dialogPausePending=request;
 try{const state=await request;if(version===flowVersion&&game?.runId===rid)setGame(state);}
 catch{if(version===flowVersion)paused=false;}
 finally{if(dialogPausePending===request)dialogPausePending=null;}
}
async function resumeGame(){
 if(phase==='intro'||document.querySelector('dialog[open]')||$('guide').open||!paused||!game||resumePending)return;
 const version=flowVersion,rid=game.runId;
 const request=(async()=>{if(dialogPausePending)await dialogPausePending;if(version!==flowVersion)return;return api('pause',{runId:rid,paused:false});})();resumePending=request;
 try{const resumed=await request;if(version!==flowVersion||!resumed||game?.runId!==rid)return;setGame(resumed);paused=false;tick();}
 catch{if(version===flowVersion)$('answer-status').textContent='Could not resume. Reopen the menu and try again.';}
 finally{if(resumePending===request)resumePending=null;}
}
function openDialog(id){if(id==='settings-dialog')window.okMetric?.('Feature:Settings');document.querySelectorAll('dialog[open]').forEach(d=>d.close());$(id).showModal();void pauseGame();}
function openGuide(){document.querySelectorAll('dialog[open]').forEach(d=>d.close());$('guide').open=true;void pauseGame();track('Guide Opened');}
function closeGuide(){$('guide').open=false;void resumeGame();}
function doAction(action){
 if(action==='home'){returnToMenu();return;}
 if(action==='daily'||action==='practice'){
  returnToMenu();if(action==='daily'){if(today?.dailyPending){void refreshDaily().catch(()=>{});return;}const edition=today?.dailyCompleted&&today.archiveAvailable?'random':'daily';selectEdition(edition);void begin(false,edition);}else if(today?.dailyCompleted&&today.archiveAvailable){selectEdition('random');void begin(true,'random');}else void begin(true);return;
 }
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 if(action==='guide')openGuide();if(action==='settings')openDialog('settings-dialog');if(action==='logbook')openLogbook();
}
function tick(){if(game&&['preview','answering'].includes(phase)&&!paused){const remaining=game.roundStart+ROUND_MS-now();if(now()<game.roundStart){const count=Math.max(1,Math.ceil((game.roundStart-now())/1000));$('preview-label').textContent=`descending · the clock starts in ${count}`;$('timer-number').textContent=count;document.documentElement.style.setProperty('--time',1);}else{if(phase==='preview'){setPhase('answering');$('answer').disabled=false;$('preview-label').textContent='';focusAnswer($('answer'));}$('submit-btn').disabled=busy||!$('answer').value.trim();const seconds=Math.max(0,Math.ceil(remaining/1000));document.body.classList.toggle('timer-hot',remaining<=3050);$('timer-number').textContent=seconds;document.documentElement.style.setProperty('--time',Math.max(0,remaining/ROUND_MS));document.documentElement.style.setProperty('--urgency',seconds<=3&&!scene.reduced?(1-seconds/4)*(.35+Math.sin(Date.now()*.012)*.2):0);if(seconds>0&&seconds<=3&&seconds!==lastTick){sound.event('tick');lastTick=seconds;}if(remaining<=0&&!autoSent&&!busy){autoSent=true;void submit(true);}}}else document.documentElement.style.setProperty('--urgency',0);if($('reset-countdown')&&game){const d=Math.max(0,(game.resetsAt-Date.now())/1000),h=Math.floor(d/3600),m=Math.floor(d%3600/60),s=Math.floor(d%60);$('reset-countdown').textContent=`next dive in ${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;}if(game)$('depth').textContent=Math.round(scene.depth).toLocaleString('en-US')+'m';}
$('archive-edition').addEventListener('change',()=>selectEdition(selectedEdition()));
$('mode-daily').onclick=()=>{if(today?.dailyCompleted&&today.archiveAvailable)void viewDailyResults();else if(today?.dailyPending)void refreshDaily().catch(()=>{});else selectEdition('daily')};$('mode-random').onclick=()=>selectEdition('random');
$('daily-results-btn').addEventListener('click',viewDailyResults);
const studioNotice = $('studio-notice');
if (!read('ok:studio-notice-seen', false)) {
  studioNotice.hidden = false;
  write('ok:studio-notice-seen', true);
  studioNotice.querySelector('button').onclick = () => { studioNotice.hidden = true; };
}
$('player-games-btn').addEventListener('click',()=>openDialog('player-games-dialog'));
$('resume-btn').addEventListener('click',resumeDive);$('start-btn').addEventListener('click',()=>begin(false));$('practice-btn').addEventListener('click',()=>begin(true));$('menu-btn').addEventListener('click',()=>openDialog('menu-dialog'));$('settings-btn').addEventListener('click',()=>openDialog('settings-dialog'));$('wardrobe-btn').addEventListener('click',openWardrobe);$('logbook-btn').addEventListener('click',openLogbook);$('guide-btn').addEventListener('click',openGuide);$('close-guide').addEventListener('click',closeGuide);$('guide').addEventListener('toggle',()=>{$('guide').open?void pauseGame():void resumeGame()});$('next-btn').addEventListener('click',next);
$('mute-btn').addEventListener('click',async()=>{await sound.init();settings.muted=!settings.muted;write('ok:settings',settings);applySettings();});$('mascot').addEventListener('click',async()=>{if(game&&!game.completed&&phase!=='intro'){
 if(tappedRun!==game.runId){tappedRun=game.runId;taps=0}
 taps++;
}await sound.init();sound.event('blub');$('mascot').classList.remove('poked');void $('mascot').offsetWidth;$('mascot').classList.add('poked');setTimeout(()=>$('mascot').classList.remove('poked'),1000)});
$('answer-form').addEventListener('submit',e=>{e.preventDefault();void submit(false)});$('answer').addEventListener('input',()=>{if(!game)return;const r=$('answer').getBoundingClientRect();scene.typeAt(r.left+14+Math.min(11*$('answer').value.length,r.width-28),r.top+5);write('ok:draft:'+game.runId+':'+game.round,$('answer').value);$('answer-status').textContent='';tick()});
document.addEventListener('click',e=>{const close=e.target.closest('[data-close]');if(close)close.closest('dialog').close();const action=e.target.closest('[data-action]');if(action)doAction(action.dataset.action);const r=e.target.closest('[data-review]');if(r)void expandReview(r);const copy=e.target.closest('#copy-result');if(copy)void copyResult(copy);if(e.target.closest('#native-share'))navigator.share?.({text:resultText()}).catch(()=>{});const buddy=e.target.closest('#buddy-list button[data-buddy]');if(buddy&&!buddy.disabled){settings.buddy=buddy.dataset.buddy;write('ok:settings',settings);applySettings();openWardrobe()}const rating=e.target.closest('[data-rating]');if(rating){api('feedback',{kind:'rating',text:rating.dataset.rating}).then(()=>{document.querySelectorAll('[data-rating]').forEach(b=>b.setAttribute('aria-pressed',String(b===rating)));$('rating-status').textContent='Thanks for the feedback.'}).catch(err=>$('rating-status').textContent=err.message)}});
document.addEventListener('change',e=>{if(e.target.matches('[data-setting]')){settings[e.target.dataset.setting]=e.target.checked;write('ok:settings',settings);applySettings()}});
document.addEventListener('input',e=>{if(e.target.matches('.search-answers')&&!e.target.closest('form')){const text=e.target.value.toLowerCase();e.target.nextElementSibling.querySelectorAll('li').forEach(li=>li.hidden=!li.dataset.answer.includes(text));}});
document.addEventListener('submit',e=>{if(e.target.id==='suggestion-form'){e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;api('feedback',{kind:'suggestion',text:$('suggestion').value}).then(()=>{$('suggestion-status').textContent='Thanks — noted.';$('suggestion').value=''}).catch(err=>$('suggestion-status').textContent=err.message).finally(()=>button.disabled=false)}});
document.querySelectorAll('dialog').forEach(d=>{d.addEventListener('close',()=>void resumeGame());d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}})});
$('export-history').addEventListener('click',()=>{const blob=new Blob([JSON.stringify(read('ok:history',{}),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='openkrillion-history.json';a.click();URL.revokeObjectURL(url)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('guide').open)closeGuide();if(e.key.toLowerCase()==='f'&&!['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)&&!e.ctrlKey&&!e.metaKey){if(document.fullscreenElement)document.exitFullscreen?.();else $('game').requestFullscreen?.().catch(()=>{})}});
installViewport();
window.render_game_to_text=()=>JSON.stringify({phase,prompt:game?.prompts[game.round]?.text||null,round:game?.round??0,totalRounds:7,score:Math.round(visualScore),targetScore:currentScore,depth:Math.round(scene.depth),targetDepth:scene.target,cameraDepth:Math.round(scene.cameraDepth),effect:scene.fx?.tier||null,seconds:game?Math.max(0,Math.ceil((game.roundStart+ROUND_MS-now())/1000)):null,results:game?.results.map(r=>({answer:r.answer,tier:r.tier,score:r.score}))||[],draft:$('answer').value,mode:game?.mode||'daily',paused,sound:{supported:!!(window.AudioContext||window.webkitAudioContext),state:sound.ac?.state||'not-started',muted:sound.muted},coordinates:'origin at top-left, x rightward, y downward; depth in metres',lowPower:settings.lowPower});
window.advanceTime=async ms=>{if(!runtime.local)return;clockOffset+=Math.max(0,ms);scene.time+=ms/1000;scene.depth=scene.target;scene.active=scene.targetActive;scene.cameraDepth=scene.cameraTarget;scene.cameraJob=null;scene.draw();tick();await new Promise(r=>setTimeout(r,0));};
setInterval(tick,80);
(async()=>{
 const version=flowVersion;
 try{
  await refreshDaily();void loadHistoricalOptions();
  const saved=read('ok:run',null);
  if(saved?.runId&&(saved.date===today.date||saved.mode==='practice'||saved.completed===false)){
   try{
    const response=await api('state?run='+encodeURIComponent(saved.runId));if(version!==flowVersion)return;
    setGame(response);
    if(saved.atMenu||saved.mode==='daily'&&saved.date!==today.date){paused=!!game.pausedAt;saveRun(true);updateResume();return;}
    await resumeDive(true);
   }catch{if(version===flowVersion)write('ok:run',null);}
  }
 }catch(e){$('boot-error').textContent=e.message;$('boot-error').hidden=false;}
})();

async function renderArchiveReview(box,round){
  const runId=game.runId,own=game.results[round].answer;
  box.replaceChildren();
  const field=document.createElement('input');field.className='search-answers';field.placeholder='Search accepted answers';field.setAttribute('aria-label','Search accepted answers');
  const form=document.createElement('form'),search=document.createElement('button');search.className='quiet';search.textContent='Search';form.append(field,search);
  const list=document.createElement('ul');list.className='review-list';
  const more=document.createElement('button');more.className='quiet';more.textContent='Load more answers';more.hidden=true;
  const status=document.createElement('p');status.className='muted';box.append(form,list,status,more);
  let offset=0,q='',loading=false,version=0;
  async function load(reset=false){
    if(reset){version++;offset=0;q=field.value.trim();list.replaceChildren();loading=false;}
    if(loading||offset===null)return;
    const token=version;loading=true;more.disabled=true;status.textContent='Loading…';
    try{
      const page=await api('review?run='+encodeURIComponent(runId)+'&round='+round+'&offset='+offset+'&q='+encodeURIComponent(q));
      if(token!==version||game?.runId!==runId)return;
      for(const a of page.answers){const li=document.createElement('li'),name=document.createElement('span'),points=document.createElement('span');li.style.color=TIERS[a.tier].color;name.textContent=a.answer+(a.answer===own?' (YOU)':'');points.textContent='+'+a.score;li.append(name,points);list.append(li);}
      offset=page.nextOffset;more.hidden=offset===null;status.textContent=list.children.length?list.children.length.toLocaleString()+' answers shown':'No matching answers';
    }catch(e){if(token===version){status.textContent=e.message;more.hidden=false;}}
    finally{if(token===version){loading=false;more.disabled=false;}}
  }
  form.onsubmit=e=>{e.preventDefault();void load(true);};more.onclick=()=>void load();await load();
}

async function loadHistoricalOptions(){
 try{
  const a=await api('archive');if(!a.editions?.length)return;
  const select=$('archive-edition'),wanted=new URLSearchParams(location.search).get('archive');
  select.replaceChildren(new Option('Today’s dive','daily'),new Option('Random historical dive','random'),...a.editions.map(e=>new Option(e.date+' · '+e.answers.toLocaleString()+' answers',e.date)));
  const choice=preferredEdition(a.editions,wanted,read('ok:edition','daily'));
  $('archive-picker').hidden=false;$('mode-random').disabled=false;selectEdition(today?.dailyPending?'random':defaultDailySelection({completed:!!today?.dailyCompleted,previous:choice}));updateDailyControls();
 }catch{}
}

// An open menu updates after midnight or when another tab completes the daily.
function checkDaily(force=false){
 // A cross-tab completion can arrive while a different game is active.
 // Keep the invalidation until the menu can use it, even on a failed read.
 if(force)dailyDirty=true;
 if(document.hidden||phase!=='intro'||busy||!today)return;
 if(dailyDirty||today.dailyPending||!today.verifiedDaily||Date.now()>=today.resetsAt||Date.now()-dailyCheckedAt>=300000)void refreshDaily().catch(()=>{});
}
addEventListener('storage',e=>{if(e.key==='ok:daily-change')checkDaily(true)});
addEventListener('pageshow',e=>{if(e.persisted)checkDaily(true)});
setInterval(checkDaily,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkDaily(true)});

window.okPlay=()=>[phase==='intro'?'Browsing':phase==='done'?'Results':paused?'Paused':
  game?.mode==='daily'?'Daily':game?.originalDate?'Historical':'Practice',''];

const onlineCount=document.getElementById('online-count');
// The normal control pulse carries the same public count. Keep the GET
// fallback for opted-out tabs, older servers and missed pulses.
let onlineAt=-Infinity;
window.okOnlineCount=online=>{
 if(!onlineCount||document.hidden||phase!=='intro'||!Number.isSafeInteger(online))return;
 onlineAt=performance.now();
 onlineCount.textContent=online.toLocaleString()+(document.documentElement.lang.startsWith('zh')?' 在线':' online');
 onlineCount.hidden=false;
};
async function updateOnline(){
 const start=performance.now();
 if(!onlineCount||document.hidden||phase!=='intro'||start-onlineAt<13000)return;
 try{
  const response=await fetch('/api/metrics?online=1',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6500)});
  const {online}=await response.json();
  if(!response.ok||!Number.isSafeInteger(online))throw Error();
  if(onlineAt<=start)window.okOnlineCount(online);
 }catch{if(onlineAt<=start)onlineCount.hidden=true}
}
setTimeout(()=>{void updateOnline();setInterval(updateOnline,15000)},1200);
document.addEventListener('visibilitychange',updateOnline);

$('request-btn').onclick=()=>{
 if($('request-form').hidden){
  $('request-form').hidden=false;
  $('request-status').textContent='';
 }
 openDialog('request-dialog');
 $('request-text').focus();
};
$('request-form').onsubmit=async event=>{
 event.preventDefault();
 const send=$('request-send'),input=$('request-text'),status=$('request-status');
 if(send.disabled)return;
 const text=input.value.trim();
 if(!text){status.textContent='Write a request first.';return}
 send.disabled=input.disabled=true;status.textContent='Sending…';
 try{
  await api('feedback',{kind:'change',text});
  input.value='';$('request-form').hidden=true;
  status.textContent='Thanks! Your request was sent.';
 }catch(error){status.textContent=error.message}
 finally{send.disabled=input.disabled=false}
};
