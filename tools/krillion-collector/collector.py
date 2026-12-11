"""Collect visibly rendered, post-game answer rows. No private endpoints or state reads."""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

TIERS = {10:'plankton',15:'tooclever',30:'schooler',60:'rare',85:'deepcut',100:'krillion'}
NAMES = {'plankton':'plankton','tooclever':'tooclever','schooler':'schooler','rare':'rare','deepcut':'deepcut','oneinakrillion':'krillion','krillion':'krillion'}

def normalize(text):
    return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKD', text).lower().replace('&','and'))

def score_of(text):
    match = re.fullmatch(r'\s*\+?(\d{1,3})\s*(?:pts?\.?|points?)?\s*', text, re.I)
    if not match or int(match[1]) not in TIERS:
        raise ValueError(f'Unrecognized displayed score: {text!r}')
    return int(match[1])

def make_row(date, round_no, prompt, answer, value, tier=None):
    answer, prompt = answer.strip(), prompt.strip()
    score = score_of(value)
    if not answer or not normalize(answer) or len(normalize(answer))>256 or len(answer)>512 or not prompt or len(prompt)>1000:
        raise ValueError('Empty or invalid answer/prompt')
    if tier and NAMES.get(normalize(tier)) != TIERS[score]:
        raise ValueError(f'Displayed tier {tier!r} contradicts score {score}')
    return dict(mode='daily',game_id=date,round=round_no,prompt=prompt,answer=answer,tier=TIERS[score],score=score,source='official')

def merge(target, row):
    key=normalize(row['answer'])
    old=target.get(key)
    if old and (old['score'],old['prompt'])!=(row['score'],row['prompt']):
        raise ValueError(f'Conflicting normalized answer: {old["answer"]!r} / {row["answer"]!r}')
    if not old: target[key]=row

def validate_round(rows, expected):
    if not isinstance(expected,int) or expected<=0 or len(rows)!=expected:
        raise ValueError(f'Expected {expected} unique normalized answers; collected {len(rows)}. Not complete.')

def check_config(cfg):
    for field in ('scope','row','answer') + (() if cfg.get('group') else ('score',)):
        if not isinstance(cfg.get(field),str) or not cfg[field].strip():
            raise ValueError(f'Missing CSS selector: {field}')
    if cfg.get('group') and not cfg.get('group_score'):
        raise ValueError('Grouped rows require a visible group_score selector')
    if cfg['scope'] in ('body','html','*'):
        raise ValueError('Scope must identify the answer-review panel, not the entire page.')
    return cfg

def allowed(page):
    u=urlparse(page.url)
    if u.scheme!='https' or u.hostname not in ('krillion.io','www.krillion.io'):
        raise RuntimeError('Not on the authorized Krillion HTTPS origin. Stopping.')

def visible_one(scope, selector):
    loc=scope.locator(selector).filter(visible=True)
    if loc.count()!=1:
        raise ValueError(f'Expected exactly one visible element matching {selector!r}; found {loc.count()}')
    return loc.first

def snapshot(page,cfg):
    panel=visible_one(page,cfg['scope'])
    # Capture only visible rendered elements inside the answer review panel.
    return panel.locator(cfg['row']).evaluate_all('''(rows, c) => {
      const shown = e => e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
      const field = (r,s) => {const matches=[...r.querySelectorAll(s)].filter(shown);if(matches.length!==1)throw Error('Expected one visible field: '+s);return matches[0].innerText.trim();};
      return rows.filter(shown).map(r=>{
        const group=c.group?r.closest(c.group):null;
        if(c.group && (!group || !r.closest(c.scope).contains(group)))throw Error('Row outside configured rarity group');
        return {answer:field(r,c.answer),score:c.score?field(r,c.score):field(group,c.group_score),tier:c.tier?field(r,c.tier):c.group_tier?field(group,c.group_tier):null};
      });
    }''',cfg)

