// Deterministic original pixel seabed: layered silhouettes, dithered sand,
// faceted rocks and sparse coral. The image is drawn once per settled size.
export function installPartyOcean(canvas){
 let width=0,height=0,frame=0,lastKeyboard=false;
 const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)return;
 function draw(){
  frame=0;const w=canvas.clientWidth,h=canvas.clientHeight,keyboard=document.body.classList.contains('keyboard-open');if(w<1||h<1)return;
  if(keyboard&&width===w&&height){lastKeyboard=true;return}
  if(w===width&&h===height&&!lastKeyboard)return;lastKeyboard=false;width=w;height=h;
  canvas.width=Math.ceil(w/3);canvas.height=Math.ceil(h/3);
  const W=canvas.width,H=canvas.height;let seed=91723;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const px=(x,y,a,b,c)=>{ctx.fillStyle=c;ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(a),Math.ceil(b))};
  const horizon=Math.round(H*.23),g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#244f70');g.addColorStop(.23,'#345f7e');g.addColorStop(.24,'#486d84');g.addColorStop(.68,'#36576d');g.addColorStop(1,'#192f43');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  // A broad illuminated patch of sand with pixel-sized ripples.
  for(let y=horizon;y<H;y++){const t=(y-horizon)/(H-horizon),spacing=5+Math.floor(t*11),offset=Math.sin(y*.17)*3;
   for(let x=0;x<W;x+=spacing){if(rand()<.68)px(x+offset+rand()*4,y,1+Math.floor(rand()*3),1,rand()<.5?'#86a7b51b':'#0b283d29')}
  }
  for(let i=0;i<W*H*.12;i++)px(rand()*W,horizon+rand()*(H-horizon),1,1,rand()<.5?'#a0b8c21b':'#112c4328');
  function rock(x,y,r,palette){const [light,mid,shadow]=palette;for(let j=-r;j<=r*.45;j++){const a=Math.sqrt(Math.max(0,1-(j/r)**2))*r*1.16,step=Math.round(a);px(x-step,y+j,step*2,1,j<-r*.55?light:j<0?mid:shadow);if(j>-r*.62&&j<0&&rand()<.35)px(x-step+2+rand()*step,y+j,2,1,light)}px(x-r*.45,y-r*.75,r*.7,1,'#8eabb744');}
  function coral(x,y,size,color,accent){const branches=4+Math.floor(rand()*3);for(let i=0;i<branches;i++){const dx=(i-(branches-1)/2)*size*.28,len=size*(.45+rand()*.55);for(let j=0;j<len;j++){const t=j/len,xx=x+dx*t+Math.sin(i+t*3)*t*2;px(xx,y-j,t<.3?2:1,2,color);if(j>len*.4&&j%5===0){const side=i%2?1:-1;for(let k=0;k<4;k++)px(xx+side*k,y-j-k,1,2,accent)}}}}
  const far=['#436780','#2d4f69','#203c55'],near=['#486e80','#2a495f','#122c40'];
  for(let x=-12;x<W+12;x+=7+rand()*12){const rr=3+rand()*6;rock(x,horizon+rand()*4,rr,far);if(rand()<.65)coral(x,horizon,8+rand()*20,'#294a62','#35566c')}
  for(const side of [-1,1])for(let j=0;j<11;j++){const x=side<0?rand()*W*.12:W-rand()*W*.12,y=H*(.63+rand()*.4),rr=4+rand()*12;rock(x,y,rr,near);if(rand()<.75)coral(x,y,12+rand()*26,'#19384b',rand()<.25?'#755c71':'#30576a')}
  for(let i=0;i<Math.max(8,W/9);i++){const x=rand()*W,y=rand()*horizon;px(x,y,1,1,'#a8d8e555')}
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(draw)};
 new ResizeObserver(schedule).observe(canvas);window.visualViewport?.addEventListener('resize',schedule,{passive:true});document.addEventListener('focusout',schedule);schedule();
}
