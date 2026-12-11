"""One authorized collection/publish attempt on a private persistent Linux host."""
import datetime as dt
import fcntl
import os
from pathlib import Path
import subprocess
import sys
from zoneinfo import ZoneInfo
from bridge import verify
from prepare import prepare
from daily import expected_dive
import json

def main():
    if os.environ.get('OK_DAILY_SYNC_AUTHORIZED')!='true' or os.environ.get('OK_DAILY_PUBLISH')!='true' or not os.environ.get('OK_DAILY_RIGHTS_REFERENCE','').strip():
        raise SystemExit('Recurring collection and publication are not authorized')
    os.umask(0o077)
    root=Path(os.environ['OK_DAILY_PRIVATE_DIR']).resolve()
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.stat().st_mode & 0o077:
        raise SystemExit('Private directory permissions must be 0700')
    here=Path(__file__).resolve().parent
    day=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()
    with (root/'sync.lock').open('a') as lock:
        try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: return
        out=root/'exports';out.mkdir(exist_ok=True)
        raw=out/(day+'.jsonl')
        done=root/(day+'.published')
        if done.exists(): return
        # Browser session, round checkpoints, and completed exports survive retries.
        with (root/(day+'.private.log')).open('ab') as log:
            if not raw.exists():
                subprocess.run([sys.executable,str(here/'daily.py'),'--guest-timers','--date',day,'--out',str(out),'--rights-reference='+os.environ['OK_DAILY_RIGHTS_REFERENCE']],cwd=root,stdout=log,stderr=log,check=True,timeout=9000)
            verify(raw,raw=True)
            meta=json.loads(raw.with_suffix('.manifest.json').read_text())
            if meta.get('dive_number')!=expected_dive(day): raise ValueError('Unverified source dive')
            prepared=prepare(raw)
            subprocess.run(['node',str(here.parents[1]/'scripts/publish-daily.mjs'),str(raw),str(prepared)],cwd=root,stdout=log,stderr=log,check=True,timeout=1800)
        done.touch(exist_ok=True)
        print('Daily publication completed for '+day,flush=True)

if __name__=='__main__':
    try: main()
    except Exception:
        sys.exit('Daily sync failed; private log retained.')
