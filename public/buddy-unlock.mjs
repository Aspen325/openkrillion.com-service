// Cosmetic-only Easter egg. Count actual activations; no timing requirement.
export const UNLOCK_KEY='ok:all-buddies';
export const UNLOCK_TAPS=20;
export function nextTap(previous,now){
 const count=(previous?.count||0)+1;
 return {count,at:now,unlocked:count>=UNLOCK_TAPS};
}
export function allBuddiesUnlocked(storage){
 try{return storage.getItem(UNLOCK_KEY)==='true'}catch{return false}
}
export function bindBuddyUnlock(banner,{enabled=()=>true,onUnlock=()=>{}}={}){
 let previous=null,unlocked=false;
 banner.dataset.secretTaps='0';
 // Count click only, since each physical tap produces exactly one click on
 // touch-action:none and this also works with mouse and assistive input.
 banner.addEventListener('click',()=>{
  if(!enabled()||unlocked)return;
  previous=nextTap(previous,performance.now());
  banner.dataset.secretTaps=String(previous.count);
  if(!previous.unlocked)return;
  unlocked=true;
  try{localStorage.setItem(UNLOCK_KEY,'true')}catch{}
  onUnlock();
 });
}
