set -e
cd "$(dirname "$0")"
mkdir -p ../wasm; cp -r ../next/src ../next/public ../wasm/
cat > ../wasm/public/prototype.mjs <<'JS'
import {readFileSync} from 'node:fs';
const {memory,ptr,score}=new WebAssembly.Instance(new WebAssembly.Module(readFileSync('distance.wasm'))).exports;
const buf=new Uint8Array(memory.buffer,ptr(),512);
JS
sed -n '/^function wasm/,/^}/p' kernel.mjs | sed 's/function wasm/export function wasm/' >> ../wasm/public/prototype.mjs
sed -i '1i import {wasm} from "./prototype.mjs";' ../wasm/public/rules.mjs
sed -i 's/let cost = distance(a,b,limit,true);/let cost = a.length<=256\&\&b.length<=256 ? wasm(a,b,limit) : distance(a,b,limit,true);/' ../wasm/public/rules.mjs
node --input-type=module - <<'JS'
import {ARCHIVE_INDEX as m,ARCHIVE_REVISION as rev} from '../base/src/historical-index.mjs';
import {parseArchive} from '../base/src/historical.mjs';
import {writeFileSync} from 'node:fs';
const key='2026-10-20';
const r=await fetch('https://raw.githubusercontent.com/Microhx/krillion-answers/'+rev+'/data/daily/'+key+'/'+m[key].files[5].folder+'/answers.txt');
const rows=[...parseArchive(await r.text())];if(rows.length!==8163)throw Error('fixture');
writeFileSync('fixture.json',JSON.stringify(rows));
JS
for v in base next wasm; do node --expose-gc perf.mjs $v > $v.log; done