def displayed_count(text):
    # Configuration must select a dedicated count, not a percentage or page range.
    m=re.fullmatch(r'\s*([\d,]+)\s*(?:accepted\s+)?(?:answers?)?\s*',text,re.I)
    if not m or int(m[1].replace(',',''))<=0: raise ValueError(f'Unrecognized total count: {text!r}')
    return int(m[1].replace(',',''))

def displayed_round(text):
    m=re.fullmatch(r'\s*(?:round\s+|question\s+)?([1-7])(?:\s*(?:/|of)\s*7)?\s*',text,re.I)
    if not m: raise ValueError(f'Unrecognized round label: {text!r}')
    return int(m[1])

def read_round(page,cfg,date,n):
    allowed(page)
    panel=visible_one(page,cfg['scope'])
    if cfg.get('round_label') and displayed_round(visible_one(panel,cfg['round_label']).inner_text())!=n:
        raise ValueError('Displayed round differs from requested round')
    if cfg.get('date_label'):
        if visible_one(page,cfg['date_label']).inner_text().strip()!=date:
            raise ValueError('Displayed ISO date differs from requested edition')
    prompt=visible_one(panel,cfg['prompt']).inner_text().strip() if cfg.get('prompt') else input('Exact displayed question: ').strip()
    expected=displayed_count(visible_one(panel,cfg['total']).inner_text()) if cfg.get('total') else int(input('Total unique answers shown by review: '))
    return prompt,expected

def wait_for_change(page,cfg,before):
    for _ in range(20):
        page.wait_for_timeout(250)
        try:
            if snapshot(page,cfg)!=before: return True
        except Exception: pass
    return False

def collect(page,cfg,date,n,prompt,expected):
    rows={}; stalled=0
    for _ in range(2000):
        allowed(page)
        current=snapshot(page,cfg)
        if not current: raise ValueError('No visible answer rows. Open the complete review list and check selectors.')
        for r in current: merge(rows,make_row(date,n,prompt,r['answer'],r['score'],r['tier']))
        if len(rows)>expected: raise ValueError('Collected more than expected; check scope and count.')
        if len(rows)==expected: break
        panel=visible_one(page,cfg['scope'])
        if cfg.get('next'):
            nxt=panel.locator(cfg['next']).filter(visible=True)
            if nxt.count()>1: raise ValueError('Ambiguous next/load-more selector')
            if nxt.count()==1 and nxt.first.is_enabled() and nxt.first.get_attribute('aria-disabled')!='true':
                nxt.first.click(timeout=5000)
                changed=wait_for_change(page,cfg,current)
                stalled=0 if changed else stalled+1
                if stalled>=3: break
                continue
        if cfg.get('scroll'):
            sc=visible_one(panel,cfg['scroll']) if cfg['scroll']!=':scope' else panel
            sc.evaluate('(e)=>e.scrollBy(0, Math.max(1, Math.floor(e.clientHeight*0.75)))')
            changed=wait_for_change(page,cfg,current)
            stalled=0 if changed else stalled+1
            if stalled<3: continue
        break
    validate_round(rows,expected)
    return list(rows.values())

