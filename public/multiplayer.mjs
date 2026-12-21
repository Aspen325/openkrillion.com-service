import {medal} from './medals.mjs';
import {showObserver} from './watch-badge.mjs';
import {TIERS,ROUND_MS,PREVIEW_MS} from './rules.mjs';
import {Ocean} from './ocean.mjs';
import {installViewport,focusAnswer} from './viewport.mjs';
import {Sound} from './sound.mjs';
import {DROP_MS,chipMotion,easeInOut,easeOut,iconFor,tierImage} from './presentation.mjs';
const $=id=>document.getElementById(id);
const scene=new Ocean($('ocean'),$('mascot')),sound=new Sound();
let room=null,busy=false,polling=false,offset=0,pollTimer=null,epoch=0,locked=false,roundKey='',view='',revealed='',dropFrame=0,boardKey='',lastTick=-1;
const root=document.documentElement,colors=['#4de3ff','#ff5d8f','#ffd166','#9d7bff','#80ed99','#ff9f43','#82aaff','#f78fb3','#b8e986','#e6b3ff','#e5e7eb','#f6c177'];
const params=new URLSearchParams(location.search);
$('code').value=(params.get('room')||'').toUpperCase().slice(0,8);
let settings={};try{$('name').value=localStorage.getItem('ok:mp-name')||'';settings=JSON.parse(localStorage.getItem('ok:settings')||'{}')}catch{}
scene.lowPower=!!settings.lowPower;document.body.classList.toggle('low-power',scene.lowPower);document.body.classList.toggle('colorblind',!!settings.colorblind);
sound.mute(!!settings.muted);
installViewport();
const error=msg=>{$('error').textContent=msg||'';$('mp-game-error').textContent=msg||''};
let statusController;
function waitKey(){
 if(failures||refreshPending)return '';
 if(room.phase==='answer'&&room.submitted)return 'a'+room.round+':'+room.deadline;
 if(Date.now()-activity>60000)return '';
 if(room.phase==='lobby')return 'l'+room.players.length;
 if(room.phase==='finished'&&room.rematch.available)return 'f'+room.rematch.match+':'+room.rematch.ready.join(',');
 return '';
}
async function api(action,data,signal,wait=''){
 const url='/api/multiplayer/'+action+(data===undefined?'?code='+encodeURIComponent(room.code)+(wait?'&wait='+encodeURIComponent(wait):''):'');
 const res=await fetch(url,{cache:'no-store',signal:signal||AbortSignal.timeout(15000),...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
 const json=await res.json();if(!res.ok){const e=new Error(json.error||'Connection lost.');e.status=res.status;throw e;}return json;
}
const color=p=>colors[p.slot%colors.length]||colors[0];
const me=()=>room?.players.find(p=>p.me);
const msLeft=()=>Math.max(0,(room?.deadline??0)-(Date.now()+offset));
function phase(value){
 if(view===value)return;view=value;if(value!=='answering'&&document.activeElement===$('answer'))$('answer').blur();document.body.dataset.phase=value;scene.setPhase(value);
 $('prompt-card').hidden=!['preview','answering'].includes(value);$('answer-dock').hidden=value!=='answering';
 $('preview-label').hidden=value!=='preview';$('landing').hidden=value!=='landed';$('results').hidden=value!=='done';
 $('falling-answer').hidden=value!=='plunge';$('tier-ladder').hidden=value!=='plunge';
 document.body.classList.remove('timer-hot');root.style.setProperty('--urgency',0);
}
function setHud(score=me()?.score||0){
 $('score').textContent=Math.round(score);$('depth').textContent=Math.round(scene.depth).toLocaleString('en-US')+'m';
 $('round-label').textContent=room.phase==='finished'?'DIVE COMPLETE':room.round===null?'READY':'PROMPT '+(room.round+1)+' OF 7';
 document.querySelectorAll('#round-dots i').forEach((dot,i)=>{dot.className=i<(room.round??(room.phase==='finished'?7:0))||i===room.round&&room.phase==='intermission'?'done':i===room.round?'active':'';dot.style.setProperty('--dot-color','#ffd166')});
}
function updateBoard(){
 const key=JSON.stringify([room.players,room.roundResults,room.revealRound,room.phase==='lobby']);if(key===boardKey)return;boardKey=key;
 $('board').replaceChildren(...room.players.map(p=>{const li=document.createElement('li'),label=document.createElement('span'),score=document.createElement('strong');label.textContent=p.name+(p.me?' (you)':'')+(p.host?' · host':'');score.textContent=room.phase==='lobby'?'READY':p.score+' pts';li.append(label,score);return li}));
 const chart=$('mp-chart');
 if(!chart.querySelector('.mp-grid'))for(const n of [0,1750,3500,5250,7000]){const grid=document.createElement('div'),label=document.createElement('span');grid.className='mp-grid';grid.style.top=(n/70)+'%';label.textContent=n===0?'0':(n/1000).toFixed(1)+'k';grid.append(label);chart.append(grid)}
 const players=[...room.players].sort((a,b)=>a.slot-b.slot);
 for(const lane of chart.querySelectorAll('.mp-lane'))if(!players.some(p=>String(p.slot)===lane.dataset.slot))lane.remove();
 players.forEach((p,i)=>{let lane=chart.querySelector('[data-slot="'+p.slot+'"]');if(!lane){lane=document.createElement('div');lane.className='mp-lane';lane.dataset.slot=p.slot;const marker=document.createElement('i');marker.className='mp-marker'+(p.me?' me':'');lane.append(marker);chart.append(lane)}
 lane.style.left=((i+.5)/players.length*100)+'%';lane.style.setProperty('--player-color',color(p));lane.style.setProperty('--position',(p.score/7)+'%');lane.title=p.name+': '+p.score*10+'m'});
 chart.setAttribute('aria-label',room.players.map(p=>p.name+': '+p.score*10+' metres').join(', '));
 $('mp-legend').replaceChildren(...room.players.map(p=>{const row=document.createElement('div'),mark=document.createElement('i'),name=document.createElement('span'),score=document.createElement('strong');row.className='mp-person';row.style.setProperty('--player-color',color(p));name.textContent=p.name+(p.me?' (you)':'');score.textContent=(p.score*10).toLocaleString('en-US')+'m';row.append(mark,name,score);return row}));
 $('mp-reveal').hidden=!room.roundResults;
 $('mp-answer-list').replaceChildren(...(room.roundResults||[]).map(p=>{const row=document.createElement('div'),name=document.createElement('b'),answer=document.createElement('span');row.className='mp-answer';row.style.setProperty('--answer-color',TIERS[p.tier]?.color||'#7d93b8');name.textContent=p.name+(p.me?' (you)':'');answer.textContent=(p.answer||'No answer')+' · +'+p.score;row.append(name,answer);return row}));
}
function resetRound(){
 cancelAnimationFrame(dropFrame);revealed='';locked=false;lastTick=-1;$('answer').value='';$('answer-status').textContent='';$('answer-status').className='answer-status';$('submit-btn').textContent='DIVE';
 $('mascot').classList.remove('celebrate');$('game').classList.remove('shake');document.querySelector('.flash').classList.remove('on');
}
function playReveal(){
 const key=room.code+':'+room.revealRound;if(revealed===key)return;revealed=key;locked=true;
 $('timer-number').textContent='0';root.style.setProperty('--time',0);
 const result=room.roundResults?.find(p=>p.me)||{score:0,tier:null,answer:null};
 const total=me()?.score||0,old=total-result.score,version=epoch;
 phase('plunge');document.body.dataset.tier=result.tier||'miss';root.style.setProperty('--tier',TIERS[result.tier]?.color||'#7d93b8');
 const fall=$('falling-answer'),ladder=$('tier-ladder');fall.textContent=result.answer?'“'+result.answer.toUpperCase()+'”':'';fall.style.color=TIERS[result.tier]?.color||'#7d93b8';fall.style.setProperty('--chip-color',fall.style.color);
 ladder.innerHTML=result.tier?Object.entries(TIERS).map(([id,t])=>'<div class="tier-line" data-tier="'+id+'" data-score="'+t.score+'" style="--line-color:'+t.color+'"><span>'+tierImage(id)+t.name.toUpperCase()+' · '+t.score+'</span></div>').join(''):'';
 scene.roundIndex=room.round;scene.startDrop();const duration=scene.reduced?1:Math.max(1,Math.min(DROP_MS[result.tier||'miss'],msLeft()-1700));let began=performance.now(),lastPassed=-1;
 sound.event(result.tier?'sink':'miss');
 if(!result.tier)$('game').classList.add('shake');
 const frame=t=>{
  if(epoch!==version||revealed!==key||room.phase!=='intermission')return;
  const p=Math.min(1,(t-began)/duration),e=chipMotion(result.tier,p,scene.reduced).progress;scene.drop(old*10,result,p);
  const {sway,tilt}=chipMotion(result.tier,p,scene.reduced);
  scene.chipX=scene.layout().center+sway;scene.chipY=scene.layout().height/2-60;fall.style.transform='translate3d('+sway+'px,0,0) translate(-50%,-50%) rotate('+tilt+'deg)';fall.style.top=scene.chipY+'px';
  const travelled=90+(result.score*10-90)*e;Array.from(ladder.children).forEach((line,i)=>{if(travelled>=Number(line.dataset.score)*10-4&&!line.classList.contains('active')){line.classList.add('active');if(i>lastPassed){sound.event('tier');lastPassed=i}}});
  setHud(old+result.score*e);
  if(p<1){dropFrame=requestAnimationFrame(frame);return}
  scene.cameraDepth=scene.cameraTarget;phase('landed');scene.depth=scene.target=total*10;scene.moveCamera(total*10+30,500);
  const tier=TIERS[result.tier],icon=$('land-icon');icon.hidden=!tier;icon.src='/assets/'+(iconFor(result.tier)||'plankton')+'.svg';icon.style.visibility=result.tier==='krillion'?'hidden':'visible';
  $('land-tier').textContent=tier?.name.toUpperCase()||'NOTHING LANDED';$('land-answer').textContent=result.answer?'“'+result.answer+'”':'—';$('land-points').textContent='+'+result.score+' PTS'+(result.score?' · sink '+result.score*10+'m':'');$('land-quip').textContent=tier?.blurb||'the clock beat you to it.';
  if(tier)sound.event(result.tier);
  if(result.tier==='krillion'){$('mascot').classList.add('gold','celebrate');$('mascot').querySelector('img').src='/assets/krill-gold.svg';scene.goldLandAt=performance.now()}
  if(result.score>=60){scene.burst(tier.color,result.score===100?42:22);const flash=document.querySelector('.flash');flash.style.background=tier.color;flash.classList.remove('on');void flash.offsetWidth;flash.classList.add('on')}
  setHud(total);
 };
 dropFrame=requestAnimationFrame(frame);
}
let voting=false;
function updateVote(){
 const button=$('mp-rematch'),note=$('mp-votes'),vote=room?.rematch;
 if(!button||!vote)return;
 const ready=vote.ready.includes(me()?.slot);
 button.disabled=voting||!vote.available;
 button.setAttribute('aria-pressed',String(ready));
 button.textContent=voting?'SAVING…':ready?'READY · UNDO VOTE':'PLAY AGAIN';
 const waiting=room.players.filter(p=>!vote.ready.includes(p.slot));
 for(const player of room.players){
   const badge=$('mp-ready-'+player.slot);
   const label=vote.available&&vote.ready.includes(player.slot)?' · READY':'';
   if(badge&&badge.textContent!==label)badge.textContent=label;
 }
 const summary=vote.available?vote.ready.length+' / '+room.players.length+' ready · '+
   (waiting.length===1&&ready?'Waiting for '+waiting[0].name+'.':'A new random dive starts when everyone is ready.'):'Room expiring. Create a new room to play again.';
 if(note.textContent!==summary)note.textContent=summary;
}
async function voteAgain(){
 if(voting||!room?.rematch?.available)return;
 revision++;statusController?.abort();voting=true;updateVote();error('');
 try{
   const next=await api('rematch',{code:room.code,match:room.rematch.match,ready:!room.rematch.ready.includes(me()?.slot)});
   show(next);signalChange();
 }catch(e){error(e.message)}
 finally{voting=false;updateVote();schedule()}
}
function finalResults(){
 cancelAnimationFrame(dropFrame);phase('done');sound.event('surface');scene.moveCamera(-45,3000,easeOut);
 const results=$('results');results.replaceChildren();
 const header=document.createElement('header');header.className='result-header';header.textContent='OPENKRILLION · MULTIPLAYER';
 const title=document.createElement('h2');title.textContent='DIVE COMPLETE';
 const top=room.players[0]?.score||0,winners=room.players.filter(p=>p.score===top).map(p=>p.name),winner=document.createElement('p');winner.textContent=(winners.length===1?'Winner: ':'Tie: ')+winners.join(', ');
 const own=document.createElement('div');own.className='result-score';const score=document.createElement('strong'),depth=document.createElement('span');score.textContent=me()?.score||0;depth.textContent=(me()?.score||0)*10+'m';own.append(score,depth);
 const date=document.createElement('p');date.textContent=room.originalDate?(room.verifiedDaily?'Daily edition: ':'Historical edition: ')+room.originalDate:'';
 results.append(header);
 const vote=document.createElement('button'),note=document.createElement('p');
 vote.id='mp-rematch';vote.type='button';vote.onclick=voteAgain;
 note.id='mp-votes';note.setAttribute('aria-live','polite');
 const controls=document.createElement('div');
 controls.style.cssText='position:sticky;top:0;z-index:2;background:#08172bfa;border-radius:12px;padding:1px 12px 10px;margin:12px auto;text-align:center;max-width:440px';
 note.style.marginBottom='0';
 controls.append(vote,note);
 results.append(controls,title,winner,own,date);
 const profile=document.createElement('a');
 profile.href='/#achievements';profile.className='mp-profile';
 profile.textContent=(room.matchXP?'+'+room.matchXP+' XP · ':'')+'Achievements →';
 results.append(profile);results.scrollTop=0;
 for(const [i,p] of room.players.entries()){const row=document.createElement('div'),name=document.createElement('span'),points=document.createElement('strong');row.className='mp-final-row';name.textContent=(i+1)+'. '+p.name+(p.me?' (you)':'');points.textContent=p.score+' pts';const badge=document.createElement('small');badge.id='mp-ready-'+p.slot;badge.style.color='#62f4da';name.append(badge);row.append(name,points);results.append(row)}
 const again=document.createElement('a');again.href='/multiplayer.html';again.className='quiet';again.textContent='BACK TO LOBBY';again.style.display='inline-block';again.style.marginTop='20px';results.append(again);setHud();
}
function show(next){
 const previous=room;if(previous&&previous.code===next.code&&next.serverNow<previous.serverNow)return;
 if(previous?.phase==='finished'&&next.phase!=='finished'){
   roundKey='';boardKey='';resetRound();scene.round(0);error('');
 }
 if(!room||room.code!==next.code)window.okMetric?.('Multiplayer:Entered');
 if(next.phase!==room?.phase){
   if(next.phase==='finished')window.okMetric?.('Multiplayer:Finished');
   if(next.phase==='lobby')window.okMetric?.('Multiplayer:Lobby');
   if(next.phase==='countdown' && room?.phase!=='pop'){
     window.okMetric?.('Multiplayer:Playing');
     if(next.players?.length)window.okMetric?.('Multiplayer:'+next.players.length+' players');
     if(next.rated)window.okMetric?.('Multiplayer:Rated');
     if(next.visibility==='public')window.okMetric?.('Multiplayer:Public');
   }
 }
 showObserver(next);
 room=next;offset=room.serverNow-Date.now();
 $('entry').hidden=true;$('room').hidden=false;$('room-code').textContent=room.code;
 $('room-note').textContent=(room.verifiedDaily?'Today’s Daily Dive · ':room.sample?'Sample question bank · ':'Random historical dive · ')+'Invite friends using the room code. Rooms expire after 2 hours.';
 $('phase').textContent=room.phase==='lobby'?'Waiting for divers…':'Get ready to dive!';
 $('start').hidden=!room.host||room.phase!=='lobby';$('start').disabled=room.players.length<2||busy;
 const active=room.phase!=='lobby';
 $('mp-lobby').hidden=active;$('game').hidden=!active;$('mp-sidebar').hidden=!active;
 if(!previous||previous.phase==='lobby'&&active){
   if(active)$('mp-sidebar').prepend($('social-open'));
   if(!previous)syncSocial();
 }
 updateBoard();
 if(active){
  if(room.phase==='countdown'){phase('preview');$('prompt-card').hidden=true;$('preview-label').hidden=false;setHud();}
  else if(room.phase==='finished'){
   if(view!=='done'||previous?.rematch?.match!==room.rematch?.match)finalResults();
   updateVote();
  }
  else {
   const key=room.code+':'+room.round;
   if(roundKey!==key){roundKey=key;resetRound();$('prompt-number').textContent='PROMPT '+(room.round+1)+' OF 7';$('prompt-text').textContent=room.prompt;phase('preview');$('prompt-card').hidden=false;scene.roundIndex=room.round;const base=(me()?.score||0)-(room.roundResults?.find(p=>p.me)?.score||0);scene.round(base*10);sound.event('begin');setHud(base)}
   if(room.phase==='preview'){phase('preview');$('prompt-card').hidden=false}
   if(room.phase==='answer'){
    const first=view!=='answering';phase('answering');locked=locked||room.submitted;
    $('answer').disabled=locked||busy||!msLeft();$('submit-btn').disabled=locked||busy||!msLeft()||!$('answer').value.trim();
    if(locked)$('answer-status').textContent='Answer locked in · waiting for other divers';
    if(first&&!locked&&!panel.open)focusAnswer($('answer'));
   }
   if(room.phase==='intermission')playReveal();
  }
 }
 tick();
 if(!previous||previous.code!==room.code){const u=new URL(location.href);u.searchParams.set('room',room.code);history.replaceState(null,'',u)}
}
function tick(){
 if(!room||room.deadline===null)return;
 const ms=msLeft(),seconds=Math.ceil(ms/1000);
 $('mp-round-clock').textContent=room.phase==='intermission'?'0s · reveal':room.phase==='countdown'?'Starts in '+seconds+'s':room.phase==='preview'?'Read · '+seconds+'s':seconds+'s remaining';
 if(room.phase==='countdown'||room.phase==='preview'){$('preview-label').textContent=room.phase==='countdown'?'Dive starts in '+seconds:'descending · the clock starts in '+seconds;root.style.setProperty('--time',1)}
 if(room.phase==='answer'){
  $('timer-number').textContent=seconds;root.style.setProperty('--time',Math.min(1,ms/ROUND_MS));root.style.setProperty('--urgency',Math.max(0,1-ms/5000));document.body.classList.toggle('timer-hot',seconds<=5);
  if(seconds<=5&&seconds>0&&seconds!==lastTick){lastTick=seconds;sound.event('tick')}
  if(!ms){$('answer').disabled=$('submit-btn').disabled=true}
 }
 if(room.phase==='intermission'){$('timer-number').textContent='0';root.style.setProperty('--time',0)}
 if(view==='plunge'||view==='landed')$('depth').textContent=Math.round(scene.depth).toLocaleString('en-US')+'m';
}
let failures=0,stopped=false,activity=Date.now(),revision=0,refreshPending=false;
function schedule(delay){
 clearTimeout(pollTimer);
 if(stopped||!room||document.hidden||room.phase==='finished'&&!room.rematch?.available)return;
 if(delay==null){
  const idle=Date.now()-activity;
  if(failures)delay=Math.min(12000,800*2**failures)*(.85+Math.random()*.3);
  else if(room.phase==='lobby')delay=room.players.length===1&&idle>60000?3000:850;
  else if(room.phase==='finished')delay=room.rematch.ready.length?950:idle<30000?1700:Math.min(15000,idle/10);
  // Countdown, preview and reveal cannot change before the server deadline.
  // Early closure requires our own submission. Recheck for another tab too.
  else delay=Math.min(msLeft()+8,room.phase!=='answer'?Infinity:room.submitted||locked?800:6000);
 }
 pollTimer=setTimeout(poll,Math.max(0,delay));
}
async function poll(){
 if(stopped||!room||document.hidden||polling)return;
 if(busy||voting){schedule(120);return}
 polling=true;const current=revision;
 const controller=statusController=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),15000);
 const wait=waitKey(),started=performance.now();
 let delay;
 try{
  const next=await api('status',undefined,controller.signal,wait);
  if(current===revision){
   show(next.unchanged?{...room,serverNow:next.serverNow,watchUntil:next.watchUntil}:next);
   failures=0;error('');
   if(wait&&wait===waitKey()&&performance.now()-started>=720)delay=0;
  }
 }catch(e){
  if(current===revision){failures++;error(e.message);if([403,404].includes(e.status))stopped=true}
 }finally{clearTimeout(timeout);statusController=null;polling=false;schedule(refreshPending?0:delay);refreshPending=false}
}
function beginPolling(){stopped=false;schedule()}
function wake(){
 activity=Date.now();failures=0;
 if(polling){revision++;statusController?.abort();refreshPending=true}
 else if(room)schedule(0);
 else void refreshMultiplayerDaily();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(pollTimer);revision++;statusController?.abort()}else wake()});
