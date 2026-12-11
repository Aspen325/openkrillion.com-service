"""Exercise the real guest navigation and rendered list parsing on offline fixtures."""
import os
import unittest
from playwright.sync_api import sync_playwright
from guest import advance_guest
from daily import read,edition

PAGE="""<!DOCTYPE html><meta charset="utf-8"><style>button{animation:float 2s linear infinite}@keyframes float{from{transform:translateY(0)}to{transform:translateY(15px)}}</style><body><div><span>Dive</span><div>#</div><b>149</b></div><button onclick="step(1)">▼ BEGIN DESCENT ▼</button>
<script>
function step(n){
  document.body.innerHTML='<div>Waiting</div>';
  setTimeout(()=>{
    if(n<=7){
      let b=document.createElement('button');
      b.textContent=n<7?'DESCEND ▼':'SURFACE ▲';
      b.onclick=()=>step(n+1);
      document.body.append(b);return;
    }
    document.body.innerHTML='<div>Dive #149 complete</div>';
    for(let i=1;i<=7;i++){
      let b=document.createElement('button');
      b.innerHTML='<span>'+i+'</span><p>Example '+i+'</p>';
      b.setAttribute('aria-expanded','false');
      let panel=document.createElement('div');
      panel.hidden=true;
      panel.innerHTML='<button aria-pressed="true">All 3</button><input type="search"><ul tabindex="0" aria-label="Answers"></ul>';
      if(i===2)panel.querySelector('input').remove();
      if(i===3){
        panel.querySelector('button').remove();
        panel.insertAdjacentHTML('beforeend','<p>2 of 3 answers</p>');
      }
      let u=panel.querySelector('ul');
      function add(a,v){u.insertAdjacentHTML('beforeend','<li><span></span><span><span>'+a+'</span><span>Extra explanation</span></span><span>+'+v+'</span></li>')}
      add('First',100);add('Second',85);
      u.onkeydown=e=>{if(e.key==='End' && u.children.length===2)setTimeout(()=>add('Last',10),30)};
      b.onclick=()=>{panel.hidden=!panel.hidden;b.setAttribute('aria-expanded',String(!panel.hidden))};
      document.body.append(b,panel);
    }
  },60)
}
</script>"""

class FullFlow(unittest.TestCase):
    def test_guest_to_seven_lists(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get('TEST_CHROMIUM'))
            page=browser.new_page()
            page.route('**/*',lambda route:route.fulfill(content_type='text/html',body=PAGE))
            page.goto('https://krillion.io/')
            advance_guest(page,149)
            self.assertEqual(edition(page),149)
            for i in range(1,8):
                rows=read(page,'2026-12-11',i,149)
                self.assertEqual([(r['answer'],r['score']) for r in rows],[('First',100),('Second',85),('Last',10)])
                self.assertEqual(rows[0]['prompt'],f'Example {i}')
            browser.close()
