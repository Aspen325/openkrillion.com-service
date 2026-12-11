"""Ephemeral GitHub runner; complete exports persist in private Turso, never Actions artifacts."""
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo
from contextlib import redirect_stdout
from bridge import verify
from prepare import prepare

def main():
    if os.environ.get('OK_DAILY_SYNC_AUTHORIZED')!='true' or os.environ.get('OK_DAILY_PUBLISH')!='true' or not os.environ.get('OK_DAILY_RIGHTS_REFERENCE','').strip():
        raise SystemExit('Recurring collection and publication are not authorized')
    if not os.environ.get('TURSO_DATABASE_URL') or not os.environ.get('TURSO_AUTH_TOKEN'):
        raise SystemExit('Private database configuration is missing')
    os.umask(0o077)
    day=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()
    here=Path(__file__).resolve().parent
    scripts=here.parents[1]/'scripts'
    with TemporaryDirectory(prefix='ok-private-',dir=os.environ.get('RUNNER_TEMP')) as folder:
        root=Path(folder);out=root/'exports';out.mkdir()
        raw=out/(day+'.jsonl')
        with (root/'private.log').open('w+',encoding='utf8') as log:
            def run(args,timeout=1800,env=None,capture=False):
                result=subprocess.run(args,cwd=root,env=env,stdout=subprocess.PIPE if capture else log,stderr=log,text=True,timeout=timeout,check=True)
                return result.stdout.strip() if capture else None
            status=run(['node',str(scripts/'daily-export-cache.mjs'),'restore',day,str(out)],capture=True)
            if status=='collect':
                # The collector does not need database credentials.
                browser_env={k:v for k,v in os.environ.items() if k not in ('TURSO_DATABASE_URL','TURSO_AUTH_TOKEN')}
                print('Starting authorized guest collection',flush=True)
                run([sys.executable,str(here/'daily.py'),'--guest-timers','--date',day,'--out',str(out),'--rights-reference='+os.environ['OK_DAILY_RIGHTS_REFERENCE']],timeout=9000,env=browser_env)
            elif status=='restored':
                print('Reusing verified private export',flush=True)
            else: raise ValueError('Unexpected cache status')
            with redirect_stdout(log):
                verify(raw,raw=True);prepared=prepare(raw)
            run(['node',str(scripts/'daily-export-cache.mjs'),'store',day,str(raw),str(prepared)])
            result=json.loads(run(['node',str(scripts/'publish-daily.mjs'),str(raw),str(prepared)],capture=True))
            # Allowlist numeric counts/date and fixed status; never print prompts, answers, or exceptions.
            if result['date']!=day or result['status'] not in ('published','already-published'): raise ValueError('Invalid result')
            summary=dict(date=day,dive=int(result['dive']),displayed=int(result['displayed']),normalized=int(result['normalized']),roundCounts=list(map(int,result['roundCounts'])),status=result['status'])
            print(json.dumps(summary),flush=True)

if __name__=='__main__':
    try: main()
    except Exception:
        sys.exit('Daily sync failed; no private content was written to Actions logs.')
