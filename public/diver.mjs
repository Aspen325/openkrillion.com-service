import {medal,palette} from './medals.mjs';

const $=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('en-US');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;', '"':'&quot;',"'":'&#39;'}[c]));
const prizes=[
 [5,'Coral frame','A coral border around your portrait.'],
 [10,'Puffer buddy','A spiky new friend in your wardrobe.'],
 [15,'Name colors','Choose your profile color in Edit.'],
 [20,'Sunset reef','A sunset background for your profile.'],
 [25,'Gold krill','A golden buddy for your wardrobe.'],
 [30,'Northern lights','An animated portrait border.'],
 [35,'Bubble trail','A trail of bubbles on your profile.'],
 [40,'The abyss','A deep violet profile background.'],
 [45,'Golden glow','A shimmering golden name.'],
 [49,'The Final Boss','The crowned octopus buddy and title.']
];
const colors=['#f3fbff','#73ffdb','#ff9eba','#ffd56d','#c1adff'];
const backdrops=['Lagoon','Sunset','Abyss'];
const portraitIds=['krill','schooler','rare','deepcut','puffer','evil','krill-gold','orb'];
const meter=(n,total)=>`<span class="xp-meter"><i style="width:${100*Math.min(n,total)/total}%"></i></span>`;
const select=(opts,value)=>opts.map(([v,label])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(label)}</option>`).join('');
const reef=`<svg class="reef" aria-hidden="true" viewBox="0 0 640 160" preserveAspectRatio="xMidYMax slice" shape-rendering="crispEdges">
 <path fill="#90faff" opacity=".09" d="M60 0h38L0 145V89zm52 0h10L22 160H9zM490 0h48L409 160h-21zm74 0h20L473 160h-9z"/>
 <path fill="#031531" opacity=".5" d="M0 83h28v25h34v24h50v10h74v12h156v-9h66v-6h42v-9h32v-16h64v-14h22V87h37V63h35v97H0Z"/>
 <path fill="#05172b" d="M0 108h16v10h15v12h12v9h18v7h59v10h61v4H0Zm640-12h-18v14h-24v13h-22v21h-56v9h-88v7h208Z"/>
 <path stroke="#38e6ce" stroke-width="5" opacity=".5" fill="none" d="M38 138v-18h-9v-15m9 25h9v-12m548 7V96h-8v-8m8 23h10V96m15 15V78h-8V64m8 23h9V71"/>
 <path fill="#ff8a97" d="M17 119V90h4v7h6v4h-6v9h10v5h-10v4zm564 39v-21h4v6h6v-12h5v17h-11v10z"/>
 <g fill="#02162b" opacity=".6" id="school"><path d="M476 34h17v4h5v-3h3v10h-3v-4h-5v3h-17v-3h-5v-4h5zM508 17h12v3h4v-2h3v7h-3v-2h-4v2h-12v-2h-4v-4h4zM514 51h9v2h3v-1h2v5h-2v-1h-3v2h-9v-2h-3v-3h3z"/></g>
 <g stroke="#98f4ff" opacity=".4" fill="none"><circle cx="103" cy="30" r="4"/><circle cx="110" cy="17" r="2"/><circle cx="556" cy="91" r="3"/><circle cx="553" cy="78" r="2"/></g>
