"""Collect the completed Krillion daily review using its accessible controls."""
import argparse
import datetime as dt
import json
import re
import time
from bridge import dry_run
from prepare import prepare
from guest import advance_guest
from archive import ingest
from pathlib import Path
from zoneinfo import ZoneInfo
from collector import TIERS, allowed, normalize, save, score_of

BUTTON = 'button[aria-expanded]:has(p)'
LIST = 'ul[aria-label="Answers"]'
READ = """(ul,[start,end,total]) => {
 if (ul.children.length !== total) throw Error('List size changed');
 const result=[];
 for(let i=start;i<end;i++){
 const li=ul.children[i];
 const a=li.querySelector(':scope > span:nth-child(2) > span:first-child');
 const s=li.querySelector(':scope > span:nth-child(3)');
 if (!a || !s || !a.checkVisibility() || !s.checkVisibility()) throw Error('Unexpected answer layout');
 result.push([a.textContent.trim(),s.textContent.trim()]);
 } return result;
}"""

def parse_rows(date, n, prompt, pairs, total):
    if not prompt or len(pairs)!=total or total<1:
        raise ValueError('Review incomplete')
    rows=[]
    for answer, points in pairs:
        if not answer.strip():
            raise ValueError('Blank answer')
        score=score_of(points)
        rows.append(dict(mode='daily',game_id=date,round=n,prompt=prompt,answer=answer,
                         tier=TIERS[score],score=score,source='official'))
    return rows

def check_import(rounds):
    issues=[]
    for rows in rounds:
        seen={}
        for row in rows:
            key=normalize(row['answer'])
            if not key or len(key)>256 or len(row['answer'])>512 or len(row['prompt'])>1000:
                issues.append(dict(reason='unsupported field',row=row))
            elif key in seen and seen[key]['score']!=row['score']:
                issues.append(dict(reason='score conflict',first=seen[key],row=row))
            else:
                seen[key]=row
    return issues

def edition(page):
    allowed(page)
    label=page.get_by_text(re.compile(r'DIVE\s*#\s*\d+\s*COMPLETE',re.I)).first
    return int(re.search(r'#\s*(\d+)',label.inner_text(timeout=45000))[1])

def review_total(panel,ul):
    """Small lists may omit search. Never infer completeness from a page of 100 rows."""
    search=panel.locator('input:not([type=hidden])').filter(visible=True)
    if any(f.input_value() for f in search.all()):
        raise ValueError('Clear the review search')
    controls=panel.locator('button[aria-pressed]').filter(visible=True)
    selected=[]
    for control in controls.all():
        if control.get_attribute('aria-pressed')=='true':
            selected.append(control.inner_text().strip())
    if controls.count() and (len(selected)!=1 or not re.match(r'^All\b|^All\d',selected[0],re.I)):
        raise ValueError('Select All before collecting')
    if selected:
        found=re.search(r'\d[\d,]*',selected[0])
        if found:
            return int(found[0].replace(',',''))
    # Only inspect the count outside the list, never numeric answer text.
    footer=ul.evaluate("""u=>Array.from(u.parentElement.children)
        .filter(e=>e!==u && e.checkVisibility()).map(e=>e.innerText).join(' ')""")
    match=re.search(r'\b[\d,]+\s+of\s+([\d,]+)\s+answers?\b',footer,re.I)
    if match:
        return int(match[1].replace(',',''))
    count=ul.evaluate('u=>u.children.length')
    if 0<count<100 and not re.search(r'scroll for more|load more|show more',footer,re.I):
        return count
    raise ValueError('No verifiable answer total')

