"""Build a separate OpenKrillion file while retaining all original rows."""
import argparse
from pathlib import Path
import hashlib
import json
from bridge import verify, dry_run
from collector import normalize

def prepare(path):
    data,_,total=verify(path,raw=True)
    digest=hashlib.sha256(data).hexdigest()
    groups={}
    for line in data.splitlines():
        r=json.loads(line)
        key=normalize(r['answer'])
        if not key or len(key)>256 or len(r['answer'])>512 or len(r['prompt'])>1000:
            raise ValueError(f"Unsupported field in round {r['round']}, raw file retained")
        groups.setdefault((r['round'],key),[]).append(r)
    chosen=[]
    merges=[]
    counts=[0]*7
    for (n,key),rows in groups.items():
        keep=min(rows,key=lambda r:r['score'])
        counts[n-1]+=1
        chosen.append(keep)
        if len(rows)>1:
            merges.append(dict(round=n,key=key,kept=keep['answer'],score=keep['score'],
                conflict=len({r['score'] for r in rows})>1,
                variants=[[r['answer'],r['score']] for r in rows]))
    output=path.parent/'openkrillion'/digest
    output.mkdir(parents=True,exist_ok=True)
    dest=output/path.name
    payload=b''.join((json.dumps(r,ensure_ascii=False)+'\n').encode() for r in chosen)
    meta=dict(date=chosen[0]['game_id'],round_counts=counts,total=len(chosen),
              sha256=hashlib.sha256(payload).hexdigest(),raw_sha256=digest,raw_total=total,
              merge_policy='lowest observed score, first spelling on ties',
              merged_keys=len(merges),conflicting_keys=sum(m['conflict'] for m in merges))
    for target,content in [(dest,payload),(dest.with_suffix('.merges.json'),json.dumps(merges,ensure_ascii=False,indent=2).encode()),
                           (dest.with_suffix('.manifest.json'),json.dumps(meta,indent=2).encode())]:
        if target.exists():
            if target.read_bytes()!=content:
                raise ValueError(f'Existing output differs: {target}')
        else:
            with target.open('xb') as f:
                f.write(content)
    verify(dest)
    print(f"{total} displayed rows -> {len(chosen)} keys, {meta['conflicting_keys']} score conflicts. Import copy: {dest}")
    return dest

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('raw',type=Path)
    p.add_argument('--repo',type=Path)
    args=p.parse_args()
    copy=prepare(args.raw)
    if args.repo:
        dry_run(copy,args.repo)