</svg>`;

export function installDiver({api,openDialog,read,write,wardrobe}){
 const dialog=$('diver'),body=$('diver-body'),notice=$('diver-note');
 let data=null,tab='profile',group='all',status='all',order='group',detail='',saving=false,revision=0;
 let look=read('ok:look',{});if(!look||typeof look!=='object')look={};
 const count=()=>data.unlocked.length;
 const earned=id=>data.unlocked.includes(id);
 const find=id=>data.badges.find(a=>a.id===id);
 const pinned=id=>data.prefs.pins.includes(id);
 const name=()=>{try{return localStorage.getItem('ok:mp-name')||'Diver'}catch{return look.name||'Diver'}};
 function setReport(next){
  data=next;write('ok:medal-count',count());
  const bg=count()>=40?2:count()>=20?1:0;
  const skin=[0,1,2].includes(look.bg)?Math.min(bg,look.bg):bg;
  const avatar=portraitIds.slice(0,count()>=49?8:count()>=25?7:6).includes(look.avatar)?look.avatar:'krill';
  dialog.dataset.skin=skin;
  dialog.dataset.frame=look.fx===false?0:count()>=30?2:count()>=5?1:0;
  dialog.classList.toggle('bubble-trail',count()>=35&&look.fx!==false);
  dialog.classList.toggle('gold-name',count()>=45&&look.fx!==false);
  const title=find(data.prefs.title)?.name;
  $('diver-head').innerHTML=reef+`<div class="portrait"><img src="/assets/${avatar}.svg" alt=""></div>
   <div class="diver-id"><div class="diver-name"><h2 id="diver-name">${esc(name())}</h2><button data-p="edit">Edit</button></div>
   <div class="diver-title">${title?esc(title):'OpenKrillion diver'}</div>
   <div class="xp-line"><strong>LV ${data.level}</strong>${meter(data.within,data.needed)}<span>${fmt(data.within)} / ${fmt(data.needed)} XP</span></div></div>`;
  $('medal-count').textContent=count()+'/49';
 }
 function error(msg){notice.textContent=msg}
 function go(page){
  tab=page;detail='';error('');render();body.scrollTop=0;
 }
 function card(a){
  const got=earned(a.id),active=detail===a.id;
  const label=a.hidden?'Secret achievement':a.name;
  return `<article class="badge-row ${got?'earned':''}" style="--metal:${palette[a.rarity]}">
   <button data-medal="${a.id}" aria-expanded="${active}" aria-label="${esc(label)} · ${got?'earned':'locked'}">
    ${medal(a,43)}
    <span class="medal-copy"><b>${esc(a.name)}${pinned(a.id)?' ★':''}</b><span>${a.hidden?'Hidden until discovered':esc(a.goal)}</span>
    ${!got&&a.target>1?`<span class="medal-track">${meter(a.progress,a.target)} ${fmt(a.progress)} / ${fmt(a.target)}</span>`:''}</span>
    <span class="badge-tail"><strong>${got?'✓ ':''}${a.xp} XP</strong><small>${data.ranks[a.rarity]}</small></span>
   </button>
   ${active?`<div class="medal-more">${got?`<button data-pin="${a.id}">${pinned(a.id)?'Unpin badge':'Pin badge'}</button><button data-title="${a.id}">${a.id===data.prefs.title?'Clear title':'Use as title'}</button>`:
     a.hidden?'This one is a surprise.':a.ranked?'First-attempt Daily Dives only.':a.group===4?'Finish a multiplayer dive with at least two scoring players.':'Finish any solo dive, including practice.'}</div>`:''}
   </article>`;
 }
 function profilePage(){
  const pins=data.prefs.pins.map(find).filter(Boolean);
  const recent=data.unlocked.slice(-3).reverse().map(find);
  const next=prizes.find(([n])=>n>count());
  return `<div class="diver-row"><h3>Showcase</h3><button data-p="achievements">All achievements →</button></div>
   <div class="pin-slots">${[0,1,2].map(i=>`<button data-slot="${pins[i]?.id||''}">${pins[i]?medal(pins[i],40):'<b>+</b>'}<span>${pins[i]?esc(pins[i].name):'Pin badge'}</span></button>`).join('')}</div>
   <p class="profile-help">Your title and pins appear in multiplayer chat under Players.</p>
   <div class="diver-stats">${[[data.solo+data.multi,'Dives'],[fmt(data.deepest)+'m','Best solo'],[data.wins,'Room wins'],[fmt(data.xp),'Total XP']].map(([v,l])=>`<span><b>${v}</b>${l}</span>`).join('')}</div>
   <div class="diver-row"><h3>${recent.length?'Latest badges':'First badge'}</h3></div>
   ${(recent.length?recent:[data.badges[0]]).map(card).join('')}
   <button data-p="rewards" class="next-prize">${next?`Next reward · ${next[1]} <span>${count()} / ${next[0]} →</span>`:'All rewards unlocked →'}</button>
   <p class="profile-help">Saved in this browser. Clearing cookies resets access to your progress.</p>`;
 }
 function badgePage(){
  let list=data.badges.filter(a=>(group==='all'||a.group===+group)&&(status==='all'||earned(a.id)===(status==='earned')));
  if(order==='rarity')list.sort((a,b)=>b.rarity-a.rarity);
  if(order==='closest')list.sort((a,b)=>Number(earned(a.id))-Number(earned(b.id))||(b.progress/b.target||0)-(a.progress/a.target||0));
  let last=null;
  return `<div class="badge-filters">
    <select id="badge-group" aria-label="Category">${select([['all','All groups'],...data.groups.map((v,i)=>[i,v])],group)}</select>
    <select id="badge-status" aria-label="Status">${select([['all','All'],['earned','Earned'],['locked','Locked']],status)}</select>
    <select id="badge-sort" aria-label="Sort achievements">${select([['group','Category'],['rarity','Rarity'],['closest','Closest']],order)}</select></div>
   <p class="profile-help">Tap a badge to see the rules or equip it. Skill badges and depths of 5,000m or more require a first-attempt Daily Dive.</p>
   ${list.map(a=>{
    const heading=order==='group'?data.groups[a.group]:order==='rarity'?data.ranks[a.rarity]:'Closest first';
    const label=heading!==last?`<h3 class="badge-group">${heading}</h3>`:'';
    last=heading;return label+card(a);
   }).join('')||'<p class="profile-help">No badges here yet. Try another filter.</p>'}`;
 }
 function rewards(){
  return `<div class="diver-row"><h3>Level ${data.level}</h3><strong>${fmt(data.needed-data.within)} XP to level ${data.level+1}</strong></div>
   <p class="profile-help">Finish a Daily Dive for 100 XP, practice for 40 or multiplayer for 75. Each badge gives a one-time XP bonus. Multiplayer needs two scoring players, including you.</p>
   <div class="diver-row"><h3>Badge rewards</h3><button data-p="wardrobe">Wardrobe →</button></div>
   ${prizes.map(([n,title,desc])=>`<div class="prize ${count()>=n?'earned':''}"><b>${n}</b><span><strong>${title}</strong>${desc}</span><i>${count()>=n?'✓':'◇'}</i></div>`).join('')}
   <form id="code-form"><input name="code" aria-label="Secret code" placeholder="Secret code" required maxlength="32" autocomplete="off"><button>Redeem</button></form>`;
 }
 function edit(){
  return `<form id="look-form"><h3>Edit profile</h3>
   <label>Nickname<input name="nickname" maxlength="24" required value="${esc(name())}" autocomplete="off"></label>
   <p class="profile-help">This is also your default multiplayer name. Use a nickname without personal details.</p>
   <label>Portrait<select name="avatar">${select(portraitIds.slice(0,count()>=49?8:count()>=25?7:6).map((id,i)=>[id,['The Krill','Schooler','Rare Squid','Angler','Puffer','Evil Krill','Gold Krill','Boss Octopus'][i]]),look.avatar)}</select></label>
   ${count()>=15?`<label>Name color<select name="color">${select(['Foam','Mint','Coral','Gold','Lilac'].map((v,i)=>[i,v]),look.color)}</select></label>`:''}
   ${count()>=20?`<label>Background<select name="bg">${select(backdrops.slice(0,count()>=40?3:2).map((v,i)=>[i,v]),dialog.dataset.skin)}</select></label>`:''}
   ${count()>=5?`<label><input type="checkbox" name="fx" ${look.fx!==false?'checked':''}> Show unlocked effects</label>`:''}
   <div class="medal-more"><button>Save changes</button><button type="button" data-p="profile">Cancel</button></div></form>`;
 }
 function render(){
  for(const t of dialog.querySelectorAll('nav button'))t.setAttribute('aria-pressed',String(t.dataset.p===tab));
  $('diver-name').style.color=count()>=15?colors[look.color]||colors[0]:colors[0];
  body.innerHTML=tab==='profile'?profilePage():tab==='achievements'?badgePage():tab==='edit'?edit():rewards();
 }
 async function open(page='profile'){
  const seq=++revision;
  group=order=status='all';order='group';error('');
  body.textContent='Loading your dives…';$('diver-head').textContent='';$('medal-count').textContent='';
  if(!dialog.open)openDialog('diver');
  try{
   const report=await api('profile');
   if(seq!==revision)return;
   setReport(report);go(page);
  }catch{body.innerHTML='<button data-p="retry">Couldn’t load progress. Retry →</button>'}
 }
 async function change(values,message){
  if(saving)return;
  saving=true;error('Saving…');
  const seq=++revision;
  try{
   const report=await api('profile',values);
   if(seq!==revision)return;
   setReport(report);render();error(message);
  }catch(e){error(e.message)}
  finally{saving=false}
 }
 dialog.addEventListener('change',e=>{
  if(!e.target.closest('.badge-filters'))return;
  group=$('badge-group').value;status=$('badge-status').value;order=$('badge-sort').value;
  go('achievements');
 });
 dialog.addEventListener('click',e=>{
  const btn=e.target.closest('button');if(!btn)return;
  const d=btn.dataset;
  if(d.p==='retry')return open();
  if(!data||!$('diver-name'))return;
  if(d.p==='wardrobe'){dialog.close();wardrobe();return}
  if(d.p){go(d.p);return}
  if(d.slot!==undefined){
   group='all';status=count()?'earned':'all';order='group';go('achievements');
   if(!d.slot)return;
   detail=d.slot;render();body.querySelector('[aria-expanded=true]')?.scrollIntoView({block:'center'});return;
  }
  if(d.medal){
   const y=body.scrollTop;
   detail=detail===d.medal?'':d.medal;error('');render();body.scrollTop=y;
   const node=body.querySelector('[data-medal="'+d.medal+'"]');
   node.focus({preventScroll:true});node.parentElement.scrollIntoView({block:'nearest'});return;
  }
  const {pins,title}=data.prefs;
  if(d.pin){
   if(!pinned(d.pin)&&pins.length===3)return error('Unpin a badge first. Your showcase holds three.');
   change({title,pins:pinned(d.pin)?pins.filter(v=>v!==d.pin):[...pins,d.pin]},pinned(d.pin)?'Badge removed.':'Badge pinned.');
  }
  if(d.title)change({pins,title:title===d.title?'':d.title},title===d.title?'Title cleared.':'Title equipped.');
 });
 dialog.addEventListener('submit',e=>{
  e.preventDefault();const form=new FormData(e.target);
  if(e.target.id==='code-form')return change({code:form.get('code')},earned('chosen')?'Already discovered.':'The Chosen One unlocked!');
  const nickname=form.get('nickname').trim().replace(/\s+/g,' ');
  if(!nickname)return error('Enter a nickname.');
  look={name:nickname,avatar:form.get('avatar'),color:Number(form.get('color')),bg:form.has('bg')?Number(form.get('bg')):undefined,fx:count()<5||form.has('fx')};
  try{localStorage.setItem('ok:mp-name',nickname)}catch{}
  write('ok:look',look);setReport(data);go('profile');
 });
 $('profile-btn').onclick=()=>open();
 $('trophy-btn').onclick=()=>open('achievements');
 const deepLink=()=>['#profile','#achievements'].includes(location.hash);
 dialog.addEventListener('close',()=>{
  if(deepLink())history.replaceState(history.state,'',location.pathname+location.search);
 });
 const showLink=()=>{if(deepLink())open(location.hash.slice(1))};
 window.addEventListener('hashchange',showLink);showLink();
 return async run=>{
  const link=$('xp-receipt');link.onclick=()=>open('achievements');
  try{
   const report=await api('profile?run='+encodeURIComponent(run));
   if(!link.isConnected||!report.summary)return;
   write('ok:medal-count',report.unlocked.length);
   const {xp,badges,levelUp}=report.summary;
   link.textContent='+'+xp+' XP'+(levelUp?' · Level up':'')+(badges.length?' · '+badges.length+' badge'+(badges.length===1?'':'s'):'')+' →';
  }catch{/* Progress stays available from the menu even on a failed receipt. */}
 };
}
