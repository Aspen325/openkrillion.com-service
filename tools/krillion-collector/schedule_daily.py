"""Local daily runner. Keep this process running to collect on future days."""
import argparse
from contextlib import closing
from datetime import datetime, time
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import time as clock
from zoneinfo import ZoneInfo
from archive import ingest

ZONE=ZoneInfo('America/New_York')
ROOT=Path(__file__).resolve().parent

def due(now,start,state):
    day=now.date().isoformat()
    if now.time()<start or now.hour>=23:
        return False
    if state.get('date')!=day:
        return True
    if state.get('status')=='success' or state['attempt']>=3:
        return False
    return now.timestamp()>=state['retry_at']

def record(path,data):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,indent=2),encoding='utf8')
    tmp.replace(path)

def run(args,now,state,folder):
    day=now.date().isoformat()
    attempt=1 if state.get('date')!=day else state['attempt']+1
    status=dict(date=day,attempt=attempt,status='running',started=now.isoformat(),
                retry_at=now.timestamp()+1800)
    file=folder/'schedule.json'
    record(file,status)
    command=[sys.executable,'-u',str(ROOT/'daily.py'),'--date',day,'--out',str(folder),
             '--rights-reference='+args.rights_reference,'--guest-timers' if args.guest_timers else '--completed']
    if args.channel:
        command.extend(['--channel',args.channel])
    if args.repo:
        command.extend(['--repo',str(args.repo.resolve())])
    try:
        with (folder/f'{day}.log').open('a',encoding='utf8') as log:
            print('Attempt',attempt,now.isoformat(),file=log,flush=True)
            result=subprocess.run(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,timeout=10800)
        if result.returncode:
            raise RuntimeError(f'Collector exit {result.returncode}. Check {day}.log')
        status['rows']=ingest(folder/f'{day}.jsonl',folder/'archive.sqlite3')
        status['status']='success'
    except Exception as exc:
        status['status']='failed'
        status['error']=type(exc).__name__ if isinstance(exc,subprocess.TimeoutExpired) else str(exc)
        status['retry_at']=clock.time()+1800
    status['finished']=datetime.now(ZONE).isoformat()
    record(file,status)
    return status

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--at',default='18:00',help='New York time, HH:MM')
    p.add_argument('--once',action='store_true',help='Run now, ignoring daily status and time')
    p.add_argument('--guest-timers',action='store_true',help='Opt into isolated guest attempts')
    p.add_argument('--channel',choices=['chrome','msedge','chromium'])
    p.add_argument('--repo',type=Path)
    p.add_argument('--rights-reference',required=True)
    args=p.parse_args()
    start=time.fromisoformat(args.at)
    if start.tzinfo or start.hour>=23 or not args.rights_reference.strip():
        p.error('Use a local time before 23:00 and a nonempty reference')
    folder=ROOT/'exports'
    folder.mkdir(exist_ok=True)
    file=folder/'schedule.json'
    with closing(sqlite3.connect(folder/'runner.lock.sqlite',timeout=0)) as lock:
        try:
            lock.execute('BEGIN EXCLUSIVE')
        except sqlite3.OperationalError:
            raise SystemExit('Another local scheduler is active or the lock file is unavailable')
        print('Running once' if args.once else f'Daily at {start} New York time. Ctrl+C stops the runner.',flush=True)
        while True:
            now=datetime.now(ZONE)
            state=json.loads(file.read_text(encoding='utf8')) if file.exists() else {}
            if args.once or due(now,start,state):
                state=run(args,now,state,folder)
                print(state,flush=True)
                if args.once:
                    return int(state['status']!='success')
            clock.sleep(30)

if __name__=='__main__':
    sys.exit(main())