def save(out,date,rounds,rights,displayed=False,dive_number=None):
    if len(rounds)!=7 or any(not rows for rows in rounds): raise ValueError('All seven rounds required')
    for n,rows in enumerate(rounds,1):
        if any(r['round']!=n or r['game_id']!=date for r in rows): raise ValueError('Mixed edition or round')
    out.mkdir(parents=True,exist_ok=True)
    dest=out/f'{date}.jsonl'; meta=out/f'{date}.manifest.json'
    if dest.exists() or meta.exists(): raise FileExistsError('Edition already exists. Use another output folder for a revised snapshot.')
    payload=''.join(json.dumps(row,ensure_ascii=False)+'\n' for rows in rounds for row in rows).encode('utf-8')
    manifest={'date':date,'collected_at':dt.datetime.now(dt.timezone.utc).isoformat(),'origin':'https://krillion.io','method':'visible completed-game review','rights_reference':rights,'round_counts':[len(r) for r in rounds],'total':sum(map(len,rounds)),'sha256':hashlib.sha256(payload).hexdigest(),'coverage':'operator-confirmed displayed counts; hidden aliases not verified'}
    if displayed: manifest['coverage']='Seven review lists checked before normalization. Short unpaginated lists may omit totals. Hidden aliases unverified.'
    if dive_number is not None: manifest['dive_number']=dive_number
    # Exclusive file creation prevents overwriting an existing edition.
    with dest.open('xb') as f: f.write(payload)
    try:
        with meta.open('x',encoding='utf-8') as f: json.dump(manifest,f,indent=2)
    except Exception:
        dest.unlink(missing_ok=True);raise
    return dest

def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--date',required=True,help='Date shown in the completed dive, YYYY-MM-DD')
    p.add_argument('--config',default='selectors.json');p.add_argument('--out',default='exports')
    p.add_argument('--rights-reference',required=True,help='Your record of permission for automated collection')
    p.add_argument('--auto-rounds',action='store_true',help='After manual completion, use configured review tabs and verify round/date/count labels')
    p.add_argument('--profile',default='.browser-profile');p.add_argument('--browser-executable')
    args=p.parse_args();date=dt.date.fromisoformat(args.date).isoformat()
    if date>dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat(): raise ValueError('Future date')
    if not args.rights_reference.strip(): raise ValueError('Permission reference required')
    cfg=check_config(json.loads(Path(args.config).read_text(encoding='utf-8')))
    if args.auto_rounds and any(not cfg.get(k) for k in ('round_buttons','round_label','date_label','prompt','total')):
        raise ValueError('Automatic review requires round_buttons, round_label, date_label, prompt and total selectors')
    rounds=[]
    with sync_playwright() as pw:
        opts={'headless':False}
        if args.browser_executable:opts['executable_path']=args.browser_executable
        context=pw.chromium.launch_persistent_context(args.profile,**opts)
        try:
            page=context.pages[0] if context.pages else context.new_page()
            page.goto('https://krillion.io/',wait_until='domcontentloaded')
            input(f'Complete the daily dive normally. Open its review for {date}. Confirm the displayed date and press Enter here. ')
            allowed(page)
            for n in range(1,8):
                if args.auto_rounds:
                    buttons=page.locator(cfg['round_buttons']).filter(visible=True)
                    if buttons.count()!=7: raise ValueError('Expected seven visible review tabs')
                    buttons.nth(n-1).click(timeout=5000)
                    page.wait_for_timeout(500)
                else:
                    input(f'Round {n}: open its complete answer list, clear filters and scroll to the beginning. Press Enter. ')
                prompt,expected=read_round(page,cfg,date,n)
                if expected<=0:raise ValueError('Cannot confirm a complete list without a positive expected total')
                print(f'Collecting round {n}: {prompt}',flush=True)
                rows=collect(page,cfg,date,n,prompt,expected)
                print(f'Collected {len(rows)} verified-format rows. Example: {rows[0]["answer"]} ({rows[0]["score"]} points).')
                if not args.auto_rounds and input('Confirm correct date, question, list and count [yes/no]: ').lower().strip()!='yes':raise ValueError('Round not confirmed')
                rounds.append(rows)
            if args.auto_rounds and input('All seven review rounds collected. Confirm correct edition and complete unfiltered lists [yes/no]: ').strip().lower()!='yes':
                raise ValueError('Edition not confirmed')
            print('Saved:',save(Path(args.out),date,rounds,args.rights_reference))
        finally: context.close()

if __name__=='__main__':
    try: main()
    except (ValueError,RuntimeError,FileExistsError) as exc:
        print(f'Collection stopped: {exc}',file=sys.stderr);sys.exit(1)
