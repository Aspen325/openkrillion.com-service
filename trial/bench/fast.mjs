// For bounded spelling checks, reuse three rows and precompute key
// neighbors and insertion costs. Fall back for general distance calls.
const adjacentCodes = new Uint32Array(128);
for (const [letter,near] of neighbors)
  for (const other of near) if (other) adjacentCodes[letter.charCodeAt(0)] |= 1 << (other.charCodeAt(0)-97);
function fastCost(a,b,limit){
  if(a.length>256||b.length>256)return distance(a,b,limit,true);
  const stride=b.length+1;
  const cells=new Float64Array(stride*4);
  let prev=0,cur=stride,next=2*stride;
  const costs=3*stride;
  for(let j=1;j<stride;j++){
    const cost=skipCost(b,j-1);
    cells[costs+j]=cost;cells[cur+j]=cells[cur+j-1]+cost;
  }
  let lastMin=0;
  for(let i=1;i<=a.length;i++){
    const del=skipCost(a,i-1),x=a.charCodeAt(i-1),near=adjacentCodes[x];
    let min=cells[next]=cells[cur]+del;
    for(let j=1;j<stride;j++){
      const y=b.charCodeAt(j-1);
      const change=x===y?0:(near & (1 << (y-97)))?3:Infinity;
      let v=Math.min(cells[next+j-1]+cells[costs+j],cells[cur+j]+del,cells[cur+j-1]+change);
      if(i>1&&j>1&&x===b.charCodeAt(j-2)&&a.charCodeAt(i-2)===y)v=Math.min(v,cells[prev+j-2]+2);
      cells[next+j]=v;min=Math.min(min,v);
    }
    if(min>limit&&lastMin+2>limit)return limit+1;
    lastMin=min;
    const tmp=prev;prev=cur;cur=next;next=tmp;
  }
  return cells[cur+b.length];
}
