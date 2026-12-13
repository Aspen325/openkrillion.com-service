"""One ephemeral guest validation. Only numbers and fixed diagnostics reach stdout."""
import datetime as dt
import json
import re
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo
from bridge import verify

def main():
    here=Path(__file__).resolve().parent
    day=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()
    with TemporaryDirectory() as folder:
        root=Path(folder)
        with (root/'private.log').open('wb') as log:
            result=subprocess.run([sys.executable,'-u',str(here/'daily.py'),'--guest-timers',
                '--rights-reference=operator-approved isolated validation','--repo',
                str(here.parents[1]),'--date',day],cwd=root,stdout=log,stderr=subprocess.STDOUT)
        output=root/'exports'
        if result.returncode:
            print('Finished rounds:',len(list(output.glob('*/round-*.json'))))
            lines=(root/'private.log').read_text(errors='replace').splitlines()
            for line in lines:
                if re.fullmatch(r'(Round [1-7]: [0-9]+ rows|Extracting [0-9]+ rows|Retrying round [1-7])',line):
                    print(line)
                match=re.search(r'File ".*/(daily|guest)\.py", line ([0-9]+)',line)
                if match:
                    print('Location:',*match.groups())
            for stage in ('edition','begin','timers'):
                if 'stage:'+stage in lines:
                    print('Reached:',stage)
            for step in ['advance_guest','wait_review','read','prepare','dry_run','ingest']:
                if any(l.endswith('in '+step) for l in lines):
                    print('Failure stage:',step)
            for reason in ['TimeoutError','ValueError','RuntimeError','net::ERR','Wrong guest edition','Missing or ambiguous visible edition','intercepts pointer events','waiting for get_by_role','waiting for get_by_text','TargetClosedError']:
                if any(reason in l for l in lines):
                    print('Diagnostic:',reason)
            return 1
        raw=output/(day+'.jsonl')
        _,_,count=verify(raw,raw=True)
        prepared,=output.glob('openkrillion/*/'+day+'.jsonl')
        _,unique,_=verify(prepared)
        print('Verified raw rows:',count,'Import keys:',unique)
        print('Round counts:',list(map(int,json.loads(raw.with_suffix('.manifest.json').read_text())['round_counts'])))
        if '--isolated' in sys.argv:
            check=subprocess.run(['node',str(here.parents[1]/'scripts/isolated-daily.mjs'),str(raw),str(prepared)],capture_output=True,text=True)
            if check.returncode:
                sys.exit('Live isolated import or source comparison failed')
            summary=json.loads(check.stdout)
            print('Isolated import, duplicate, cache and both selectors passed:',day,int(summary['dive']),list(map(int,summary['roundCounts'])))
        return 0

if __name__=='__main__':
    try:
        sys.exit(main())
    except Exception:
        sys.exit('Guest validation failed before reporting final totals.')