def read(page,date,n,dive):
    if edition(page)!=dive:
        raise ValueError('Dive changed')
    buttons=page.locator(BUTTON).filter(visible=True)
    if buttons.count()!=7:
        raise ValueError('Expected seven question buttons in the results')
    button=buttons.nth(n-1)
    if button.locator(':scope > span').first.inner_text().strip()!=str(n):
        raise ValueError('Unexpected round order')
    prompt=button.locator('p').first.text_content().strip()
    if button.get_attribute('aria-expanded')!='true':
        button.press('Enter')
    panel=button.locator('xpath=following-sibling::*[1]')
    ul=panel.locator(LIST)
    ul.wait_for(state='visible',timeout=60000)
    # Keep the rendered list handle so pagination does not rescan thousands of descendants.
    ul=ul.element_handle(timeout=15000)
    total=review_total(panel,ul)
    print(f'Round {n}: {total} rows',flush=True)
    count=ul.evaluate('u=>u.children.length')
    while count<total:
        allowed(page)
        ul.press('End',timeout=60000)
        try:
            ul.evaluate("""(u,prev)=>new Promise((resolve,reject)=>{
              const done=()=>{clearTimeout(timer);observer.disconnect()};
              const test=()=>{if(u.children.length>prev){done();resolve(true)}};
              const observer=new MutationObserver(test);
              const timer=setTimeout(()=>{done();reject(Error('No additional answers loaded'))},45000);
              observer.observe(u,{childList:true});test();
            })""",count)
        except Exception as exc:
            raise RuntimeError(f'Round {n} stopped at {count}/{total}. Reopen the list and rerun.') from exc
        count=ul.evaluate('u=>u.children.length')
        if count%1000==0:
            print(f'  {count:,}/{total:,}',flush=True)
        page.wait_for_timeout(450)
    if edition(page)!=dive or button.get_attribute('aria-expanded')!='true' or review_total(panel,ul)!=total:
        raise ValueError('Review changed while loading')
    print(f'Extracting {total} rows',flush=True)
    pairs=[]
    for start in range(0,total,500):
        pairs.extend(ul.evaluate(READ,[start,min(start+500,total),total]))
    if edition(page)!=dive or button.locator('p').first.text_content().strip()!=prompt:
        raise ValueError('Review changed during extraction')
    return parse_rows(date,n,prompt,pairs,total)

def read_recovering(page,date,n,dive):
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    for attempt in range(3):
        try:
            return read(page,date,n,dive)
        except (PlaywrightTimeout,RuntimeError) as exc:
            if attempt==2 or page.is_closed():
                raise
            allowed(page)
            print(f'Retrying round {n}',flush=True)
            page.wait_for_timeout(2500)
            if attempt==1:
                page.reload(wait_until='domcontentloaded',timeout=60000)
                allowed(page)
                page.locator(BUTTON).nth(6).wait_for(state='visible',timeout=60000)
            elif 'stopped at' in str(exc):
                page.locator(BUTTON).nth(n-1).locator('xpath=following-sibling::*[1]').locator(LIST).press('PageUp')
                page.wait_for_timeout(500)

def expected_dive(date):
    # Guest daily observed on December 10. Stop on numbering changes.
    return 148+(dt.date.fromisoformat(date)-dt.date(2026,12,10)).days

def wait_review(page,date,timeout):
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    end=time.monotonic()+timeout
    while True:
        if dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()!=date:
            raise ValueError('The New York date changed. Restart for the new edition.')
        try:
            dive=edition(page)
            if dive!=expected_dive(date):
                raise ValueError(f'Unexpected dive #{dive}. Verify the date in interactive mode.')
            if page.locator(BUTTON).filter(visible=True).count()==7:
                return dive
        except PlaywrightTimeout:
            pass
        if time.monotonic()>=end:
            raise SystemExit('No completed review found. No export written.')
        page.wait_for_timeout(1000)

