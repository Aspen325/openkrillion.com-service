"""Signed requests to a fixed deployment. No database credentials on GitHub."""
import datetime as dt
import gzip
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, Request
from urllib.error import HTTPError, URLError
from zoneinfo import ZoneInfo
from bridge import verify

URL='https://openkrillion-brown.vercel.app/api/daily-sync'
class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None
http=build_opener(Direct)

def call(op,day,body=b''):
    for attempt in range(30 if op=='begin' else 3):
        if dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()!=day:
            raise ValueError('Day changed')
        try:
            token_url=os.environ['ACTIONS_ID_TOKEN_REQUEST_URL']+'&'+urlencode({'audience':URL})
            auth='Bearer '+os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN']
            with http.open(Request(token_url,headers={'Authorization':auth}),timeout=20) as r:
                token=json.load(r)['value']
            request=Request(URL+'?'+urlencode({'op':op,'date':day}),data=body,
                            headers={'Authorization':'Bearer '+token,'Content-Type':'application/octet-stream'})
            with http.open(request,timeout=320) as r:
                result=json.load(r)
            if result['date']!=day:
                raise ValueError('Date mismatch')
            return result
        except (HTTPError,URLError,TimeoutError) as error:
            status=getattr(error,'code',0)
            print('Sync request',op,'HTTP',int(status or 0),flush=True)
            if op=='begin' and status not in (403,404,405):
                raise
            time.sleep(20)
    raise RuntimeError('Sync unavailable')

def main():
    os.umask(0o077)
    day=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()
    here=Path(__file__).resolve().parent
    status=call('begin',day)['status']
    if status=='published' and os.environ.get('GITHUB_EVENT_NAME')=='schedule':
        print(day,'already published')
        return
    if status=='collect':
        with TemporaryDirectory(dir=os.environ.get('RUNNER_TEMP')) as folder:
            root=Path(folder)
            env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LD_LIBRARY_PATH','PLAYWRIGHT_BROWSERS_PATH')}
            with (root/'private.log').open('wb') as log:
                print('Collecting completed guest review for',day,flush=True)
                subprocess.run([sys.executable,str(here/'daily.py'),'--guest-timers','--date',day,
                    '--rights-reference=operator confirmation 2026-12-13'],cwd=root,stdout=log,stderr=log,
                    env=env,timeout=9000,check=True)
            raw=root/'exports'/(day+'.jsonl')
            prepared,=raw.parent.glob('openkrillion/*/'+raw.name)
            data,_,_=verify(raw,raw=True)
            verify(prepared)
            meta=json.loads(raw.with_suffix('.manifest.json').read_text())
            meta['prepared']=json.loads(prepared.with_suffix('.manifest.json').read_text())
            payload=gzip.compress(json.dumps(meta).encode()+b'\n'+data)
            if call('store',day,payload)['status']!='cached':
                raise RuntimeError('Cache failed')
    elif status not in ('cached','published'):
        raise ValueError('Unexpected state')
    else:
        print('Reusing private export for',day,flush=True)
    result=call('publish',day)
    if result['status'] not in ('published','already-published'):
        raise ValueError('Invalid status')
    print(json.dumps(dict(date=day,status=result['status'],dive=int(result['dive']),
          displayed=int(result['displayed']),normalized=int(result['normalized']),
          displayedCounts=list(map(int,result['displayedCounts'])),roundCounts=list(map(int,result['roundCounts'])))))

if __name__=='__main__':
    try:
        main()
    except Exception:
        sys.exit('Daily sync failed. No review data was logged.')
