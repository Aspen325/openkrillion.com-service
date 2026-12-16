import {showObserver} from './watch-badge.mjs';
import {TIERS} from './rules.mjs';
import {Sound} from './sound.mjs';
import {installViewport,focusAnswer} from './viewport.mjs';
import {installPartyOcean} from './party-ocean.mjs';
import {bindBuddyUnlock} from './buddy-unlock.mjs?v=buddy-fix-2';
const $=id=>document.getElementById(id),sound=new Sound();
const buddies=new Set(['krill','krill-gold','schooler','rare','deepcut','evil']);
const buddySrc=p=>'/assets/'+(buddies.has(p.buddy)?p.buddy:'krill')+'.svg';
let room=null,busy=false,polling=false,timer=null,lastVersion=-1,turnKey=null,confirmation=null,ringKey='',usedKey='',rosterKey='',finishKey='',fishPosition=null;
try{$('name').value=localStorage.getItem('ok:mp-name')||'';const settings=JSON.parse(localStorage.getItem('ok:settings')||'{}');sound.mute(!!settings.muted);$('buddy').value=settings.buddy||'krill';if(!$('buddy').value)$('buddy').value='krill'}catch{}
$('code').value=(new URLSearchParams(location.search).get('room')||'').toUpperCase().slice(0,8);
const error=message=>$('error').textContent=message||'';
let sidebar='players',lastChat=0,chatKey='',chatHidden=false,chatSending=false,autoReadyKey=null;
try{chatHidden=localStorage.getItem('ok:party-chat-hidden')==='true';$('auto-rematch').checked=localStorage.getItem('ok:party-auto-rematch')==='true'}catch{}
function setSidebar(tab){
 if(tab==='answers'&&room?.phase==='lobby')tab='players';sidebar=tab;
 for(const key of ['players','chat','answers'])$('tab-'+key).setAttribute('aria-pressed',String(key===tab));
 $('lobby-members').hidden=tab!=='players';$('chat-panel').hidden=tab!=='chat';$('answer-log').hidden=tab!=='answers'||room?.phase==='lobby';
 if(tab==='chat'){lastChat=room?.chat?.at(-1)?.id||0;$('chat-unread').hidden=true;renderChat(true)}
}
for(const tab of ['players','chat','answers'])$('tab-'+tab).onclick=()=>setSidebar(tab);
function renderChat(force=false){
 const messages=room?.chat||[],key=JSON.stringify([messages,chatHidden]);if(!force&&key===chatKey)return;chatKey=key;
 const box=$('chat-log'),atEnd=box.scrollHeight-box.scrollTop-box.clientHeight<35;
 $('chat-hide').textContent=chatHidden?'SHOW MESSAGES':'HIDE MESSAGES';$('chat-message').disabled=$('chat-send').disabled=chatHidden;
 box.replaceChildren();
 if(chatHidden){box.textContent='Chat hidden on this device.';return}
 if(!messages.length){box.textContent='No messages yet.';return}
 for(const m of messages){const el=document.createElement('div'),name=document.createElement('b'),msg=document.createElement('span');el.className='party-chat-line';name.textContent=m.name;msg.textContent=m.message;el.append(name,msg);box.append(el)}
 if(atEnd||force)box.scrollTop=box.scrollHeight;
 const newest=messages.at(-1)?.id||0;if(sidebar==='chat'){lastChat=newest;$('chat-unread').hidden=true}else if(newest>lastChat){$('chat-unread').textContent='•';$('chat-unread').hidden=false}
}
$('chat-hide').onclick=()=>{chatHidden=!chatHidden;try{localStorage.setItem('ok:party-chat-hidden',String(chatHidden))}catch{}renderChat(true)};
$('chat-form').onsubmit=async e=>{e.preventDefault();const message=$('chat-message').value.trim();if(!room||chatHidden||chatSending||!message)return;chatSending=true;$('chat-send').disabled=true;
 try{const result=await api('chat',{code:room.code,message});show(result);if($('chat-message').value.trim()===message)$('chat-message').value='';$('chat-error').textContent=''}catch(e){$('chat-error').textContent=e.message}finally{chatSending=false;$('chat-send').disabled=chatHidden}};
