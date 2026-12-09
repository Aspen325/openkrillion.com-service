// The visual viewport can move as well as shrink when iPadOS Safari opens its
// keyboard. Keep the layout viewport separate from the visible rectangle.
export function viewportMetrics({width,height,top=0,scale=1,baseline=0,focused=false,touch=false}){
 const h=Math.max(1,Math.round(height)),w=Math.max(1,Math.round(width));
 const keyboard=touch&&focused&&scale<=1.05&&baseline-h>=Math.max(70,baseline*.12);
 return {width:w,height:h,top:Math.max(0,Math.round(top)),keyboard,compact:h<520};
}
export const touchDevice=()=>navigator.maxTouchPoints>0||matchMedia('(pointer:coarse)').matches;
export function focusAnswer(input){
 // Don't force a virtual keyboard open or scroll the page on an iPad with a trackpad.
 if(!touchDevice()&&!input.disabled)input.focus({preventScroll:true});
}
export function installViewport({onChange=()=>{}}={}){
 const root=document.documentElement,body=document.body,vv=window.visualViewport;
 let baseline=0,width=0,frame=0,previous='',last=null;
 const update=()=>{
  frame=0;
  const v=window.visualViewport,focused=document.activeElement?.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]),textarea,[contenteditable=true]')||false,touch=touchDevice();
  const w=Math.round(v?.width||innerWidth),h=Math.round(v?.height||innerHeight),scale=v?.scale||1;
  if(w<1||h<1)return;
  // Zoom gestures should not shrink the game itself.
  if(scale>1.05&&last)return;
  if(Math.abs(w-width)>64){width=w;baseline=Math.max(h,focused?Math.min(innerHeight,screen.height):h)}
  if(!baseline||!focused)baseline=Math.max(h,focused?baseline:0);else baseline=Math.max(baseline,h);
  const m=viewportMetrics({width:w,height:h,top:v?.offsetTop||0,scale,baseline,focused,touch});
  const key=JSON.stringify(m);if(key===previous)return;previous=key;last=m;
  root.style.setProperty('--vh',m.height+'px');root.style.setProperty('--vv-top',m.top+'px');
  root.style.setProperty('--vv-width',m.width+'px');
  body.classList.toggle('keyboard-open',m.keyboard);
  body.classList.toggle('compact-viewport',m.compact);
  onChange(m);
 };
 const queue=()=>{if(!frame)frame=requestAnimationFrame(update)};
 for(const event of ['resize','scroll'])vv?.addEventListener(event,queue,{passive:true});
 window.addEventListener('resize',queue,{passive:true});window.addEventListener('orientationchange',queue,{passive:true});window.addEventListener('pageshow',queue);
 document.addEventListener('focusin',queue);document.addEventListener('focusout',queue);
 update();return queue;
}
