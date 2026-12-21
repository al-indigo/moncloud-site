import unittest

from build import inline, markdown


class NewsFormattingTests(unittest.TestCase):
    def test_bold_text_in_list_escapes_html(self):
        self.assertIn('<li><strong>A &amp; &lt;B&gt;</strong> — mon.cloud</li>',
                      markdown('- **A & <B>** — mon.cloud'))

    def test_bold_text_next_to_link(self):
        self.assertEqual(inline('**One** [Two](@/two/) **Three**'),
                         '<strong>One</strong> <a href="@/two/" class="rowlink">Two</a> '
                         '<strong>Three</strong>')