async function readyNext(ready){
 if(!room||room.phase!=='finished'||room.rated||busy)return;busy=true;controls();const matchId=room.matchId;
 try{show(await api('ready',{code:room.code,matchId,ready}));error('')}catch(e){error(e.message)}finally{busy=false;controls();schedule(100)}
}
$('ready-next').onclick=()=>readyNext(!room?.players.find(p=>p.me)?.nextReady);
$('auto-rematch').onchange=()=>{try{localStorage.setItem('ok:party-auto-rematch',String($('auto-rematch').checked))}catch{}if(room?.phase==='finished')void readyNext($('auto-rematch').checked)};
$('next-queue').onclick=()=>{if(room?.rated&&room.phase==='finished'){const u=new URL('/party.html',location.origin);u.searchParams.set('queue','rated');u.searchParams.set('size',String(room.capacity));location.href=u.href}};
function playEffect(event){
 const origin=$('ring').querySelector('[data-seat="'+event.seat+'"]');if(!origin)return;
 const layer=$('party-effects'),fish=$('fish'),effect=document.createElement('div');effect.className='party-fx '+(event.type==='pop'?'loss':'gain');effect.style.left=origin.style.left;effect.style.top=origin.style.top;effect.style.setProperty('--fx-color',event.type==='pop'?'#ff83ad':TIERS[event.tier]?.color||'#ffe0a5');
 const label=document.createElement('strong');label.textContent=event.type==='pop'?(event.eliminated?'OUT!':'−1 ♥'):event.extra?'+1 ♥':'+'+event.score;effect.append(label);
 const count=event.type==='pop'?18:event.score>=60?16:8;for(let i=0;i<count;i++){const dot=document.createElement('i'),a=2*Math.PI*i/count;dot.style.setProperty('--dx',Math.round(Math.cos(a)*(30+i%3*12))+'px');dot.style.setProperty('--dy',Math.round(Math.sin(a)*(30+i%3*12))+'px');effect.append(dot)}
 layer.append(effect);setTimeout(()=>effect.remove(),1200);
 if(event.type==='pass'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const trail=document.createElement('span');trail.className='party-pass-trail';trail.style.left=origin.style.left;trail.style.top=origin.style.top;layer.append(trail);requestAnimationFrame(()=>{trail.style.left=fish.style.left;trail.style.top=fish.style.top;trail.style.opacity='0'});setTimeout(()=>trail.remove(),600)}
}
async function api(action,data,signal,since){
 const base=action==='status'&&room?room:null;
 const delta=base&&!urgent&&!failures?'&base='+base.version+':'+base.seat:'';
 const res=await fetch('/api/party/'+action+(data===undefined&&!['rooms','rating'].includes(action)?'?code='+encodeURIComponent(room.code)+delta+(since==null?'':'&since='+since):''),{cache:'no-store',signal:signal||AbortSignal.timeout(15000),...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
 const body=await res.json();if(!res.ok){const e=new Error(body.error||'Connection lost.');e.status=res.status;throw e}
 if(body.unchanged&&base){
  const elapsed=Math.max(0,body.serverNow-base.serverNow);
  const tension=base.phase==='playing'?Math.min(1,base.tension+elapsed/base.rules.maxFuse):base.tension;
  return {...base,tension,serverNow:body.serverNow,watchUntil:body.watchUntil};
 }
 return body;
}
const ownTurn=()=>room?.phase==='playing'&&room.turn===room.seat;
installPartyOcean($('party-ocean'));
bindBuddyUnlock($('party-unlock-banner'),{enabled:()=>!room,onUnlock:()=>{$('party-unlock-note').hidden=false;void sound.init().then(()=>sound.event('krillion')).catch(()=>{});$('buddy').focus({preventScroll:true})}});
$('party-sound').onclick=()=>{sound.mute(!sound.muted);$('party-sound').textContent=sound.muted?'×':'◀Ⅰ';$('party-sound').setAttribute('aria-pressed',String(sound.muted));try{const settings=JSON.parse(localStorage.getItem('ok:settings')||'{}');settings.muted=sound.muted;localStorage.setItem('ok:settings',JSON.stringify(settings))}catch{}void sound.init()};
$('party-sound').setAttribute('aria-pressed',String(sound.muted));$('party-sound').textContent=sound.muted?'×':'◀Ⅰ';
const previewBuddy=()=>{$('buddy-preview').src=buddySrc({buddy:$('buddy').value})};$('buddy').onchange=previewBuddy;previewBuddy();
$('help-toggle').onclick=()=>{$('room-help').hidden=!$('room-help').hidden};
$('edit-rules').onclick=()=>{if(!room?.host||room.phase!=='lobby')return;const r=room.rules;$('edit-visibility').value=room.visibility;for(const [id,value] of Object.entries({'edit-lives':r.startHearts,'edit-seats':room.capacity,'edit-floor':r.passFloor/1000,'edit-cap':r.maxHearts,'edit-points':r.heartPoints,'edit-min':r.minFuse/1000,'edit-max':r.maxFuse/1000}))$(id).value=value;$('settings-error').textContent='';$('room-settings').showModal()};
$('close-rules').onclick=()=>$('room-settings').close();
$('save-rules').onclick=async()=>{if(busy||!room)return;busy=true;$('save-rules').disabled=true;const n=id=>Number($(id).value);try{show(await api('settings',{code:room.code,visibility:$('edit-visibility').value,capacity:n('edit-seats'),rules:{startHearts:n('edit-lives'),maxHearts:n('edit-cap'),heartPoints:n('edit-points'),minFuse:n('edit-min')*1000,maxFuse:n('edit-max')*1000,passFloor:n('edit-floor')*1000}}));$('room-settings').close()}catch(e){$('settings-error').textContent=e.message}finally{busy=false;$('save-rules').disabled=false;controls();schedule(100)}};
function controls(){
 $('answer').disabled=!ownTurn();$('answer').placeholder=ownTurn()?'Name something…':'Wait for the puffer…';$('submit').disabled=!ownTurn()||busy||!$('answer').value.trim();
 $('start').disabled=busy||room?.players.length<2;$('rematch').disabled=busy;$('ready-next').disabled=busy;
}
function drawRing(){
 const n=room.phase==='lobby'?room.capacity:room.players.length;
 const ring=$('ring');ring.dataset.count=n;const key=JSON.stringify([room.players,room.turn,room.phase,n,room.seat]);if(key===ringKey)return;ringKey=key;
 // The local player stays at the bottom of the arena; empty seats remain visible in the lobby.
 const coords=i=>{const a=Math.PI/2+(i-room.seat)*2*Math.PI/n;return {x:50+35*Math.cos(a),y:48+32*Math.sin(a),angle:a}};
 for(const child of [...ring.children])if(Number(child.dataset.seat)>=n)child.remove();
 for(let i=0;i<n;i++){
  const p=room.players[i],pos=coords(i);let seat=ring.querySelector('[data-seat="'+i+'"]');
  if(!seat){seat=document.createElement('div');seat.dataset.seat=i;seat.innerHTML='<div class="seat-rock"></div><div class="seat-diver"><img alt=""><div class="seat-name"></div><div class="party-hearts"></div><div class="party-meter"><i></i></div></div>';ring.append(seat)}
  seat.className='party-seat'+(!p?' empty':p.hearts===0?' out':'')+(p?.me?' local':'')+(room.phase==='playing'&&i===room.turn?' active':'')+(room.phase==='pop'&&i===room.turn?' hit':'');
  seat.style.left=pos.x+'%';seat.style.top=pos.y+'%';seat.style.setProperty('--seat-i',i);
  const diver=seat.querySelector('.seat-diver');diver.hidden=!p;
  if(!p)continue;
  const img=seat.querySelector('img'),src=buddySrc(p);if(img.getAttribute('src')!==src)img.src=src;
  seat.querySelector('.seat-name').textContent=p.name+(p.me?' · YOU':'');
  const hearts=seat.querySelector('.party-hearts');hearts.textContent=room.maxHearts>5?'♥ '+p.hearts+'/'+room.maxHearts:'♥'.repeat(p.hearts)+'♡'.repeat(Math.max(0,room.maxHearts-p.hearts));hearts.setAttribute('aria-label',p.hearts+' hearts');
  const meter=seat.querySelector('.party-meter');meter.title=p.meter+' / '+room.heartsTarget+' extra-heart points';meter.firstChild.style.width=(p.meter/room.heartsTarget*100)+'%';
 }
 const a=coords(room.phase==='lobby'?room.seat:room.turn).angle;
 const position={x:50+22*Math.cos(a),y:48+20*Math.sin(a)};const fish=$('fish');if(fishPosition&&Math.abs(position.x-fishPosition.x)>1)fish.style.setProperty('--face',position.x>fishPosition.x?'-1':'1');fish.style.left=position.x+'%';fish.style.top=position.y+'%';fishPosition=position;
 $('fish').classList.toggle('sleeping',room.phase==='lobby');
}
function show(next){
 if(room&&room.code===next.code&&(next.version<lastVersion||next.version===lastVersion&&next.serverNow<room.serverNow))return;
 const prior=room,changed=next.version!==lastVersion;if(!room||room.code!==next.code)window.okMetric?.('Party:Entered');
 if(next.phase!==room?.phase){
   if(next.phase==='finished')window.okMetric?.('Party:Finished');
   if(next.phase==='lobby')window.okMetric?.('Party:Lobby');
   if(next.phase==='playing' && room?.phase!=='pop'){
     window.okMetric?.('Party:Playing');
     if(next.players?.length)window.okMetric?.('Party:'+next.players.length+' players');
     if(next.rated)window.okMetric?.('Party:Rated');
     if(next.visibility==='public')window.okMetric?.('Party:Public');
   }
 }
 if(room?.phase!==next.phase||room?.players.length!==next.players.length||room?.chat?.at(-1)?.id!==next.chat?.at(-1)?.id)activity=Date.now();
 showObserver(next);
 room=next;lastVersion=next.version;tensionAt=performance.now();
 $('entry').hidden=true;$('room').hidden=false;$('room-code').textContent=room.code;
 document.body.dataset.partyPhase=room.phase;$('lobby').hidden=room.phase!=='lobby';$('match').hidden=room.phase==='lobby';
 const rule=room.rules;$('room-rules').textContent=rule?rule.startHearts+' starting hearts · '+rule.passFloor/1000+'s min. turn · '+room.capacity+' seats · '+rule.heartPoints+' points / heart · '+rule.maxHearts+' heart cap':'';$('edit-rules').hidden=!room.host||room.quick||room.phase!=='lobby';
 $('room-visibility').textContent=room.rated?'RATED':room.visibility.toUpperCase();$('room-phase').textContent=room.phase==='lobby'?'LOBBY':room.phase==='finished'?'FINISHED':room.phase==='pop'?'POP!':'IN PLAY';$('ready-label').textContent=room.phase==='lobby'?'READY':'AFLOAT';$('ready-count').textContent=(room.phase==='lobby'?room.players.length:room.players.filter(p=>p.hearts>0).length)+'/'+(room.phase==='lobby'?room.capacity:room.players.length);$('alive-count').textContent=room.players.length;$('tab-answers').hidden=room.phase==='lobby';if(room.phase==='lobby'&&sidebar==='answers')setSidebar('players');renderChat();$('answer-form').hidden=room.phase==='lobby'||room.phase==='finished';drawRing();if(room.phase==='lobby'){$('fish').classList.remove('pop');$('fish').style.setProperty('--inflate','1');$('fish-label').textContent='Z z z';$('last').textContent='';$('end').hidden=true;}
 $('start').hidden=!room.host||room.quick;$('copy').hidden=room.rated;$('lobby-note').textContent=room.quick?(room.rated?'Rated · ':'Quick Play · ')+room.players.length+' / '+room.capacity+' divers · starts automatically when full.':(room.visibility==='public'?'Public room · ':'Private room · ')+'Host can start with two or more players ('+room.players.length+'/'+room.capacity+').';const roster=JSON.stringify([room.phase==='lobby',room.players]);if(roster!==rosterKey){rosterKey=roster;$('lobby-members').replaceChildren(...room.players.map(p=>{const el=document.createElement('div');el.className='party-player-row'+(p.hearts===0?' out':'');const img=document.createElement('img');img.src=buddySrc(p);img.alt='';const label=document.createElement('span');label.textContent=p.name+(p.host?' · HOST':'')+(p.me?' · YOU':'');const count=document.createElement('b');count.textContent=room.phase==='lobby'?'READY':'♥ '+p.hearts;el.append(img,label,count);return el}));}
 if(room.phase!=='lobby'){
  const key=room.code+':'+room.turnId;if(key!==turnKey){turnKey=key;confirmation=null;$('answer').value='';$('submit').textContent='PASS →';$('note').textContent='';if(ownTurn()&&document.activeElement!==$('chat-message'))requestAnimationFrame(()=>focusAnswer($('answer')));else if(document.activeElement===$('answer'))$('answer').blur()}
  $('category').textContent='CATEGORY '+(room.category+1);$('prompt').textContent=room.prompt;
  $('turn-status').textContent=room.phase==='finished'?'MATCH COMPLETE':room.phase==='pop'?'POP!':ownTurn()?'YOUR TURN — PASS IT!':room.players[room.turn].name+' has the puffer';
  drawRing();$('fish').style.setProperty('--inflate',String(1+room.tension*.55));$('fish').style.setProperty('--pulse',String(Math.max(.32,1.2-room.tension*.8))+'s');$('fish').style.setProperty('--worry',String(room.tension));$('fish').classList.toggle('pop',room.phase==='pop'||room.phase==='finished');
  $('fish-label').textContent=room.phase==='playing'?(ownTurn()?'QUICK!':'PASS THE PUFFER'):'POP!';
  const u=JSON.stringify([room.category,room.used]);if(u!==usedKey){usedKey=u;$('used-count').textContent=room.used.length;$('used').replaceChildren(...[...room.used].reverse().map(a=>{const li=document.createElement('li');li.style.color=TIERS[a.tier]?.color;li.textContent=a.answer+' · '+a.score;return li}))}
  const l=room.last;$('last').textContent=l?.type==='pass'?l.name+' · '+l.answer+' · +'+l.score+(l.extra?' · EXTRA HEART!':''):l?.type==='pop'?l.name+' lost a heart!':'';
  if(prior&&changed&&room.turnId!==prior.turnId&&l){playEffect(l);sound.event(l.type==='pop'?'miss':l.tier||'submit');$('last').classList.remove('party-event');void $('last').offsetWidth;$('last').classList.add('party-event');if(l.type==='pass')$('last').style.color=TIERS[l.tier]?.color||'#ffd166';else $('last').style.color='#ff5d8f';}
  $('answer-form').hidden=room.phase==='finished';$('end').hidden=room.phase!=='finished';$('rematch').hidden=!room.host||room.rated;$('copy').hidden=room.rated;
  if(room.phase==='finished'){
   $('winner').textContent=room.players[room.winner]?.name+' WINS!';
   if(finishKey!==room.matchId){finishKey=room.matchId;const me=room.players.find(p=>p.me),winner=room.players[room.winner];$('winner-buddy').src=buddySrc(winner||{});$('finish-kicker').textContent=winner?.me?'YOU ARE THE LAST DIVER AFLOAT':'LAST DIVER AFLOAT';const placements=room.placements||[];const rank=placements.find(r=>r.seat===room.seat)?.placement;$('finish-summary').textContent=(rank?'YOUR PLACE #'+rank+' · ':'')+(me?.total||0)+' RARITY POINTS';$('finish-placements').replaceChildren(...placements.map(r=>{const player=room.players[r.seat],li=document.createElement('li'),position=document.createElement('b'),img=document.createElement('img'),name=document.createElement('span'),score=document.createElement('small');li.className=player.me?'me':'';position.textContent='#'+r.placement;img.src=buddySrc(player);img.alt='';name.textContent=player.name+(player.me?' · YOU':'');score.textContent=player.total+' PTS';li.append(position,img,name,score);return li}));if(winner?.me)sound.event('krillion');}
   $('next-game').hidden=room.rated;$('next-queue').hidden=!room.rated;
   const ready=room.players.filter(p=>p.nextReady).length,me=room.players.find(p=>p.me);
   $('next-ready').textContent=ready+'/'+room.players.length+' divers ready';$('ready-next').textContent=me?.nextReady?'READY ✓ · CANCEL':'READY FOR NEXT GAME';
   if(!room.rated&&$('auto-rematch').checked&&!me?.nextReady&&autoReadyKey!==room.matchId&&!busy){autoReadyKey=room.matchId;void readyNext(true)}
   $('rating-results').replaceChildren(...(room.ratingResults||[]).sort((a,b)=>a.placement-b.placement).map(r=>{const p=document.createElement('p'),player=room.players[r.seat];p.textContent=r.placement+'. '+player.name+' · '+(r.delta>=0?'+':'')+r.delta+' rating';return p}));
  }
 }
 controls();
 if(!prior||prior.code!==room.code){const u=new URL(location.href);u.searchParams.set('room',room.code);u.searchParams.delete('queue');u.searchParams.delete('size');history.replaceState(null,'',u)}
 try{sessionStorage.setItem('ok:party-room',room.code)}catch{}
}
let activity=Date.now(),tensionAt=0,failures=0,stopped=false,controller=null,urgent=false;
function schedule(delay=0){
 clearTimeout(timer);
 if(stopped||!room||polling)return;
 if(document.hidden){
  if(room.phase==='finished')return;
  // Lobbies need a lease, and active fuses advance on server requests.
  delay=Math.max(delay,room.phase==='lobby'?40000:2500);
 }
 timer=setTimeout(poll,delay);
}
function wake(){
 urgent=true;activity=Date.now();failures=0;
 controller?.abort();
 if(room)schedule();else void refreshRooms();
}
async function poll(){
 if(stopped||!room||polling)return;
 if(busy){schedule(100);return}
 polling=true;
 const idle=Date.now()-activity;
 const quiet=idle>60000&&(room.phase==='finished'&&!room.players.some(p=>p.nextReady)||room.phase==='lobby'&&room.players.length===1&&!room.quick);
 const since=urgent||failures||document.hidden||quiet?undefined:room.version;
 urgent=false;
 controller=new AbortController();
 const timeout=setTimeout(()=>controller?.abort(),15000);
 const start=performance.now();
 let delay=0;
 try{
  const next=await api('status',undefined,controller.signal,since);
  if(!controller.signal.aborted){
   show(next);error('');failures=0;
   // Bound request rate even against an older server without waiting support.
   delay=quiet&&idle<=Date.now()-activity?Math.min(8000,idle/30):Math.max(0,500-(performance.now()-start));
  }
 }catch(e){
  if(!urgent&&!document.hidden)error(e.message);
  if(e.status===404||e.status===403)stopped=true;
  delay=Math.min(10000,500*2**(++failures))*(.85+Math.random()*.3);
 }finally{
  clearTimeout(timeout);controller=null;polling=false;schedule(urgent?0:delay);
 }
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)wake();
 else{controller?.abort();schedule()}
});
addEventListener('online',wake);
addEventListener('pageshow',e=>{if(e.persisted)wake()});
for(const event of ['pointerdown','keydown'])addEventListener(event,()=>{
 if(room&&Date.now()-activity>60000)wake();
 activity=Date.now();
});
// Keep the original visual cadence using only public tension and maxFuse.
setInterval(()=>{
 if(document.hidden||room?.phase!=='playing')return;
 const tension=Math.min(1,room.tension+(performance.now()-tensionAt)/room.rules.maxFuse);
 const style=$('fish').style;
 style.setProperty('--inflate',String(1+tension*.55));
 style.setProperty('--pulse',String(Math.max(.32,1.2-tension*.8))+'s');
 style.setProperty('--worry',String(tension));
},500);
async function enter(action){
 if(busy)return;busy=true;error('');$('create').disabled=$('join').disabled=$('quick').disabled=$('rated').disabled=true;void sound.init();
 const name=$('name').value.trim(),code=$('code').value.trim().toUpperCase();
 try{show(await api(action,{name,code,visibility:$('visibility').value,capacity:Number(['quick','rated'].includes(action)?$('quick-size').value:$('capacity').value),buddy:$('buddy').value,...(action==='create'?{rules:{startHearts:Number($('start-hearts').value),maxHearts:Number($('max-hearts').value),heartPoints:Number($('heart-points').value),minFuse:Number($('min-fuse').value)*1000,maxFuse:Number($('max-fuse').value)*1000,passFloor:Number($('pass-floor').value)*1000}}:{})}));try{localStorage.setItem('ok:mp-name',name);const settings=JSON.parse(localStorage.getItem('ok:settings')||'{}');settings.buddy=$('buddy').value;localStorage.setItem('ok:settings',JSON.stringify(settings))}catch{}schedule(450)}
 catch(e){error(e.message)}finally{busy=false;$('create').disabled=$('join').disabled=$('quick').disabled=$('rated').disabled=false;controls()}
}
$('create').onclick=()=>enter('create');$('join').onclick=()=>enter('join');$('quick').onclick=()=>enter('quick');$('rated').onclick=()=>enter('rated');
const queueParams=new URLSearchParams(location.search);if(queueParams.get('queue')==='rated'&&$('name').value.trim()){const size=queueParams.get('size');if(['2','3','6','10'].includes(size))$('quick-size').value=size;setTimeout(()=>enter('rated'),0)}
async function showRating(stats){try{const r=stats??await api('rating');$('rating').textContent='Rating '+r.rating+' · '+r.games+' matches · '+r.wins+' wins'}catch{$('rating').textContent='Rating unavailable'}}
let listing=false,initial=true;
async function refreshRooms(){
 if(room||busy&&!initial||document.hidden||listing)return;
 listing=true;
 try{
  let rooms;
  if(initial){
   initial=false;
   const response=await fetch('/api/party/rooms?rating=1',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).catch(()=>null);
   void showRating(response?.stats);
   rooms=response?.rooms;
  }
  rooms??=(await api('rooms')).rooms;
  if(room)return;
  const box=$('public-rooms');box.replaceChildren();
  $('directory-count').textContent=rooms.length?'· '+rooms.length:'';if(!rooms.length){box.textContent='No open rooms. Host one or try Quick Play.';return}
  for(const r of rooms){
   const row=document.createElement('div'),label=document.createElement('span'),join=document.createElement('button');
   row.className='party-public-row';const code=document.createElement('b');code.textContent=r.code;label.textContent=r.host+' · '+r.count+'/'+r.capacity+' · IN THE LOBBY'+(r.quick?' · QUICK':'');row.append(code);
   join.textContent='JOIN';join.onclick=()=>{$('code').value=r.code;void enter('join')};row.append(label,join);box.append(row);
  }
 }catch(e){if(!room)$('public-rooms').textContent='Could not load public rooms.'}finally{listing=false}
}
$('refresh-rooms').onclick=refreshRooms;void refreshRooms();setInterval(refreshRooms,10000);
$('leave').onclick=async()=>{if(!room||busy)return;busy=true;stopped=true;clearTimeout(timer);controller?.abort();try{await api('leave',{code:room.code});try{sessionStorage.removeItem('ok:party-room')}catch{}location.href='/party.html'}catch(e){busy=false;error(e.message);stopped=false;schedule()}};

