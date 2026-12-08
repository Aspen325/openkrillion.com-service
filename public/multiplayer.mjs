const $=id=>document.getElementById(id);
let room=null,busy=false,polling=false,offset=0,pollTimer=null,roundKey=null,confirmation=null,locked=false,epoch=0,boardKey='';
const params=new URLSearchParams(location.search);
$('code').value=(params.get('room')||'').toUpperCase().slice(0,8);
try{$('name').value=localStorage.getItem('ok:mp-name')||'';}catch{}
const error=msg=>$('error').textContent=msg||'';
async function api(action,data){
 const url='/api/multiplayer/'+action+(data===undefined?'?code='+encodeURIComponent(room.code):'');
 const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000),...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
 const json=await res.json();if(!res.ok){const e=new Error(json.error||'Connection lost.');e.status=res.status;throw e;}return json;
}
function show(next){
 const previous=room;room=next;offset=next.serverNow-Date.now();
 $('entry').hidden=true;$('room').hidden=false;$('room-code').textContent=room.code;
 $('room-note').textContent=(room.originalDate?'Historical dive '+room.originalDate+' · ':room.sample?'Sample question bank · ':'')+'Invite friends using the room code. Rooms expire after 2 hours.';
 $('phase').textContent={lobby:'Waiting for divers…',countdown:'Get ready to dive!',preview:'Read the prompt',answer:'Find a rare answer',intermission:'Round complete',finished:'Dive complete!'}[room.phase];
 $('start').hidden=!room.host||room.phase!=='lobby';$('start').disabled=room.players.length<2||busy;
 $('board-title').textContent=room.phase==='finished'?'Final leaderboard':'Divers · leaderboard';
 const nextBoard=JSON.stringify([room.phase==='lobby',room.players]);
 if(nextBoard!==boardKey){boardKey=nextBoard;$('board').replaceChildren(...room.players.map((p,i)=>{const li=document.createElement('li'),label=document.createElement('span'),score=document.createElement('strong');label.textContent=(room.phase==='lobby'?'':(i+1)+'. ')+p.name+(p.me?' (you)':'')+(p.host?' · host':'');score.textContent=room.phase==='lobby'?'READY':p.score+' pts';li.append(label,score);return li;}));}
 const stageKey=room.code+':'+room.phase+':'+room.round;if($('room').dataset.stage!==stageKey){$('room').dataset.stage=stageKey;$('play').classList.remove('stage-enter');void $('play').offsetWidth;$('play').classList.add('stage-enter');}
 const active=room.round!==null;$('play').hidden=!active;
 if(active){
  const key=room.code+':'+room.round;
  if(roundKey!==key){roundKey=key;confirmation=null;locked=false;$('answer').value='';$('answer-note').textContent='';$('submit').textContent='DIVE ↓';}
  $('round').textContent='PROMPT '+(room.round+1)+' / 7';$('prompt').textContent=room.prompt;
  const canAnswer=room.phase==='answer'&&!room.submitted&&!locked&&!busy;
  $('answer-form').hidden=room.phase==='intermission'||room.submitted||locked;
  $('answer').disabled=!canAnswer;$('submit').disabled=!canAnswer;
  if(room.submitted||locked)$('answer-note').textContent='Answer locked in. Wait for the next round.';
  if(room.phase==='intermission')$('answer-note').textContent=room.ownResult?((room.ownResult.answer||'No answer')+' · +'+room.ownResult.score+' points'):'No accepted answer · 0 points';
 }
 if(room.phase==='finished'){const top=room.players[0]?.score||0;const winners=room.players.filter(p=>p.score===top).map(p=>p.name);$('phase').textContent=(winners.length===1?'Winner: ':'Tie: ')+winners.join(', ')+' · '+top+' points';}
 tick();
 if(!previous||previous.code!==room.code){const u=new URL(location.href);u.searchParams.set('room',room.code);history.replaceState(null,'',u);}
}
function tick(){
 if(!room||room.deadline===null)return;
 const ms=Math.max(0,room.deadline-(Date.now()+offset));$('seconds').textContent=Math.ceil(ms/1000)+'s';
 const total=room.phase==='answer'?25000:room.phase==='preview'?3000:5000;
 $('bar').style.width=Math.max(0,Math.min(100,ms/total*100))+'%';
 if(!ms&&room.phase==='answer'){$('answer').disabled=true;$('submit').disabled=true;}
}
async function poll(){
 if(!room||polling||busy||room.phase==='finished')return;polling=true;const current=epoch;
 try{const next=await api('status');if(epoch===current&&room){show(next);error('');}}
 catch(e){if(epoch===current){error(e.message);if(e.status===404)clearInterval(pollTimer);}}
 finally{polling=false;}
}
function beginPolling(){clearInterval(pollTimer);pollTimer=setInterval(poll,1500);}
async function enter(action){
 if(busy)return;busy=true;const current=++epoch;error('');$('create').disabled=$('join').disabled=true;
 const name=$('name').value.trim(),code=$('code').value.trim().toUpperCase();
 try{const next=await api(action,{name,code,edition:$('archive-edition').value});if(current!==epoch)return;try{localStorage.setItem('ok:mp-name',name)}catch{}show(next);beginPolling();}
 catch(e){if(current===epoch)error(e.message);}
 finally{if(current===epoch){busy=false;$('create').disabled=$('join').disabled=false;if(room)show(room);}}
}
$('create').onclick=()=>enter('create');$('join').onclick=()=>enter('join');
$('start').onclick=async()=>{if(busy||!room)return;busy=true;const current=epoch;$('start').disabled=true;try{const next=await api('start',{code:room.code});if(current!==epoch)return;show(next);error('')}catch(e){if(current===epoch)error(e.message)}finally{if(current===epoch){busy=false;if(room)show(room)}}};
$('answer-form').onsubmit=async e=>{
 e.preventDefault();if(busy||!room||room.phase!=='answer'||locked)return;
 const answer=$('answer').value.trim();if(!answer)return;
 busy=true;$('submit').disabled=true;const code=room.code,round=room.round,current=epoch;
 try{
  const result=await api('answer',{code,round,answer,confirm:confirmation===answer});
  if(epoch!==current||!room||room.round!==round)return;
  if(result.correction){confirmation=result.correction;$('answer').value=result.correction;$('submit').textContent='CONFIRM ANSWER';$('answer-note').textContent='Did you mean '+result.correction+'? Press confirm.';}
  else if(result.rejected){confirmation=null;$('submit').textContent='DIVE ↓';$('answer-note').textContent=result.message;}
  else if(result.accepted){locked=true;confirmation=null;$('answer-note').textContent='Answer locked in. Wait for the next round.';}
 }catch(e){if(epoch===current)error(e.message)}
 finally{if(epoch===current)busy=false;if(epoch===current&&room){$('submit').disabled=locked;$('answer-form').hidden=locked||room.submitted||room.phase==='intermission';void poll();}}
};
$('copy').onclick=async()=>{if(!room)return;const u=new URL(location.href);u.searchParams.set('room',room.code);try{await navigator.clipboard.writeText(u.href);$('copy').textContent='COPIED';setTimeout(()=>$('copy').textContent='COPY INVITE',1500)}catch{error('Share this room code: '+room.code)}};
$('leave').onclick=()=>{epoch++;busy=false;polling=false;boardKey='';$('create').disabled=$('join').disabled=false;clearInterval(pollTimer);room=null;roundKey=null;locked=false;confirmation=null;$('entry').hidden=false;$('room').hidden=true;error('');const u=new URL(location.href);u.searchParams.delete('room');history.replaceState(null,'',u);};
$('answer').addEventListener('input',()=>{if(confirmation!==$('answer').value){confirmation=null;$('submit').textContent='DIVE ↓';$('answer-note').textContent='';}});
setInterval(tick,200);

(async()=>{try{const res=await fetch('/api/archive'),data=await res.json();if(!data.editions?.length)return;const select=$('archive-edition');select.replaceChildren(new Option('Random historical dive','random'),new Option('Today’s dive','daily'),...data.editions.map(e=>new Option(e.date+' · '+e.answers.toLocaleString()+' answers',e.date)));select.value=data.editions[0].date;}catch{}})();
