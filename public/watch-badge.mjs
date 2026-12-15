let badge,expiry;
export function showObserver(state){
 if(['lobby','finished'].includes(state.phase)){badge?.remove();return}
 if(state.watchUntil===undefined)return;
 clearTimeout(expiry);
 const remaining=state.watchUntil-state.serverNow;
 if(!(remaining>0)){badge?.remove();return}
 if(!badge){
   badge=document.createElement('button');
   badge.type='button';
   badge.title='An admin is spectating this game';
   badge.style.cssText='position:fixed;right:8px;bottom:calc(8px + env(safe-area-inset-bottom));z-index:99999;display:flex;align-items:center;gap:4px;background:#071b30;color:white;border:1px solid #ff6868;border-radius:16px;padding:4px 7px;font:600 11px system-ui;cursor:pointer';
   const icon=new Image(18,18);
   icon.src='/assets/krill.svg';
   icon.alt='';
   icon.style.filter='brightness(0) saturate(100%) invert(39%) sepia(99%) saturate(2759%) hue-rotate(336deg) brightness(110%)';
   badge.append(icon,'Admin watching');
   badge.onclick=()=>alert('An admin is spectating. They can see the game and revealed answers, but cannot play from spectator mode.');
 }
 if(!badge.isConnected)document.body.append(badge);
 expiry=setTimeout(()=>badge.remove(),remaining);
}
