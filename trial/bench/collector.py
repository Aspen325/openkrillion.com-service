import time,sys,resource,os
from pathlib import Path
from tempfile import TemporaryDirectory
root=Path('base').resolve()
sys.path.insert(0,str(root/'tools/krillion-collector'))
from daily import parse_rows,save,TIERS,check_import
from prepare import prepare
from bridge import dry_run
scores=list(TIERS)
date='2026-12-10'
sizes=[21380,43815,917,15865,598,10769,4371]
def stage(fn,label):
 t=time.perf_counter();c=time.process_time()
 x=fn()
 print('RESULT',label,round(time.perf_counter()-t,3),round(time.process_time()-c,3),resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
 return x
with TemporaryDirectory() as folder:
 pairs=[[(f'Fixture {i}',f'+{scores[i%len(scores)]}') for i in range(size)] for size in sizes]
 rounds=stage(lambda:[parse_rows(date,n,f'Synthetic prompt {n}',p,len(p)) for n,p in enumerate(pairs,1)],'parse')
 stage(lambda:check_import(rounds),'validate')
 raw=stage(lambda:save(Path(folder),date,rounds,'Synthetic test only',displayed=True),'save')
 copy=stage(lambda:prepare(raw),'prepare')
 stage(lambda:dry_run(copy,root),'dry')
