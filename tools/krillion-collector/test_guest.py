import unittest
from unittest.mock import Mock
from guest import advance_guest

class GuestTests(unittest.TestCase):
    def setup_page(self):
        page=Mock(url='https://krillion.io/')
        page.get_by_text.return_value.first.is_visible.return_value=False
        page.locator.return_value.inner_text.return_value='Dive # \n148'
        return page

    def test_no_replay(self):
        page=self.setup_page()
        page.get_by_text.return_value.first.is_visible.return_value=True
        advance_guest(page,148)
        page.get_by_role.return_value.click.assert_not_called()

    def test_wrong_day(self):
        page=self.setup_page()
        with self.assertRaises(ValueError):
            advance_guest(page,149)
        page.get_by_role.return_value.click.assert_not_called()

    def test_navigation(self):
        page=self.setup_page()
        advance_guest(page,148)
        self.assertEqual([c.kwargs['name'].pattern for c in page.get_by_role.call_args_list[1:]],[r'^DESCEND\b']*6+[r'^SURFACE\b'])
        self.assertEqual(page.get_by_role.return_value.click.call_count,8)
        page.get_by_role.return_value.fill.assert_not_called()
