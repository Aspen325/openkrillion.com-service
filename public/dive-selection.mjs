// Historical editions are practice runs; the daily endpoint otherwise resumes today's run.
export function diveStartRequest(edition='daily',practice=false){
 const selected=edition||'daily';
 return selected==='daily'
  ? (practice?{practice:true,edition:'daily'}:{practice:false})
  : {practice:true,edition:selected};
}
export function preferredEdition(editions,urlEdition,savedEdition){
 const valid=new Set(['daily','random',...editions.map(e=>e.date)]);
 return [urlEdition,savedEdition,'daily'].find(value=>valid.has(value));
}
