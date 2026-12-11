"""Optional isolated guest flow. Never type, submit an answer, or touch a signed-in profile."""
import re
from collector import allowed

def advance_guest(page,expected):
    allowed(page)
    complete=page.get_by_text(re.compile(r'DIVE\s*#\s*\d+\s*COMPLETE',re.I)).first
    start=page.get_by_role('button',name=re.compile('BEGIN DESCENT',re.I))
    start.or_(complete).first.wait_for(state='visible',timeout=30000)
    if complete.is_visible():
        return
    label=page.get_by_text(re.compile(r'^DIVE\s*#\s*\d+$',re.I)).first
    actual=int(re.search(r'#\s*(\d+)',label.inner_text(timeout=8000))[1])
    if actual!=expected:
        raise ValueError('Wrong guest edition, stopping before starting')
    allowed(page)
    start.click(timeout=8000)
    for n in range(1,8):
        # Each prompt expires through the site's own clock. Never fast-forward it.
        name='DESCEND ▼' if n<7 else 'SURFACE ▲'
        button=page.get_by_role('button',name=name,exact=True)
        button.wait_for(state='visible',timeout=90000)
        allowed(page)
        button.click(timeout=8000)
        button.wait_for(state='hidden',timeout=10000)
