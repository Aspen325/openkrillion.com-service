import {TIERS} from './rules.mjs';
import {Sound} from './sound.mjs';
import {installViewport,focusAnswer} from './viewport.mjs';
const $=id=>document.getElementById(id),sound=new Sound();
const buddies=new Set(['krill','krill-gold','schooler','rare','deepcut','evil']);
const buddySrc=p=>'/assets/'+(buddies.has(p.buddy)?p.buddy:'krill')+'.svg';
let room=null,busy=false,polling=false,timer=null,lastVersion=-1,turnKey=null,confirmation=null,ringKey='',usedKey='';
try{$('name').value=localStorage.getItem('ok:mp-name')||'';const settings=JSON.parse(localStorage.getItem('ok:settings')||'{}');sound.mute(!!settings.muted);$('buddy').value=settings.buddy||'krill';if(!$('buddy').value)$('buddy').value='krill'}catch{}
$('code').value=(new URLSearchParams(location.search).get('room')||'').toUpperCase().slice(0,8);
const error=message=>$('error').textContent=message||'';
async function api(action,data){
 const res=await fetch('/api/party/'+action+(data===undefined&&!['rooms','rating'].includes(action)?'?code='+encodeURIComponent(room.code):''),{cache:'no-store',signal:AbortSignal.timeout(15000),...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
 const body=await res.json();if(!res.ok){const e=new Error(body.error||'Connection lost.');e.status=res.status;throw e}return body;
}
const ownTurn=()=>room?.phase==='playing'&&room.turn===room.seat;
function controls(){
 $('answer').readOnly=busy&&ownTurn();$('answer').disabled=!ownTurn();$('submit').disabled=!ownTurn()||busy||!$('answer').value.trim();
 $('start').disabled=busy||room?.players.length<2;$('rematch').disabled=busy;
}
function drawRing(){
 $('ring').dataset.count=room.players.length;const key=JSON.stringify([room.players,room.turn,room.phase]);if(key===ringKey)return;ringKey=key;
 const n=room.players.length;
 $('ring').replaceChildren(...room.players.map((p,i)=>{
  const angle=-Math.PI/2+i*2*Math.PI/n,x=50+37*Math.cos(angle),y=50+35*Math.sin(angle);
  const seat=document.createElement('div');seat.className='party-seat'+(p.hearts===0?' out':'')+(room.phase==='playing'&&i===room.turn?' active':'');seat.style.left=x+'%';seat.style.top=y+'%';
  const img=document.createElement('img');img.src=buddySrc(p);img.alt='';
  const name=document.createElement('strong');name.textContent=p.name+(p.me?' (you)':'')+(room.rated?' · '+p.rating:'');
  const hearts=document.createElement('div');hearts.className='party-hearts';hearts.textContent=room.maxHearts>5?'♥ '+p.hearts+'/'+room.maxHearts:'♥'.repeat(p.hearts)+'♡'.repeat(Math.max(0,room.maxHearts-p.hearts));hearts.setAttribute('aria-label',p.hearts+' hearts');
  const meter=document.createElement('div');meter.className='party-meter';const fill=document.createElement('i');fill.style.width=(p.meter/room.heartsTarget*100)+'%';meter.title=p.meter+' / '+room.heartsTarget+' extra-heart points';meter.append(fill);seat.append(img,name,hearts,meter);return seat;
 }));
 const a=-Math.PI/2+room.turn*2*Math.PI/n;
 $('fish').style.left=(50+18*Math.cos(a))+'%';$('fish').style.top=(50+17*Math.sin(a))+'%';
}
function show(next){
 if(room&&room.code===next.code&&(next.version<lastVersion||next.version===lastVersion&&next.serverNow<room.serverNow))return;
 const prior=room,changed=next.version!==lastVersion;room=next;lastVersion=next.version;
 $('entry').hidden=true;$('room').hidden=false;$('room-code').textContent=room.code;
 document.body.dataset.partyPhase=room.phase;$('lobby').hidden=room.phase!=='lobby';$('match').hidden=room.phase==='lobby';
 const rule=room.rules;$('room-rules').textContent=rule?rule.startHearts+' starting hearts · '+rule.maxHearts+' cap · '+rule.heartPoints+' pts per heart · '+rule.minFuse/1000+'–'+rule.maxFuse/1000+'s fuse · '+rule.passFloor/1000+'s pass floor':'';
 $('start').hidden=!room.host||room.quick;$('copy').hidden=room.rated;$('lobby-note').textContent=room.quick?(room.rated?'Rated · ':'Quick Play · ')+room.players.length+' / '+room.capacity+' divers · starts automatically when full.':(room.visibility==='public'?'Public room · ':'Private room · ')+'Host can start with two or more players ('+room.players.length+'/'+room.capacity+').';$('lobby-members').replaceChildren(...room.players.map(p=>{const el=document.createElement('span');el.textContent=p.name+(p.host?' · host':'')+(p.me?' (you)':'');return el}));
 if(room.phase!=='lobby'){
  const key=room.code+':'+room.turnId;if(key!==turnKey){turnKey=key;confirmation=null;$('answer').value='';$('submit').textContent='PASS →';$('note').textContent='';if(ownTurn())requestAnimationFrame(()=>focusAnswer($('answer')));else if(document.activeElement===$('answer'))$('answer').blur()}
  $('category').textContent='CATEGORY '+(room.category+1);$('prompt').textContent=room.prompt;
  $('turn-status').textContent=room.phase==='finished'?'MATCH COMPLETE':room.phase==='pop'?'POP!':ownTurn()?'YOUR TURN — PASS IT!':room.players[room.turn].name+' has the puffer';
  drawRing();$('fish').style.setProperty('--inflate',String(1+room.tension*.6));$('fish').style.setProperty('--pulse',String(Math.max(.23,1-room.tension*.7))+'s');$('fish').classList.toggle('pop',room.phase==='pop'||room.phase==='finished');
  $('fish-label').textContent=room.phase==='playing'?(ownTurn()?'QUICK!':'PASS THE PUFFER'):'POP!';
  const u=JSON.stringify([room.category,room.used]);if(u!==usedKey){usedKey=u;$('used-count').textContent=room.used.length;$('used').replaceChildren(...[...room.used].reverse().map(a=>{const li=document.createElement('li');li.style.color=TIERS[a.tier]?.color;li.textContent=a.answer+' · '+a.score;return li}))}
  const l=room.last;$('last').textContent=l?.type==='pass'?l.name+' · '+l.answer+' · +'+l.score+(l.extra?' · EXTRA HEART!':''):l?.type==='pop'?l.name+' lost a heart!':'';
  if(prior&&changed&&room.turnId!==prior.turnId&&l){sound.event(l.type==='pop'?'miss':l.tier||'submit');$('last').classList.remove('party-event');void $('last').offsetWidth;$('last').classList.add('party-event');if(l.type==='pass')$('last').style.color=TIERS[l.tier]?.color||'#ffd166';else $('last').style.color='#ff5d8f';}
  $('answer-form').hidden=room.phase==='finished';$('end').hidden=room.phase!=='finished';$('rematch').hidden=!room.host||room.rated;$('copy').hidden=room.rated;
  if(room.phase==='finished'){
   $('winner').textContent=room.players[room.winner]?.name+' WINS!';
   $('rating-results').replaceChildren(...(room.ratingResults||[]).sort((a,b)=>a.placement-b.placement).map(r=>{const p=document.createElement('p'),player=room.players[r.seat];p.textContent=r.placement+'. '+player.name+' · '+(r.delta>=0?'+':'')+r.delta+' rating';return p}));
  }
 }
 controls();
 if(!prior||prior.code!==room.code){const u=new URL(location.href);u.searchParams.set('room',room.code);history.replaceState(null,'',u)}
 try{sessionStorage.setItem('ok:party-room',room.code)}catch{}
}
async function poll(){
 if(!room||polling||busy)return;polling=true;
 try{show(await api('status'));error('')}catch(e){error(e.message);if(e.status===404||e.status===403)clearInterval(timer)}finally{polling=false}
}
async function enter(action){
 if(busy)return;busy=true;error('');$('create').disabled=$('join').disabled=$('quick').disabled=$('rated').disabled=true;void sound.init();
 const name=$('name').value.trim(),code=$('code').value.trim().toUpperCase();
 try{show(await api(action,{name,code,visibility:$('visibility').value,capacity:Number(['quick','rated'].includes(action)?$('quick-size').value:$('capacity').value),buddy:$('buddy').value,...(action==='create'?{rules:{startHearts:Number($('start-hearts').value),maxHearts:Number($('max-hearts').value),heartPoints:Number($('heart-points').value),minFuse:Number($('min-fuse').value)*1000,maxFuse:Number($('max-fuse').value)*1000,passFloor:Number($('pass-floor').value)*1000}}:{})}));try{localStorage.setItem('ok:mp-name',name)}catch{}clearInterval(timer);timer=setInterval(poll,850)}
 catch(e){error(e.message)}finally{busy=false;$('create').disabled=$('join').disabled=$('quick').disabled=$('rated').disabled=false;controls()}
}
$('create').onclick=()=>enter('create');$('join').onclick=()=>enter('join');$('quick').onclick=()=>enter('quick');$('rated').onclick=()=>enter('rated');
async function showRating(){try{const r=await api('rating');$('rating').textContent='Rating '+r.rating+' · '+r.games+' matches · '+r.wins+' wins'}catch{$('rating').textContent='Rating unavailable'}}void showRating();
async function refreshRooms(){
 if(room||busy)return;
 try{const {rooms}=await api('rooms');if(room)return;
  const box=$('public-rooms');box.replaceChildren();
  if(!rooms.length){box.textContent='No open rooms. Host one or try Quick Play.';return}
  for(const r of rooms){
   const row=document.createElement('div'),label=document.createElement('span'),join=document.createElement('button');
   row.className='party-public-row';label.textContent=r.host+' · '+r.count+'/'+r.capacity+(r.quick?' · Quick Play':'');
   join.textContent='JOIN';join.onclick=()=>{$('code').value=r.code;void enter('join')};row.append(label,join);box.append(row);
  }
 }catch(e){if(!room)$('public-rooms').textContent='Could not load public rooms.'}
}
$('refresh-rooms').onclick=refreshRooms;void refreshRooms();setInterval(refreshRooms,10000);
$('leave').onclick=async()=>{if(!room||busy)return;busy=true;clearInterval(timer);try{await api('leave',{code:room.code});try{sessionStorage.removeItem('ok:party-room')}catch{}location.href='/party.html'}catch(e){busy=false;error(e.message);timer=setInterval(poll,850)}};

async function command(action){if(busy||!room)return;busy=true;controls();try{show(await api(action,{code:room.code}));error('')}catch(e){error(e.message)}finally{busy=false;controls();void poll()}}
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
 }catch(e){$('note').textContent=e.message}finally{busy=false;controls();void poll()}
};
$('answer').oninput=()=>{if($('answer').value!==confirmation){confirmation=null;$('submit').textContent='PASS →';$('note').textContent=''}controls()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('copy').textContent='COPIED'}catch{error('Share room code '+room.code)}};

// A reload with the same browser identity reconnects rather than creating a new seat.
(async()=>{
 const code=$('code').value;if(!code||busy||room)return;
 busy=true;
 try{const res=await fetch('/api/party/status?code='+encodeURIComponent(code),{cache:'no-store',signal:AbortSignal.timeout(10000)});if(res.ok){show(await res.json());clearInterval(timer);timer=setInterval(poll,850)}}catch{}finally{busy=false;controls()}
})();

installViewport({onChange:m=>{if(m.keyboard&&document.activeElement===$('answer'))requestAnimationFrame(()=>{const input=$('answer');if(document.activeElement!==input)return;const r=input.getBoundingClientRect();if(r.bottom>m.top+m.height-8||r.top<m.top)input.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})})}});
