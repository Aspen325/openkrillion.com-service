// Cosmetic-only Easter egg, independent of scores, streaks and server identity.
export const UNLOCK_KEY='ok:all-buddies';
export const UNLOCK_TAPS=20;
export const MAX_TAP_GAP=5000;
export function nextTap(previous,now){
 const count=previous&&now>=previous.at&&now-previous.at<=MAX_TAP_GAP?previous.count+1:1;
 return {count,at:now,unlocked:count>=UNLOCK_TAPS};
}
export function allBuddiesUnlocked(storage){
 try{return storage.getItem(UNLOCK_KEY)==='true'}catch{return false}
}
export function bindBuddyUnlock(banner,{enabled=()=>true,onUnlock=()=>{}}={}){
 let previous=null,unlocked=false;
 const tap=()=>{
  if(!enabled()||unlocked)return;
  try{if(allBuddiesUnlocked(localStorage)){unlocked=true;return}}catch{}
  previous=nextTap(previous,performance.now());
  if(!previous.unlocked)return;
  unlocked=true;
  try{localStorage.setItem(UNLOCK_KEY,'true')}catch{}
  onUnlock();
 };
 // Count one physical pointer release per tap. Mobile browsers may omit the
 // compatibility click during rapid gestures; never count both events.
 if(typeof PointerEvent!=='undefined'){
  let down=null;
  banner.addEventListener('pointerdown',event=>{
   if(event.isPrimary&&event.button===0)down={id:event.pointerId,x:event.clientX,y:event.clientY};
  });
  banner.addEventListener('pointercancel',()=>{down=null});
  banner.addEventListener('pointerup',event=>{
   if(!down||down.id!==event.pointerId)return;
   const movement=Math.hypot(event.clientX-down.x,event.clientY-down.y);down=null;
   if(movement<=24)tap();
  });
  banner.addEventListener('click',event=>{if(event.detail===0&&!(event instanceof PointerEvent&&event.pointerType))tap()});
 }else banner.addEventListener('click',tap);
}