def main():
    from playwright.sync_api import sync_playwright
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--date',default=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat())
    p.add_argument('--rights-reference',required=True)
    p.add_argument('--out',type=Path,default=Path('exports'))
    p.add_argument('--channel',choices=['chrome','msedge','chromium'])
    mode=p.add_mutually_exclusive_group()
    mode.add_argument('--watch',action='store_true',help='Wait for you to surface, then collect automatically')
    mode.add_argument('--completed',action='store_true',help='Headless check for an already completed review')
    mode.add_argument('--guest-timers',action='store_true',help='Opt in to starting a separate guest dive and allowing all seven timers to expire')
    p.add_argument('--repo',type=Path,help='Local OpenKrillion directory for automatic dry run')
    args=p.parse_args()
    date=dt.date.fromisoformat(args.date).isoformat()
    if not args.rights_reference.strip() or date>dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat():
        p.error('Check date and permission reference')
    if args.guest_timers and date!=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat():
        p.error('Guest timers only run for today')
    if (args.out/f'{date}.jsonl').exists():
        if args.completed or args.watch or args.guest_timers:
            existing=args.out/f'{date}.jsonl'
            ingest(existing,args.out/'archive.sqlite3')
            prepared=prepare(existing)
            if args.repo:
                dry_run(prepared,args.repo)
            print('Verified existing export:',existing)
            return
        p.error('Already exported. Use a separate --out for another copy.')
    with sync_playwright() as pw:
        profile='.guest-profile' if args.guest_timers else '.browser-profile'
        ctx=pw.chromium.launch_persistent_context(profile,headless=args.completed or args.guest_timers,channel=args.channel)
        try:
            page=ctx.pages[0] if ctx.pages else ctx.new_page()
            page.set_default_timeout(60000)
            page.goto('https://krillion.io/',wait_until='domcontentloaded')
            if args.guest_timers:
                advance_guest(page,expected_dive(date))
            if args.completed or args.watch or args.guest_timers:
                print('Waiting for completed results...',flush=True)
                dive=wait_review(page,date,60 if args.completed or args.guest_timers else 3600)
            else:
                input('Finish the daily game, surface and wait for the seven results. Press Enter here. ')
                dive=edition(page)
                if input(f'Confirm Dive #{dive} is for {date} by typing {dive}: ').strip()!=str(dive):
                    return
            folder=args.out/f'{date}-dive-{dive}'
            folder.mkdir(parents=True,exist_ok=True)
            rounds=[]
            for n in range(1,8):
                file=folder/f'round-{n}.json'
                if file.exists():
                    data=json.loads(file.read_text(encoding='utf8'))
                    prompt=page.locator(BUTTON).filter(visible=True).nth(n-1).locator('p').first.text_content().strip()
                    if data['prompt']!=prompt or edition(page)!=dive:
                        raise ValueError('Saved round mismatch')
                    rows=parse_rows(date,n,prompt,data['pairs'],data['total'])
                else:
                    rows=read_recovering(page,date,n,dive)
                    temp=file.with_suffix('.tmp')
                    temp.write_text(json.dumps(dict(prompt=rows[0]['prompt'],total=len(rows),
                        pairs=[[r['answer'],str(r['score'])] for r in rows]),ensure_ascii=False),encoding='utf8')
                    temp.replace(file)
                rounds.append(rows)
                b=page.locator(BUTTON).filter(visible=True).nth(n-1)
                if b.get_attribute('aria-expanded')=='true':
                    from playwright.sync_api import TimeoutError as PlaywrightTimeout
                    try:
                        b.press('Enter',timeout=60000)
                        b.locator('xpath=following-sibling::*[1]').locator(LIST).wait_for(state='hidden',timeout=60000)
                    except PlaywrightTimeout:
                        if b.get_attribute('aria-expanded')!='false':
                            raise
        finally:
            ctx.close()
    issues=check_import(rounds)
    if issues:
        report=folder/'import-issues.json'
        report.write_text(json.dumps(issues,ensure_ascii=False,indent=2),encoding='utf8')
        print('Raw normalization report:',report)
    if args.guest_timers and dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()!=date:
        raise ValueError('Source day changed before export')
    path=save(args.out,date,rounds,args.rights_reference,displayed=True,dive_number=dive)
    print('Raw export:',path)
    ingest(path,args.out/'archive.sqlite3')
    prepared=prepare(path)
    if args.repo:
        dry_run(prepared,args.repo)

if __name__=='__main__':
    main()
