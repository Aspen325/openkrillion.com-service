import {etDate,resetAt} from '../public/rules.mjs';
export function verifySource(e,source){
 const clean=s=>s.trim().replace(/\s+/gu,' ');
 if(source.date!==e.date||source.dayNumber!==e.dive||Date.parse(source.resetsAt)!==resetAt(e.date)||
    source.prompts?.length!==7||!source.prompts.every((p,i)=>clean(p.text)===clean(e.prompts[i])))
   throw Error('Official date, reset, number or prompts differ');
}
export async function checkSource(edition){
 const r=await fetch('https://krillion.io/api/today',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!r.ok||etDate()!==edition.date)throw Error('Source unavailable or day changed');
 verifySource(edition,await r.json());
}
