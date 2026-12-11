"""Local selector inspection for a normally completed, visible review page."""
import argparse,json
from pathlib import Path
from playwright.sync_api import sync_playwright
from collector import allowed

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--profile',default='.browser-profile')
    p.add_argument('--browser-executable')
    p.add_argument('--out',default='review-selectors.json')
    a=p.parse_args()
    with sync_playwright() as pw:
        opts={'headless':False}
        if a.browser_executable:opts['executable_path']=a.browser_executable
        ctx=pw.chromium.launch_persistent_context(a.profile,**opts)
        try:
            page=ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto('https://krillion.io/',wait_until='domcontentloaded')
            scope=input('Complete the dive normally, open the answer review, then enter its CSS panel selector: ').strip()
            allowed(page)
            if not scope or scope in ('html','body','*'):raise ValueError('Choose the specific visible review panel')
            panel=page.locator(scope).filter(visible=True)
            if panel.count()!=1:raise ValueError('Expected one visible review panel')
            # Structural metadata only; no text, HTML, URLs, cookies, storage, or private response bodies.
            info=panel.evaluate('''root=>{const entries=new Map();for(const e of [root,...root.querySelectorAll('*')]){if(!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')continue;const key=e.tagName.toLowerCase()+(e.id?'#'+CSS.escape(e.id):'')+[...e.classList].slice(0,5).map(c=>'.'+CSS.escape(c)).join('');const prev=entries.get(key)||{selector:key,count:0,role:e.getAttribute('role')||null};prev.count++;entries.set(key,prev);}return [...entries.values()].sort((a,b)=>b.count-a.count).slice(0,500);}''')
            with Path(a.out).open('x',encoding='utf-8') as f:json.dump({'scope':scope,'visible_elements':info},f,indent=2)
            print('Saved local structural report:',a.out)
        finally:ctx.close()
if __name__=='__main__':main()
