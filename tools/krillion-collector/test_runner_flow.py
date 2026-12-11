"""Offline integration test. Uses a temporary installation and synthetic rows only."""
from pathlib import Path
import json,subprocess,sys,shutil,tempfile
from datetime import datetime
from schedule_daily import ZONE
from archive import search
from daily import parse_rows,save,TIERS
def main(repo):
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp)
        for source in Path(__file__).parent.glob('*.py'):
            shutil.copy(source,root)
        day=datetime.now(ZONE).date().isoformat()
        scores=list(TIERS)
        groups=[]
        for n,size in enumerate([21380,43815,917,15865,598,10769,4371],1):
            pairs=[(f'Fixture {i}',f'+{scores[i%len(scores)]}') for i in range(size)]
            if n==1:
                pairs[1]=('Fixture-0','+85')
            groups.append(parse_rows(day,n,'Synthetic '+str(n),pairs,size))
        folder=root/'exports'
        save(folder,day,groups,'synthetic',displayed=True)
        cmd=[sys.executable,'schedule_daily.py','--once','--repo',str(repo.resolve()),'--rights-reference=fixture']
        for i in range(2):
            result=subprocess.run(cmd,cwd=root)
            if result.returncode:
                raise RuntimeError((folder/f'{day}.log').read_text()[-1000:])
            assert search(folder/'archive.sqlite3',None)==[(day,97715)]
            assert len(search(folder/'archive.sqlite3','Fixture 0'))==8
            assert json.loads((folder/'schedule.json').read_text())['rows']==97715
        print((folder/f'{day}.log').read_text()[-300:])
if __name__=='__main__':
    main(Path(sys.argv[1]))