addEventListener('online',wake);
addEventListener('pageshow',e=>{if(e.persisted)wake()});
for(const event of ['pointerdown','keydown'])addEventListener(event,()=>{
 if(Date.now()-activity>30000&&['lobby','finished'].includes(room?.phase))schedule(0);
 activity=Date.now();
});
addEventListener('storage',e=>{if(e.key==='ok:mp-change'&&room)wake()});
function signalChange(){try{localStorage.setItem('ok:mp-change',String(Date.now()))}catch{}}
async function enter(action){
 if(busy)return;busy=true;const current=++epoch;error('');$('create').disabled=$('join').disabled=true;void sound.init();
 const name=$('name').value.trim(),code=$('code').value.trim().toUpperCase();
 try{const next=await api(action,{name,code,edition:$('mp-edition').value});if(current!==epoch)return;try{localStorage.setItem('ok:mp-name',name)}catch{}show(next);beginPolling()}
 catch(e){if(current===epoch)error(e.message)}
 finally{if(current===epoch){busy=false;$('create').disabled=$('join').disabled=false;if(room)show(room)}}
}
$('create').onclick=()=>enter('create');$('join').onclick=()=>enter('join');
$('start').onclick=async()=>{if(busy||!room)return;revision++;statusController?.abort();busy=true;const current=epoch;$('start').disabled=true;void sound.init();try{const next=await api('start',{code:room.code});if(current!==epoch)return;show(next);error('')}catch(e){if(current===epoch)error(e.message)}finally{if(current===epoch){busy=false;if(room)show(room);schedule()}}};
$('answer-form').onsubmit=async e=>{
 e.preventDefault();if(busy||!room||room.phase!=='answer'||locked||!msLeft())return;
 const answer=$('answer').value.trim();if(!answer)return;
 revision++;statusController?.abort();let reconcile=true;busy=true;$('submit-btn').disabled=true;const code=room.code,round=room.round,current=epoch;
 try{
  const result=await api('answer',{code,round,answer});
  if(epoch!==current||!room||room.round!==round)return;
  if(result.rejected){$('submit-btn').textContent='DIVE';$('answer-status').textContent=result.message;sound.event('reject');$('answer').classList.remove('shake');void $('answer').offsetWidth;$('answer').classList.add('shake');if(settings.clearRejected)$('answer').value=''}
  else if(result.accepted){locked=true;sound.event('submit');$('answer-status').textContent='Answer locked in · waiting for other divers';signalChange();if(result.state){show(result.state);reconcile=false}}
 }catch(e){if(epoch===current)error(e.message)}
 finally{if(epoch===current){busy=false;if(room){if(room.phase==='answer'){$('answer').disabled=locked;$('submit-btn').disabled=locked||!$('answer').value.trim()}schedule(reconcile?0:undefined)}}}
};
$('answer').addEventListener('input',()=>{$('answer-status').textContent='';$('submit-btn').disabled=locked||busy||!$('answer').value.trim();const rect=$('answer').getBoundingClientRect();scene.typeAt(rect.left+rect.width/2,rect.top,2)});
$('copy').onclick=async()=>{if(!room)return;const u=new URL(location.href);u.searchParams.set('room',room.code);try{await navigator.clipboard.writeText(u.href);$('copy').textContent='COPIED';setTimeout(()=>$('copy').textContent='COPY INVITE',1500)}catch{error('Share this room code: '+room.code)}};
$('leave').onclick=()=>{location.href='/multiplayer.html'};
$('mute-btn').onclick=()=>{sound.mute(!sound.muted);$('mute-btn').setAttribute('aria-pressed',String(sound.muted));$('mute-btn').textContent=sound.muted?'×':'◀Ⅰ';void sound.init()};
$('mascot').onclick=()=>{sound.event('blub');$('mascot').classList.add('poked');setTimeout(()=>$('mascot').classList.remove('poked'),900)};
setInterval(tick,100);
let checking=false,dailyUntil=0;
async function refreshMultiplayerDaily(){
 if(room||checking||document.hidden||Date.now()<dailyUntil)return;
 checking=true;
 const option=$('mp-edition').querySelector('option[value="daily"]');
 try{
  const r=await fetch('/api/today',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Unavailable');
  const day=await r.json();
  if(day.verifiedDaily&&!day.dailyPending)dailyUntil=day.resetsAt;
  option.disabled=day.dailyPending===true||day.dailySync!==true;
  if(option.disabled&&$('mp-edition').value==='daily')$('mp-edition').value='random';
  $('mp-daily-status').textContent=day.dailyPending?'Today’s Daily Dive is pending. Random historical rooms are available.':day.dailySync?'Today’s Daily Dive is ready.':'Random historical rooms are available.';
 }catch{option.disabled=true;$('mp-daily-status').textContent='Daily availability could not be checked. Random historical rooms are available.';}finally{checking=false}
}
void refreshMultiplayerDaily();setInterval(refreshMultiplayerDaily,30000);

window.okPlay=()=>!room?['Browsing','']:room.phase==='finished'?['Results','']:
  [room.phase==='lobby'?'Multiplayer lobby':'Multiplayer',room.code];

if($('code').value){
 const initial=epoch;
 fetch('/api/multiplayer/status?code='+encodeURIComponent($('code').value),{cache:'no-store'})
  .then(res=>res.ok?res.json():null).then(next=>{
   if(next&&!busy&&!room&&initial===epoch){show(next);beginPolling()}
  }).catch(()=>{});
}

const panel=$('social'),chatLog=$('social-log'),people=$('social-list'),composer=$('social-form');
let socialTimer,reading=false,refreshAgain=false,seen=0,logKey='',peopleKey='';
if(params.has('removed'))error('The host removed you from the room.');
function socialTab(chat){
 chatLog.hidden=composer.hidden=!chat;people.hidden=chat;
 $('social-chat').setAttribute('aria-pressed',String(chat));
 $('social-players').setAttribute('aria-pressed',String(!chat));
 if(chat){chatLog.scrollTop=chatLog.scrollHeight;syncSocial()}
}
$('social-open').onclick=()=>{panel.showModal();socialTab(true)};
$('social-close').onclick=()=>panel.close();
$('social-chat').onclick=()=>socialTab(true);
$('social-players').onclick=()=>socialTab(false);
function renderSocial({players,messages}){
 const latest=messages.at(-1)?.id||0;
 if(panel.open&&!chatLog.hidden)seen=Math.max(latest,seen);
 const unread=messages.filter(m=>!m.me&&m.id>seen).length;
 $('social-open').textContent=unread?'Chat · '+unread:'Chat';
 $('social-players').textContent='Players · '+players.length;
 const key=JSON.stringify(messages);
 if(key!==logKey){
  logKey=key;
  const bottom=chatLog.scrollHeight-chatLog.scrollTop-chatLog.clientHeight<32;
  chatLog.replaceChildren(...messages.map(m=>{
   const row=document.createElement('p'),label=document.createElement('strong');
   label.textContent=(m.me?'You':m.name)+(m.host?' · Host':'');
   row.append(label,document.createTextNode(m.message));return row;
  }));
  if(!messages.length)chatLog.textContent='Only divers in this room can read chat. Keep personal details private.';
  if(bottom)chatLog.scrollTop=chatLog.scrollHeight;
 }
 const roster=JSON.stringify(players);
 if(peopleKey===roster)return;
 peopleKey=roster;
 people.replaceChildren(...players.map(p=>{
  const row=document.createElement('div'),name=document.createElement('span');
  name.textContent=p.name+(p.me?' (you)':'')+(p.host?' · Host':'');row.append(name);
  if(p.medals?.title||p.medals?.pins?.length){
   const line=document.createElement('small');line.className='room-medals';
   line.textContent=p.medals.title;
   for(const badge of p.medals.pins){
    const icon=document.createElement('span');icon.title=badge.name;icon.setAttribute('aria-label',badge.name);
    icon.innerHTML=medal(badge,20);line.append(icon);
   }
   name.append(line);
  }
  if(p.seat!=null){
   const kick=document.createElement('button');kick.textContent='Kick';
   kick.onclick=async()=>{
    if(!confirm('Remove '+p.name+' from this room for the rest of the session?'))return;
    kick.disabled=true;
    try{await api('social',{code:room.code,action:'kick',seat:p.seat,joined:p.joined,name:p.name});wake();syncSocial()}
    catch(e){$('social-error').textContent=e.message;kick.disabled=false}
   };
   row.append(kick);
  }
  return row;
 }));
}
async function syncSocial(){
 clearTimeout(socialTimer);
 if(!room||document.hidden)return;
 if(reading){refreshAgain=true;return}
 reading=true;
 try{
  const data=await api('social');
  renderSocial(data);
  if(data.players.length!==room.players.length&&!busy&&!voting)wake();
  if($('social-error').textContent==='Reconnecting…')$('social-error').textContent='';
 }catch(e){
  if(e.status===403)return location.replace('/multiplayer.html?removed=1');
  if(e.status===404){panel.close();error('Room expired.');return}
  $('social-error').textContent='Reconnecting…';
 }finally{reading=false}
 socialTimer=setTimeout(syncSocial,refreshAgain?0:panel.open?1500:5000);refreshAgain=false;
}
document.addEventListener('visibilitychange',syncSocial);
composer.onsubmit=async event=>{
 event.preventDefault();
 const input=$('social-input'),send=composer.querySelector('button'),message=input.value.trim();
 if(!message||send.disabled)return;
 send.disabled=true;$('social-error').textContent='';
 try{
  await api('social',{code:room.code,action:'chat',message});
  if(input.value.trim()===message)input.value='';
  chatLog.scrollTop=chatLog.scrollHeight;syncSocial();
 }catch(e){$('social-error').textContent=e.message}
 finally{send.disabled=false;input.focus()}
};
