"""Optional isolated guest flow. Never type, submit an answer, or touch a signed-in profile."""
import re
from collector import allowed

def activate(button):
    # Native keyboard activation works even when the button is floating.
    button.wait_for(state='visible',timeout=15000)
    if not button.is_enabled():
        raise RuntimeError('Disabled navigation button')
    button.press('Enter',timeout=10000)

def advance_guest(page,expected):
    allowed(page)
    complete=page.get_by_text(re.compile(r'DIVE\s*#\s*\d+\s*COMPLETE',re.I)).first
    start=page.get_by_role('button',name=re.compile('BEGIN DESCENT',re.I))
    start.or_(complete).first.wait_for(state='visible',timeout=30000)
    if complete.is_visible():
        return
    print('stage:edition',flush=True)
    # CSS uppercasing and nested spans can change how Playwright matches text.
    actual=None
    for _ in range(40):
        visible=page.locator('body').inner_text(timeout=10000)
        ids=set(re.findall(r'\bdive\s*#\s*(\d+)\b',visible,re.I))
        if len(ids)==1:
            actual=int(ids.pop())
            break
        if complete.is_visible():
            return
        page.wait_for_timeout(500)
    if actual is None:
        raise ValueError('Missing or ambiguous visible edition')
    if actual!=expected:
        raise ValueError('Wrong guest edition, stopping before starting')
    allowed(page)
    print('stage:begin',flush=True)
    activate(start)
    print('stage:timers',flush=True)
    for n in range(1,8):
        # Each prompt expires through the site's own clock. Never fast-forward it.
        name='DESCEND ▼' if n<7 else 'SURFACE ▲'
        button=page.get_by_role('button',name=re.compile(r'^'+name.split()[0]+r'\b',re.I))
        button.wait_for(state='visible',timeout=90000)
        allowed(page)
        activate(button)
        button.wait_for(state='hidden',timeout=10000)