async function command(action){if(busy||!room)return;busy=true;controls();try{show(await api(action,{code:room.code}));error('')}catch(e){error(e.message)}finally{busy=false;controls();schedule(100)}}
$('start').onclick=()=>command('start');$('rematch').onclick=()=>command('rematch');
$('answer-form').onsubmit=async e=>{
 e.preventDefault();if(!ownTurn()||busy)return;const answer=$('answer').value.trim();if(!answer)return;
 busy=true;controls();const token=room.turnId;
 try{
  const r=await api('answer',{code:room.code,turnId:token,answer,confirm:confirmation===answer});
  if(room.turnId!==token)return;
  if(r.state){show(r.state);sound.event('submit')}
  else if(r.correction){confirmation=r.correction;$('answer').value=r.correction;$('submit').textContent='CONFIRM';$('note').textContent='Did you mean '+r.correction+'?'}
  else if(r.rejected){confirmation=null;$('submit').textContent='PASS →';$('note').textContent=r.message;sound.event('reject')}
 }catch(e){$('note').textContent=e.message}finally{busy=false;controls();schedule(100)}
};
$('answer').oninput=()=>{if($('answer').value!==confirmation){confirmation=null;$('submit').textContent='PASS →';$('note').textContent=''}controls()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('copy').textContent='COPIED'}catch{error('Share room code '+room.code)}};

// A reload with the same browser identity reconnects rather than creating a new seat.
(async()=>{
 const code=$('code').value;if(!code||busy||room)return;
 busy=true;
 try{const res=await fetch('/api/party/status?code='+encodeURIComponent(code),{cache:'no-store',signal:AbortSignal.timeout(10000)});if(res.ok){show(await res.json());schedule(450)}}catch{}finally{busy=false;controls()}
})();

installViewport({onChange:m=>{if(m.keyboard&&[$('answer'),$('chat-message')].includes(document.activeElement))requestAnimationFrame(()=>{const input=document.activeElement;if(![$('answer'),$('chat-message')].includes(input))return;const r=input.getBoundingClientRect();if(r.bottom>m.top+m.height-8||r.top<m.top)input.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})})}});

window.okPlay=()=>!room?['Browsing','']:room.phase==='finished'?['Results','']:
  [room.phase==='lobby'?'Party lobby':'Party',room.code];
