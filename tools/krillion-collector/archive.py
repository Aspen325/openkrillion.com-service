"""Transactional local archive of original displayed answers."""
import argparse
from contextlib import closing
from datetime import date
import hashlib
import json
from pathlib import Path
import sqlite3
from bridge import verify
from collector import normalize

SCHEMA = """
CREATE TABLE IF NOT EXISTS editions(day TEXT PRIMARY KEY, digest TEXT NOT NULL, total INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS questions(day TEXT REFERENCES editions(day), round INTEGER, prompt TEXT NOT NULL,
 PRIMARY KEY(day,round));
CREATE TABLE IF NOT EXISTS answers(day TEXT, round INTEGER, position INTEGER, answer TEXT, lookup TEXT,
 score INTEGER, tier TEXT, PRIMARY KEY(day,round,position),
 FOREIGN KEY(day,round) REFERENCES questions(day,round)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS lookup_answers ON answers(lookup,day,round);
"""

def ingest(path, database):
    payload,_,total=verify(path,raw=True)
    digest=hashlib.sha256(payload).hexdigest()
    day=date.fromisoformat(path.stem).isoformat()
    with closing(sqlite3.connect(database,timeout=15)) as db, db:
        db.execute('PRAGMA foreign_keys=ON')
        db.executescript(SCHEMA)
        db.execute('BEGIN IMMEDIATE')
        old=db.execute('SELECT digest,total FROM editions WHERE day=?',(day,)).fetchone()
        if old:
            if old!=(digest,total):
                raise ValueError('A different edition is already archived for this date')
            if db.execute('SELECT count(*) FROM answers WHERE day=?',(day,)).fetchone()[0]!=total:
                raise ValueError('Archived row count mismatch')
            return total
        db.execute('INSERT INTO editions VALUES(?,?,?)',(day,digest,total))
        counts=[0]*7
        batch=[]
        for line in payload.splitlines():
            r=json.loads(line)
            if r['game_id']!=day or not r['answer'].strip():
                raise ValueError('Wrong date or blank answer')
            n=r['round']
            if not counts[n-1]:
                db.execute('INSERT INTO questions VALUES(?,?,?)',(day,n,r['prompt']))
            counts[n-1]+=1
            batch.append((day,n,counts[n-1],r['answer'],normalize(r['answer']),r['score'],r['tier']))
            if len(batch)==1000:
                db.executemany('INSERT INTO answers VALUES(?,?,?,?,?,?,?)',batch)
                batch.clear()
        db.executemany('INSERT INTO answers VALUES(?,?,?,?,?,?,?)',batch)
        return total

def search(database,answer):
    with closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        if answer is None:
            return db.execute('SELECT day,total FROM editions ORDER BY day DESC').fetchall()
        return db.execute("""SELECT day,round,prompt,answer,score,tier FROM answers
            JOIN questions USING(day,round) WHERE lookup=? AND (lookup<>'' OR answer=?)
            ORDER BY day DESC,round,position""",(normalize(answer),answer)).fetchall()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--db',type=Path,default=Path('exports/archive.sqlite3'))
    g=p.add_mutually_exclusive_group()
    g.add_argument('--add',type=Path)
    g.add_argument('--answer')
    args=p.parse_args()
    if args.add:
        args.db.parent.mkdir(parents=True,exist_ok=True)
        print('Rows archived:',ingest(args.add,args.db))
    else:
        for row in search(args.db,args.answer):
            print(*row,sep=' | ')
