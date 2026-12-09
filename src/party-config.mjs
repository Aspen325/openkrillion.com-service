export const DEFAULT_RULES=Object.freeze({startHearts:2,maxHearts:5,heartPoints:600,minFuse:10000,maxFuse:30000,passFloor:8000});
const bounded=(value,min,max,fallback)=>Number.isInteger(value)&&value>=min&&value<=max?value:fallback;
export function roomRules(value){
 const v=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 const maxHearts=bounded(v.maxHearts,1,10,DEFAULT_RULES.maxHearts);
 const startHearts=Math.min(maxHearts,bounded(v.startHearts,1,10,DEFAULT_RULES.startHearts));
 const minFuse=bounded(v.minFuse,5000,60000,DEFAULT_RULES.minFuse);
 const maxFuse=Math.max(minFuse,bounded(v.maxFuse,5000,60000,DEFAULT_RULES.maxFuse));
 const passFloor=Math.min(maxFuse,bounded(v.passFloor,1000,30000,DEFAULT_RULES.passFloor));
 return {startHearts,maxHearts,heartPoints:bounded(v.heartPoints,100,3000,DEFAULT_RULES.heartPoints),minFuse,maxFuse,passFloor};
}
export const rulesFor=s=>s.rules||DEFAULT_RULES;
