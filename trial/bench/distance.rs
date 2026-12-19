// Isolated normalized ASCII prototype. No production inputs.
#[cfg(target_arch="wasm32")]
static mut INPUT: [u8;512]=[0;512];
#[cfg(target_arch="wasm32")]
#[no_mangle]
pub extern "C" fn ptr()->*mut u8{std::ptr::addr_of_mut!(INPUT).cast()}
#[cfg(target_arch="wasm32")]
#[no_mangle]
pub extern "C" fn score(a:usize,b:usize,l:u16)->u16{
 if a>256||b>256{return 1000}
 unsafe {cost(&INPUT[..a],&INPUT[256..256+b],l)}
}
const INF:u16=1000;
fn skip(a:&[u8],i:usize)->u16{
 if (i>0&&a[i]==a[i-1])||(i+1<a.len()&&a[i]==a[i+1]){2}
 else if i==0||i+1==a.len(){INF}else{3}
}
const fn table()->[u32;26]{
 let mut t=[0;26];let rows:[&[u8];3]=[b"qwertyuiop",b"asdfghjkl",b"zxcvbnm"];
 let mut y=0;
 while y<3{let mut x=0;while x<rows[y].len(){
  let mut v=0;while v<3{let mut u=0;while u<rows[v].len(){
    if (y==v&&(x+1==u||u+1==x))||(y==v+1&&(u==x||u==x+1))||(v==y+1&&(u==x||u+1==x)){
      t[(rows[y][x]-97) as usize]|=1<<(rows[v][u]-97);
    }u+=1;}v+=1;}x+=1;}y+=1;}t
}
const NEAR:[u32;26]=table();
fn cost(a:&[u8],b:&[u8],limit:u16)->u16{
 if a.len().abs_diff(b.len())>limit as usize{return limit+1}
 let mut r=[[0u16;257];3];
 for j in 1..=b.len(){r[0][j]=(r[0][j-1]+skip(b,j-1)).min(INF)}
 let mut prev=0;
 for i in 1..=a.len(){
  let (n,p,q)=(i%3,(i+2)%3,(i+1)%3);
  let del=skip(a,i-1); r[n][0]=(r[p][0]+del).min(INF);
  let mut best=r[n][0];
  for j in 1..=b.len(){
   let (x,y)=(a[i-1],b[j-1]);
   let sub=if x==y{0}else if x.is_ascii_lowercase()&&y.is_ascii_lowercase()&&NEAR[(x-97) as usize]&(1<<(y-97))!=0{3}else{INF};
   let mut v=(r[n][j-1]+skip(b,j-1)).min(r[p][j]+del).min(r[p][j-1]+sub).min(INF);
   if i>1&&j>1&&x==b[j-2]&&a[i-2]==y{v=v.min(r[q][j-2]+2)}
   best=best.min(v);r[n][j]=v;
  }
  if best>limit&&prev+2>limit{return limit+1}prev=best;
 }
 r[a.len()%3][b.len()]
}
#[cfg(not(target_arch="wasm32"))]
fn main(){
 let s=std::fs::read_to_string("pairs").unwrap();
 let data:Vec<_>=s.lines().map(|line|line.split_once(' ').unwrap()).collect();
 let mut samples=vec![];let mut hash=0u64;
 for _ in 0..201 {
  let start=std::time::Instant::now();
  for (a,b) in &data{hash+=std::hint::black_box(cost(a.as_bytes(),b.as_bytes(),5)).min(6) as u64}
  samples.push(start.elapsed().as_nanos()/1000);
 }
 samples.sort();println!("native micros: {} {} {} sum {}",samples[100],samples[190],samples[198],hash);
}
