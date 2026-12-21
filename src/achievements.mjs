// Stable IDs also identify titles and pinned medals. Never accept a score,
// achievement, level or XP amount from the client.
export const groups=['First dives','Hall of shame','Depth','Skill','Multiplayer','Career','Secrets'];
export const ranks=['Common','Uncommon','Rare','Legendary','Mythical','Secret'];
export const bonuses=[20,40,75,125,200,100];
export const diveXP={daily:100,practice:40,multi:75};
const rows=[
 ['socks',0,'Wet Socks','Finish your first solo dive.'],
 ['counts',0,'That Counts?','Score with an automatically corrected answer.'],
 ['nemo',0,'Finding Nemo','Find a Rare answer.'],
 ['float',0,'No Floaties','Score on all seven rounds.',7],
 ['camera',1,'Mom, Get the Camera','Find your first Krillion.'],
 ['identity',1,'Identity Crisis','Finish dives with three different buddies.',3],
 ['platter',1,'Seafood Platter','Collect all six rarities across dives.',6],

 ['cooked',0,'Absolutely Cooked','Finish with zero points.'],
 ['npc',1,'NPC','Get seven Planktons in one dive.',7],
 ['brain',0,'Brain Not Found','Score zero three rounds in a row.',3],
 ['hit',1,'One Hit Wonder','Get one Krillion and six zeros.'],
 ['fell',1,'Bro Fell Off','Start with a Krillion and end with three zeros.'],
 ['actually',2,'Well Actually 🤓','Get five Too Clevers in one dive.',5],
 ['cardio',2,'Cardio Only','Finish three dives at 1,000m or less.',3],

 ['shallow',0,'Shallow Thoughts','Reach 2,000m.',2000],
 ['mid',1,'Perfectly Mid','Finish at exactly 3,500m.'],
 ['built',2,'Built Different','Reach 5,000m.',5000],
 ['aqua',3,'Aquaman','Reach 6,000m.',6000],
 ['six',3,'6–7','Finish at exactly 6,700m.'],
 ['job',4,'YOU HAD ONE JOB','Finish at exactly 6,850m.'],
 ['talent',4,'Generational Talent','Find all seven Krillions in one dive.',7],

 ['clutch',1,'Clutch Gene','Score in the last second before time runs out.'],
 ['big',2,'Big Brain','Find three Krillions in one dive.',3],
 ['locked',2,'Locked In','Score in five seconds or less on all seven rounds.',7],
 ['growth',2,'Character Development','Improve your rarity four times in a row.',4],
 ['sense',3,'No Common Sense','Get Rare or better on all seven rounds.',7],
 ['wiki',3,'Wikipedia Editor','Find four Krillions in a row.',4],
 ['human',4,'Is This Guy Human?','Reach 6,000m on three different first-attempt Daily Dives.',3],

 ['grass',0,'Grass Has Been Touched','Finish a multiplayer dive.'],
 ['shared',1,'Shared Brain Cell','Match the same rival’s answer three times in one game.',3],
 ['again',1,'Run It Back','Lose, then win the very next rematch.'],
 ['photo',2,'Photo Finish','Win by exactly five points.'],
 ['plot',2,'Plot Armor','Go from last to first on the final round with 4+ players.'],
 ['enemy',3,'Public Enemy','Win three multiplayer dives in a row with 4+ players.',3],
 ['main',4,'Main Character','Win a full 12-player room outright.'],

 ['regular',0,'Regular Customer','Finish seven different solo dives.',7],
 ['bard',1,'Shakespeare','Find 100 different correct answers.',100],
 ['explore',1,'Deep Sea Explorer','Travel 100,000m across solo dives.',100000],
 ['certified',2,'Certified Diver','Finish 50 different solo dives.',50],
 ['marine',2,'Marine Biologist','Find 50 different Krillion answers.',50],
 ['dictionary',3,'Living Dictionary','Find 1,000 different correct answers.',1000],
 ['touch',4,'Touch Grass','Finish all 137 original archived dives.',137],

 ['poke',5,'Stop Touching Me','Tap your buddy 20 times during one dive.'],
 ['chosen',5,'The Chosen One','Redeem a secret code.'],
 ['sandwich',5,'Krill Sandwich','Find a Krillion between two Planktons.'],
 ['taste',5,'Taste the Ocean','Find all six rarities in one dive.'],
 ['copy',5,'Copy Paste','Score three different answers in a row starting with the same letter.'],
 ['race',5,'Racecar','Get a mirrored seven-round pattern with at least three rarities.'],
 ['boss',5,'The Final Boss','Unlock all other 48 achievements.']
];
export const awards=rows.map(([id,rarity,name,goal,target=1],i)=>({
 id,rarity,name,goal,target,group:Math.floor(i/7),xp:bonuses[rarity],
 ranked:i>=16&&i<=27
}));
export function levelAt(xp){
 let level=1,needed=200,within=xp;
 while(within>=needed){within-=needed;level++;needed+=50}
 return {level,within,needed};
}
const longest=(arr,test)=>{
 let n=0,best=0;
 arr.forEach((v,i)=>{n=test(v,i)?n+1:0;best=Math.max(n,best)});
 return best;
};
export function evaluate(events,codeFound=false,requestedRun=null){
 const best={},unlocked=[],editions=new Set(),words=new Set(),gold=new Set(),tiers=new Set(),buddies=new Set(),archive=new Set(),bigDays=new Set();
 let xp=0,deepest=0,distance=0,solo=0,multi=0,wins=0,streak=0,easy=0,summary=null;
 const previous=new Map();
 function mark(key,value=true){best[key]=Math.max(best[key]||0,Number(value)||0)}
 function award(){
  if(unlocked.length===48)mark('boss');
  for(const a of awards){
   if((best[a.id]||0)<a.target||unlocked.includes(a.id))continue;
   unlocked.push(a.id);xp+=a.xp;
   if(unlocked.length===48)mark('boss');
  }
 }
 for(const event of events){
  if(codeFound&&codeFound<=event.finished&&!best.chosen){mark('chosen');award()}
  const {id,mode,rounds,edition}=event;
  const before=xp,prior=unlocked.length;
  xp+=diveXP[mode];
  if(mode==='multi'){
   const {won,lost,size,matched,margin,comeback,room,match}=event;
   multi++;if(won)wins++;
   mark('grass');mark('shared',matched);
   const last=previous.get(room);
   if(won&&last?.lost&&last.match+1===match)mark('again');
   previous.set(room,{match,lost});
   if(won&&margin===5)mark('photo');
   if(won&&size>=4&&comeback)mark('plot');
   streak=won&&size>=4?streak+1:0;mark('enemy',streak);
   if(won&&size===12)mark('main');
  }else{
   solo++;
   const scores=rounds.map(r=>r.score),answers=rounds.map(r=>(r.answer||'').trim().toLowerCase());
   const depth=scores.reduce((sum,n)=>sum+n*10,0);
   const count=n=>scores.filter(v=>v===n).length;
   const gems=count(100),valid=7-count(0),unique=new Set(scores.filter(Boolean));
   editions.add(edition);distance+=depth;deepest=Math.max(deepest,depth);
   if(event.original)archive.add(edition);
   if(event.buddy)buddies.add(event.buddy);
   rounds.forEach((r,i)=>{
    if(!r.score)return;
    tiers.add(r.score);words.add(answers[i]);if(r.score===100)gold.add(answers[i]);
    if(r.corrected)mark('counts');
   });
   mark('socks');mark('nemo',scores.includes(60));mark('float',valid);mark('camera',gems);
   mark('identity',buddies.size);mark('platter',tiers.size);
   mark('cooked',!depth);mark('npc',count(10));mark('brain',longest(scores,n=>!n));
   mark('hit',gems===1&&valid===1);mark('fell',scores[0]===100&&scores.slice(4).every(v=>!v));
   mark('actually',count(15));if(depth<=1000)mark('cardio',++easy);
   mark('shallow',depth);mark('mid',depth===3500);
   if(event.ranked){
    mark('built',depth);mark('aqua',depth);mark('six',depth===6700);mark('job',depth===6850);mark('talent',gems);
    mark('clutch',rounds.some(r=>r.score&&r.ms>=24000&&r.ms<=25000));
    mark('big',gems);
    mark('locked',rounds.filter(r=>r.score&&r.ms!=null&&r.ms>=0&&r.ms<=5000).length);
    mark('growth',longest(scores,(v,i)=>i>0&&scores[i-1]>0&&v>scores[i-1]));
    mark('sense',scores.filter(v=>v>=60).length);mark('wiki',longest(scores,v=>v===100));
    if(depth>=6000)bigDays.add(edition);
    mark('human',bigDays.size);
   }
   mark('regular',editions.size);mark('bard',words.size);mark('explore',distance);
   mark('certified',editions.size);mark('marine',gold.size);mark('dictionary',words.size);mark('touch',archive.size);
   mark('poke',event.poked);mark('taste',unique.size===6);
   for(let i=0;i<5;i++){
    if(scores[i]===10&&scores[i+1]===100&&scores[i+2]===10)mark('sandwich');
    const trio=answers.slice(i,i+3);
    if(new Set(trio).size===3&&trio.every(a=>/^\p{L}/u.test(a)&&a[0]===trio[0][0]))mark('copy');
   }
   mark('race',valid===7&&unique.size>=3&&scores.every((v,i)=>v===scores[6-i]));
  }
  award();
  if(id===requestedRun)summary={xp:xp-before,badges:unlocked.slice(prior),levelUp:levelAt(xp).level>levelAt(before).level};
 }
 if(codeFound){mark('chosen');award()}
 return {xp,...levelAt(xp),solo,multi,wins,deepest,distance,summary,unlocked,
  badges:awards.map(a=>a.group===6&&!unlocked.includes(a.id)
    ?{id:a.id,group:6,rarity:5,hidden:true,name:'???',xp:a.xp}
    :{...a,progress:Math.min(best[a.id]||0,a.target)})};
}
