"""Run the live review's list sizes through the local importer using synthetic rows."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from daily import parse_rows,save,TIERS,check_import
from bridge import dry_run
from prepare import prepare

if __name__=='__main__':
    sizes=[21380,43815,917,15865,598,10769,4371]
    date='2026-12-10'
    scores=list(TIERS)
    with TemporaryDirectory() as folder:
        rounds=[]
        for n,size in enumerate(sizes,1):
            pairs=[(f'Fixture {i}',f'+{scores[i%len(scores)]}') for i in range(size)]
            rounds.append(parse_rows(date,n,f'Synthetic prompt {n}',pairs,size))
        if check_import(rounds):
            raise ValueError('Unexpected synthetic data issue')
        path=save(Path(folder),date,rounds,'Synthetic test only',displayed=True)
        result=dry_run(path,Path(sys.argv[1]))
        if result['accepted']!=sum(sizes):
            raise ValueError('Count mismatch')

        rounds[0][1]=parse_rows(date,1,'Synthetic prompt 1',[('Fixture-0','+100')],1)[0]
        rounds[3][1]=parse_rows(date,4,'Synthetic prompt 4',[('Fixture-0','+10')],1)[0]
        conflict=save(Path(folder)/'collisions',date,rounds,'Synthetic test only',displayed=True)
        copy=prepare(conflict)
        if dry_run(copy,Path(sys.argv[1]))['accepted']!=sum(sizes)-2:
            raise ValueError('Collision count mismatch')
