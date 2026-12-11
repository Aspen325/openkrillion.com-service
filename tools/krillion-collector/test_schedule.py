import unittest
import tempfile
import json
from pathlib import Path
from datetime import datetime, time, timedelta
from schedule_daily import due,ZONE
from archive import ingest,search
from daily import parse_rows,save

class Schedule(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,12,10,18,0,tzinfo=ZONE)
        self.start=time(18)
        self.state=dict(date='2026-12-10',attempt=1,status='failed',retry_at=self.now.timestamp()+1800)
    def test_catchup(self):
        self.assertTrue(due(self.now,self.start,{}))
        self.assertFalse(due(self.now-timedelta(minutes=1),self.start,{}))
        self.assertFalse(due(self.now.replace(hour=23),self.start,{}))
    def test_retry(self):
        self.assertFalse(due(self.now,self.start,self.state))
        self.assertTrue(due(self.now+timedelta(minutes=30),self.start,self.state))
        self.state['attempt']=3
        self.assertFalse(due(self.now+timedelta(hours=1),self.start,self.state))
    def test_restart(self):
        self.state.update(status='success')
        self.assertFalse(due(self.now+timedelta(hours=1),self.start,self.state))
        self.assertTrue(due(self.now+timedelta(days=1),self.start,self.state))

class Archive(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        self.db=self.folder/'archive.sqlite3'
    def fixture(self,other='Cafe',sub='a'):
        day='2026-12-10'
        groups=[parse_rows(day,n,'Question '+str(n),[('Café','+85'),(other,'+10')],2) for n in range(1,8)]
        return save(self.folder/sub,day,groups,'fixture',displayed=True)
    def test_replay(self):
        path=self.fixture()
        for i in range(2):
            self.assertEqual(ingest(path,self.db),14)
        self.assertEqual(search(self.db,None),[('2026-12-10',14)])
        self.assertEqual([r[4] for r in search(self.db,'cafe')],[85,10]*7)
    def test_changed(self):
        ingest(self.fixture(),self.db)
        with self.assertRaises(ValueError):
            ingest(self.fixture('replacement','b'),self.db)
        self.assertEqual(len(search(self.db,'Cafe')),14)
    def test_rollback(self):
        import hashlib
        path=self.fixture()
        items=[json.loads(line) for line in path.read_bytes().splitlines()]
        items[-1]['answer']=''
        data=b''.join(json.dumps(i).encode()+b'\n' for i in items)
        path.write_bytes(data)
        meta=path.with_suffix('.manifest.json')
        meta.write_text(json.dumps(dict(json.loads(meta.read_text()),sha256=hashlib.sha256(data).hexdigest())))
        with self.assertRaises(ValueError):
            ingest(path,self.db)
        self.assertEqual(search(self.db,None),[])
