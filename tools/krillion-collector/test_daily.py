import unittest
from daily import parse_rows,check_import

class ReviewTests(unittest.TestCase):
    def rows(self,pairs,total=2):
        return parse_rows('2026-12-10',1,'Example',pairs,total)
    def test_distinct(self):
        rows=self.rows([('Café','+85'),('Cafe','+85')])
        self.assertEqual(len(rows),2)
        self.assertEqual(check_import([rows]),[])
    def test_conflict(self):
        self.assertEqual(len(check_import([self.rows([('A-B','+10'),('AB','+85')])])),1)
    def test_partial(self):
        with self.assertRaises(ValueError): self.rows([('X','+30')])
    def test_unmapped(self):
        self.assertEqual(len(check_import([self.rows([('水','+60'),('A','+10')])])),1)
    def test_bad_points(self):
        with self.assertRaises(ValueError): self.rows([('A','+85'),('B','99 players')])
