import json
import tempfile
import unittest
from pathlib import Path
from collector import make_row,merge,validate_round,save,check_config,snapshot,collect

class CollectorTests(unittest.TestCase):
    def row(self,n=1,answer='Café',score='85 pts',tier='Deep Cut'):
        return make_row('2026-12-10',n,'Example prompt '+str(n),answer,score,tier)
    def test_exact_score(self):
        self.assertEqual(self.row()['tier'],'deepcut')
        with self.assertRaises(ValueError):self.row(score='100 pts')
        with self.assertRaises(ValueError):self.row(score='85 (20%)')
    def test_conflicts_and_counts(self):
        rows={};merge(rows,self.row());merge(rows,self.row(answer='Cafe'))
        self.assertEqual(len(rows),1)
        with self.assertRaises(ValueError):merge(rows,self.row(answer='Cafe',score='60',tier='Rare'))
        with self.assertRaises(ValueError):validate_round(rows,2)
    def test_complete_export(self):
        with tempfile.TemporaryDirectory() as d:
            path=save(Path(d),'2026-12-10',[[self.row(n)] for n in range(1,8)],'fixture')
            self.assertEqual(len(path.read_text().splitlines()),7)
            self.assertEqual(json.loads(path.read_text().splitlines()[0])['source'],'official')
            with self.assertRaises(FileExistsError):save(Path(d),'2026-12-10',[[self.row(n)] for n in range(1,8)],'fixture')
    def test_partial_export_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):save(Path(d),'2026-12-10',[[self.row()]],'fixture')
            self.assertEqual(list(Path(d).iterdir()),[])
    def test_scope_required(self):
        with self.assertRaises(ValueError):check_config(dict(scope='body',row='tr',answer='td',score='td'))
    def test_pagination_fixture(self):
        import os
        from unittest.mock import patch
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('TEST_CHROMIUM') or None,args=['--no-sandbox'])
            page=browser.new_page()
            page.set_content("""<div id='review'><div class='row'><span class='a'>Alpha</span><span class='s'>85 pts</span></div><button onclick="document.querySelector('.a').textContent='Beta';document.querySelector('.s').textContent='60 pts';this.disabled=true">Next</button></div>""")
            cfg=dict(scope='#review',row='.row',answer='.a',score='.s',next='button')
            with patch('collector.allowed'):
                rows=collect(page,cfg,'2026-12-10',1,'Synthetic prompt',2)
            self.assertEqual([(r['answer'],r['score']) for r in rows],[('Alpha',85),('Beta',60)])
            browser.close()
    def test_browser_fixture(self):
        import os
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('TEST_CHROMIUM') or None,args=['--no-sandbox'])
            page=browser.new_page()
            page.set_content('''<div id="review"><table><tbody><tr><td>Alpha</td><td>85 pts</td><td>Deep Cut</td></tr><tr hidden><td>Invisible</td><td>60</td><td>Rare</td></tr></tbody></table></div><div>Unrelated answer</div>''')
            cfg=dict(scope='#review',row='tbody tr',answer='td:nth-child(1)',score='td:nth-child(2)',tier='td:nth-child(3)')
            self.assertEqual(snapshot(page,cfg),[dict(answer='Alpha',score='85 pts',tier='Deep Cut')])
            browser.close()

    def test_labels(self):
        from collector import displayed_count,displayed_round
        self.assertEqual(displayed_count('1,234 accepted answers'),1234)
        self.assertEqual(displayed_round('Question 2 of 7'),2)
        for text in ('10–20 of 100','10%','0'):
            with self.assertRaises(ValueError):displayed_count(text)
    def test_grouped_scores(self):
        import os
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.environ.get('TEST_CHROMIUM') or None,args=['--no-sandbox'])
            page=browser.new_page()
            page.set_content('<div id="review"><section><h2>85 pts</h2><div class="row"><span>Alpha</span></div><div class="row"><span>Beta</span></div></section><section><h2>60 pts</h2><div class="row"><span>Gamma</span></div></section></div>')
            cfg=check_config(dict(scope='#review',row='.row',answer='span',group='section',group_score='h2'))
            self.assertEqual([(r['answer'],r['score']) for r in snapshot(page,cfg)],[('Alpha','85 pts'),('Beta','85 pts'),('Gamma','60 pts')])
            browser.close()

if __name__=='__main__':unittest.main()
