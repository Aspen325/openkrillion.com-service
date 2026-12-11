"""Check a completed export with OpenKrillion's local importer, without publishing."""
import argparse
import datetime as dt
import hashlib
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from collector import normalize, TIERS

def verify(path,raw=False):
    meta=json.loads(path.with_suffix('.manifest.json').read_text(encoding='utf8'))
    data=path.read_bytes()
    if hashlib.sha256(data).hexdigest()!=meta['sha256']:
        raise ValueError('Export checksum mismatch')
    counts=[0]*7
    prompts={}
    seen={}
    for line in data.splitlines():
        r=json.loads(line)
        n=r['round']
        if (type(n)!=int or not 1<=n<=7 or r['game_id']!=meta['date'] or
            r['mode']!='daily' or r['source']!='official' or r['score'] not in TIERS or
            TIERS[r['score']]!=r['tier'] or not r['prompt'].strip() or
            prompts.setdefault(n,r['prompt'])!=r['prompt']):
            raise ValueError('Wrong edition, prompt, round or tier')
        key=(n,normalize(r['answer']))
        if (not key[1] or seen.setdefault(key,r['score'])!=r['score']) and not raw:
            raise ValueError('Unsupported answer or conflicting normalized scores. Inspect the issue report.')
        counts[n-1]+=1
    if min(counts)<1 or counts!=meta['round_counts'] or sum(counts)!=meta['total']:
        raise ValueError('Incomplete or inconsistent round counts')
    return data,len(seen),sum(counts)

def dry_run(path,repo):
    data,unique,total=verify(path)
    start=dt.date.today()+dt.timedelta(days=2)
    script=(repo/'scripts/import-archive.mjs').resolve(strict=True)
    with TemporaryDirectory() as folder:
        snapshot=Path(folder)/'verified.jsonl'
        snapshot.write_bytes(data)
        result=subprocess.run(['node',str(script),str(snapshot),f'--start={start}'],
                              check=True,stdout=subprocess.PIPE,text=True)
    stats=json.loads(result.stdout)
    if (stats['mode'],stats['editions'],stats['accepted'],stats['duplicates'],stats['skipped'])!=(
        'dry-run',1,unique,total-unique,0):
        raise ValueError(f'Unexpected importer totals: {stats}')
    print(json.dumps(stats,indent=2))
    return stats

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('export',type=Path)
    p.add_argument('repo',type=Path)
    args=p.parse_args()
    dry_run(args.export,args.repo)
