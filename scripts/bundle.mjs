// Run in the deployment checkout after building analytics and assets.
// Retain original module URLs for already open pages and older HTML.
import {build} from 'esbuild';
import {cp,readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {homePage} from '../src/html.mjs';
import {bundled} from '../src/bundles.mjs';
await cp('public','dist',{recursive:true});
await mkdir('dist/bundles',{recursive:true});
const assets={};
for(const page of ['home','party','multiplayer']){
 const html=page==='home'?homePage('en',{unbundled:true}):await readFile('public/'+page+'.html','utf8');
 const files=assets[page]={};
 for(const ext of ['js','css']){
  const pattern=ext==='js'?/<script type="module" src="\/(\w[\w-]*\.mjs)/g:/<link rel="stylesheet" href="\/(\w[\w-]*\.css)/g;
  const names=[...html.matchAll(pattern)].map(m=>m[1]);
  if(names.length<3)throw Error('Missing entries for '+page);
  const body=ext==='js'?(await build({
   stdin:{contents:names.map(n=>'import "./'+n+'";').join('\n'),resolveDir:process.cwd()+'/public'},
   format:'esm',bundle:true,minify:true,write:false,target:'es2022'
  })).outputFiles[0].contents:(await Promise.all(names.map(n=>readFile('public/'+n,'utf8')))).join('\n');
  const hash=createHash('sha256').update(body).digest('hex').slice(0,24);
  files[ext]='/bundles/'+page+'-'+hash+'.'+(ext==='js'?'mjs':'css');
  await writeFile('dist'+files[ext],body);
 }
 if(page!=='home')await writeFile('dist/'+page+'.html',bundled(html,files));
}
await writeFile('src/asset-map.mjs','export const assets='+JSON.stringify(assets)+';\n');
