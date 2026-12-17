import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {readControl,requestRefresh} from '../src/site-control.mjs';
import {roomAdmin} from '../src/room-admin.mjs';
import {bannerConfig} from '../public/site-banner.mjs';

test('only confirmed same-origin admin requests advance the refresh generation',async()=>{
 const sql=new DatabaseSync(':memory:');
 const db={prepare(query){
   const statement=sql.prepare(query);
   return {first:()=>statement.get(),run:async()=>statement.run(),
     bind:value=>({run:async()=>({meta:statement.run(value)})})};
 }};
 const read=async()=> (await readControl(db)).json();
 assert.equal((await read()).generation,0);
 const send=(key='test',site='same-origin',action='refresh-all')=>roomAdmin(
   new Request('https://example.org/api/metrics?rooms=1&refresh=1',{method:'POST',
   headers:{authorization:'Bearer '+key,'content-type':'application/json','sec-fetch-site':site},
   body:JSON.stringify({action})}),{DB:db},'test');
 assert.equal((await send('wrong')).status,401);
 assert.equal((await send('test','cross-site')).status,403);
 assert.equal((await send('test','same-origin','')).status,400);
 assert.equal((await read()).generation,0);
 assert.equal((await send()).status,200);
 const {generation,banner}=await read();
 assert.ok(generation>0);
 assert.deepEqual(banner,bannerConfig);
 assert.ok(banner.messages.length>0);
 assert.ok(banner.messages.every(message=>typeof message==='string' && message.trim().length>0));
 assert.equal((await send()).status,429);
 assert.equal(await requestRefresh(db,generation+30000),true);
 sql.close();
});

test('banner changes in place and new refresh signals reload once',async()=>{
 const source=readFileSync(new URL('../public/site-banner.mjs',import.meta.url),'utf8');
 const banner={},document={getElementById:()=>banner,addEventListener(){}};
 let poll,reloads=0,generation=10,pinnedMessage='first';
 runInNewContext(source.replace('export const bannerConfig','const bannerConfig'),{
   document,window:{addEventListener(){}},ResizeObserver:class{observe(){}},
   location:{reload(){reloads++}},setInterval:fn=>{poll=fn},clearTimeout,setTimeout,AbortSignal,
   fetch:async()=>Response.json({generation,banner:{messages:['saved'],pinnedMessage}})
 });
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(banner.textContent,'first');
 pinnedMessage='second';
 await poll();
 assert.equal(banner.textContent,'second');
 assert.equal(reloads,0);
 generation++;
 document.hidden=true;
 await poll();
 assert.equal(reloads,0);
 document.hidden=false;
 await poll();
 await poll();
 assert.equal(reloads,1);
});
