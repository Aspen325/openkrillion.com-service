import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock,patch
import datetime as dt
from bridge import verify
from daily import parse_rows,save,expected_dive,wait_review,ZoneInfo

class BridgeTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.date=dt.datetime.now(ZoneInfo('America/New_York')).date().isoformat()

    def export(self,second='+10'):
        rounds=[parse_rows(self.date,i,'test',[('A-B','+10'),('AB',second)],2) for i in range(1,8)]
        return save(self.root,self.date,rounds,'synthetic',displayed=True)

    def test_duplicate(self):
        self.assertEqual(verify(self.export())[1:],(7,14))

    def test_corruption(self):
        path=self.export()
        path.write_bytes(path.read_bytes()[:-1])
        with self.assertRaisesRegex(ValueError,'checksum'):
            verify(path)

    def test_conflicting_points(self):
        with self.assertRaisesRegex(ValueError,'conflicting'):
            verify(self.export('+85'))

    def test_numbering(self):
        self.assertEqual(expected_dive('2026-12-11'),149)

    def test_wrong_day(self):
        with patch('daily.edition',return_value=expected_dive(self.date)-1):
            with self.assertRaisesRegex(ValueError,'Unexpected dive'):
                wait_review(Mock(),self.date,5)

    def test_complete(self):
        page=Mock()
        page.locator.return_value.filter.return_value.count.return_value=7
        with patch('daily.edition',return_value=expected_dive(self.date)):
            self.assertEqual(wait_review(page,self.date,5),expected_dive(self.date))

    def test_partial(self):
        with patch('daily.edition',return_value=expected_dive(self.date)):
            with self.assertRaises(SystemExit):
                wait_review(Mock(),self.date,0)

    def test_import_copy(self):
        from prepare import prepare
        import json
        source=self.export('+85')
        original=source.read_bytes()
        dest=prepare(source)
        self.assertEqual(dest,prepare(source))
        self.assertEqual(original,source.read_bytes())
        self.assertEqual(verify(dest)[1:],(7,7))
        self.assertTrue(all(json.loads(r)['score']==10 for r in dest.read_bytes().splitlines()))
        self.assertEqual(len(json.loads(dest.with_suffix('.merges.json').read_text())),7)

    def test_later_lower(self):
        from prepare import prepare
        import json
        groups=[parse_rows(self.date,n,'test',[('AB','+100'),('A-B','+30')],2) for n in range(1,8)]
        dest=prepare(save(self.root,self.date,groups,'fixture'))
        self.assertTrue(all(json.loads(r)['answer']=='A-B' for r in dest.read_bytes().splitlines()))
