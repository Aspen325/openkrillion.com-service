// Nine-pixel enamel stamps. Each hex row encodes one line of the artwork.
const stamps={
 socks:'0f8 088 0f8 088 08e 081 061 03e 000',
 counts:'07c 0c6 006 00c 018 018 000 018 018',
 nemo:'000 01c 13e 1fb 0ff 1fe 13c 008 000',
 float:'038 0fe 0c6 183 183 183 0c6 0fe 038',
 camera:'038 07c 1ff 1bb 145 155 145 1bb 1ff',
 identity:'0ee 111 155 1ff 0ba 082 044 038 010',
 platter:'010 054 0ba 155 1ff 0fe 07c 038 07c',
 cooked:'010 018 038 0b9 1ff 1ef 1c7 0c6 07c',
 npc:'010 038 010 0fe 183 1ab 183 0ba 07c',
 brain:'07c 0fe 1ab 1ab 1ff 0fe 054 07c 000',
 hit:'010 010 038 1ff 0fe 07c 06c 0c6 000',
 fell:'180 1c0 0e0 070 039 01b 00f 01f 03f',
 actually:'000 000 0ee 111 1ff 0aa 0ee 000 000',
 cardio:'0c6 1ef 1ff 1df 0ae 07c 038 010 000',
 shallow:'000 042 0e7 139 000 042 0e7 139 000',
 mid:'010 010 054 092 111 1ff 0ee 010 07c',
 built:'000 044 0ee 1ef 1ff 1ef 0ee 044 000',
 aqua:'092 1d7 092 0fe 038 010 010 010 038',
 six:'0cf 104 108 1c8 148 148 0c8 000 000',
 job:'010 038 038 07c 06c 0ee 0fe 1ef 1ff',
 talent:'07c 0fe 1c7 1ff 0fe 07c 010 038 07c',
 clutch:'038 010 07e 09c 118 111 101 082 07c',
 big:'06c 092 155 193 111 0ba 0d6 038 010',
 locked:'000 07c 0c6 0c6 1ff 1c7 1ef 1ff 0fe',
 growth:'010 038 07c 0fe 1ff 038 038 038 038',
 sense:'07c 082 111 111 1fd 054 07c 038 010',
 wiki:'000 0ee 1ff 111 1bb 111 1bb 111 0ee',
 human:'082 044 07c 0fe 1bb 1ff 0fe 044 082',
 grass:'000 011 112 094 05a 0bc 07c 1ff 000',
 shared:'000 044 0ee 044 000 0ee 1ff 1ff 0ee',
 again:'020 07e 0ff 061 021 003 006 07c 000',
 photo:'1fe 1aa 1fe 1aa 1fe 100 100 100 100',
 plot:'001 007 00e 11c 1b8 0f0 060 000 000',
 enemy:'010 07c 092 111 1ff 111 092 07c 010',
 main:'010 111 1bb 1ff 0ee 0fe 000 0fe 000',
 regular:'044 0fe 1ff 101 155 101 155 101 1ff',
 bard:'00f 01f 03d 07a 074 0e8 050 080 100',
 explore:'010 07c 092 10d 119 161 092 07c 010',
 certified:'07c 0fe 1fb 1b7 1cf 0fe 07c 06c 0c6',
 marine:'038 044 044 038 010 092 111 0fe 038',
 dictionary:'0fe 102 17a 102 17a 102 0fe 100 0fe',
 touch:'007 01f 03e 17a 1f6 0fc 038 060 0c0',
 poke:'020 070 070 07c 17e 1ff 0fe 07c 07c',
 chosen:'070 088 088 070 020 03c 020 038 020',
 sandwich:'038 0fe 1ff 000 1ff 0aa 155 1ff 0fe',
 taste:'000 07c 082 139 044 092 111 000 000',
 copy:'0fc 104 17f 141 141 141 1c1 041 07f',
 race:'000 07c 082 0fe 1ff 145 1ff 082 000',
 boss:'101 155 0fe 0fe 155 1bb 0ee 07c 028',
 hidden:'038 044 044 0fe 0ee 0ee 0fe 07c 000'
};
export const palette=['#71ebba','#62c9ff','#c29aff','#ffd36c','#ff789c','#8c9fc1'];
export function medal(a,size=42){
 const hue=a.hidden?'#8396ae':a.rarity===5?'#6aede4':palette[a.rarity];
 const dots=stamps[a.hidden?'hidden':a.id]||stamps.hidden;
 let path='';
 dots.split(' ').forEach((line,y)=>{
  for(let x=0;x<9;x++)if(parseInt(line,16)&(256>>x))path+='M'+(x+6)+' '+(y+6)+'h1v1h-1z';
 });
 return `<svg width="${size}" height="${size}" viewBox="0 0 21 21" shape-rendering="crispEdges" aria-hidden="true" style="color:${hue};flex:none">
 <path fill="currentColor" d="M6 0h9v2h3v2h2v3h1v8h-2v2h-2v2h-3v2H7v-2H4v-2H2v-2H0V7h1V4h2V2h3z"/>
 <path fill="#092236" d="M6 2h9v2h2v2h2v9h-2v1h-2v2H6v-2H4v-1H2V6h2V4h2z"/>
 <path fill="currentColor" opacity=".13" d="M2 7h2V4h3V2h8v2h2v2h1L6 18v-2H4v-1H2z"/>
 <path d="${path}" fill="currentColor"/><path fill="#fff" opacity=".8" d="M6 0h6v1H6zM3 2h3v1H3zM1 4h1v3H1z"/>
 <path fill="#081425" opacity=".4" d="M0 14h2v1h2v2h3v2h7v-2h3v-2h2v-1h2v1h-2v2h-2v2h-3v2H7v-2H4v-2H2v-2H0z"/></svg>`;
}
