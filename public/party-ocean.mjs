// Original low-resolution procedural art, rendered only on resize.
export function installPartyOcean(canvas){
 let width=0,height=0,frame=0;
 const ctx=canvas.getContext('2d',{alpha:false});
 if(!ctx)return;
 function draw(){
  frame=0;const w=canvas.clientWidth,h=canvas.clientHeight;if(w<1||h<1||w===width&&h===height)return;
  width=w;height=h;canvas.width=Math.ceil(w/3);canvas.height=Math.ceil(h/3);
  const W=canvas.width,H=canvas.height;let seed=91723;
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const px=(x,y,a,b,c)=>{ctx.fillStyle=c;ctx.fillRect(Math.floor(x),Math.floor(y),Math.ceil(a),Math.ceil(b))};
  const horizon=Math.round(H*.22),g=ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#174569');g.addColorStop(.22,'#214e70');g.addColorStop(.25,'#345e7b');g.addColorStop(.7,'#345b73');g.addColorStop(1,'#142c40');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  for(let i=0;i<W*H*.22;i++){const x=rand()*W,y=horizon+rand()*(H-horizon);px(x,y,1+rand()*2,1,rand()<.55?'#7291a51c':'#061b3030')}
  for(let j=0;j<13;j++){const y=horizon+(H-horizon)*(j/13)**1.8;ctx.fillStyle=j%2?'#a4c5d508':'#0e30451c';ctx.fillRect(0,y,W,1+Math.floor(j/4))}
  function stone(x,y,r){for(let row=-r;row<=r*.4;row++){const a=Math.sqrt(Math.max(0,1-(row/r)**2))*r*1.2;px(x-a,y+row,a*2,1,row<-r*.5?'#3c627c':row<0?'#25465f':'#122d43')}px(x-r*.5,y-r*.65,r*.6,1,'#60849a66')}
  function weed(x,y,size,side){for(let i=0;i<6;i++){const dx=(i-2.5)*size*.17;for(let j=0;j<size;j++){const t=j/size,xx=x+dx*t+Math.sin(t*2+i)*side*t*4;px(xx,y-j,1+Math.floor((1-t)*1.4),2,'#142f45');if(j%5===2&&j>4)px(xx+(i%2?-3:0),y-j,4,1,'#1c3f54')}}}
  for(let x=-10;x<W+12;x+=7+rand()*11){const r=3+rand()*6;stone(x,horizon+rand()*4,r);if(rand()<.48)weed(x,horizon,8+rand()*21,1)}
  for(const edge of [-1,1])for(let j=0;j<9;j++){const x=edge<0?rand()*W*.13:W-rand()*W*.13,y=H*(.8+rand()*.25),r=4+rand()*12;stone(x,y,r);if(rand()<.8)weed(x,y,12+rand()*25,edge)}
  for(let i=0;i<Math.max(8,W/12);i++)px(rand()*W,rand()*horizon,1,1,'#b3d7df55');
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(draw)};
 const observer=new ResizeObserver(schedule);observer.observe(canvas);schedule();
}
