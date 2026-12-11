import os
import unittest
from playwright.sync_api import sync_playwright
from setup_review import PICK
from collector import snapshot,visible_one

class SetupTest(unittest.TestCase):
    def test_clicks(self):
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('TEST_CHROMIUM'))
            page=browser.new_page()
            for attr in ('','id="review"'):
                page.set_content(f'<main {attr}><h2>Question</h2><ul><li><b>A</b><i>20 pts</i></li><li><b>B</b><i>30 pts</i></li></ul></main>')
                page.evaluate('()=>{window.result=('+PICK+')()}')
                for selector in ('h2','li:first-child b','li:first-child i','li:last-child b'):
                    page.click(selector,timeout=2000)
                cfg=page.evaluate('window.result')
                self.assertEqual(visible_one(visible_one(page,cfg['scope']),cfg['prompt']).inner_text(),'Question')
                self.assertEqual([(r['answer'],r['score']) for r in snapshot(page,cfg)],[('A','20 pts'),('B','30 pts')])
            browser.close()
