from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from xml.etree import ElementTree as ET

from check_site import SITEMAP_NS, check_site


class CheckSiteTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.base = "https://example.test/project"
        self.write("robots.txt", f"Sitemap: {self.base}/sitemap.xml\n")
        self.write("guide/index.html", self.page("guide/", '<h1 id="intro">Guide</h1>'))
        self.write("index.html", self.page("", '<a href="guide/#intro">Guide</a>'
                   '<a href="assets/guide%20v1.pdf">PDF</a>'
                   '<a href="https://elsewhere.test/file">External</a>'))
        self.write("assets/guide v1.pdf", "")
        self.write("old/index.html", self.redirect("../guide/#intro", "guide/#intro"))
        self.sitemap("", "guide/")

    def write(self, filename, content):
        path = self.root / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def page(self, route, body):
        return f'<link rel="canonical" href="{self.base}/{route}">{body}'

    def redirect(self, target, canonical):
        return self.page(canonical, f'<meta http-equiv="refresh" content="0; url={target}">')

    def sitemap(self, *routes):
        sitemap = ET.Element(SITEMAP_NS + "urlset")
        for route in routes:
            entry = ET.SubElement(sitemap, SITEMAP_NS + "url")
            ET.SubElement(entry, SITEMAP_NS + "loc").text = self.base + "/" + route
        self.write("sitemap.xml", ET.tostring(sitemap, encoding="unicode"))

    def errors(self):
        return "\n".join(check_site(self.root, self.base, ["/old/"])[0])

    def test_valid_subdirectory_and_encoded_filename(self):
        self.assertEqual(self.errors(), "")

    def test_reports_removed_pdf(self):
        (self.root / "assets/guide v1.pdf").unlink()
        self.assertIn("missing local target 'assets/guide%20v1.pdf'", self.errors())

    def test_reports_missing_anchor_in_link_and_redirect(self):
        self.write("guide/index.html", self.page("guide/", '<h1>Guide</h1>'))
        errors = self.errors()
        self.assertIn("index.html (href): missing anchor", errors)
        self.assertIn("old/index.html (redirect): missing anchor", errors)

    def test_reports_removed_legacy_url(self):
        (self.root / "old/index.html").unlink()
        self.assertIn("legacy URL missing: /old/", self.errors())

    def test_reports_duplicate_and_omitted_sitemap_page(self):
        self.sitemap("", "")
        errors = self.errors()
        self.assertIn("duplicate URL", errors)
        self.assertIn("indexable page missing: guide/index.html", errors)

    def test_reports_noindex_and_mismatched_canonical(self):
        self.write("guide/index.html", self.page("",
                   '<meta name="robots" content="noindex, follow"><h1 id="intro">Guide</h1>'))
        errors = self.errors()
        self.assertIn("redirect or noindex page", errors)
        self.assertIn("canonical mismatch", errors)

    def test_reports_redirect_chain(self):
        self.write("other/index.html", self.redirect("../guide/#intro", "guide/#intro"))
        self.write("old/index.html", self.redirect("../other/", "other/"))
        self.assertIn("target is another redirect", self.errors())

    def test_robots_must_point_to_the_hosted_sitemap(self):
        self.write("robots.txt", "Sitemap: https://example.test/sitemap.xml\n")
        self.assertIn("robots.txt: missing Sitemap:", self.errors())

    def test_external_redirect_is_not_fetched(self):
        url = "https://elsewhere.test/old#section"
        self.write("old/index.html", f'<link rel="canonical" href="{url}">'
                   f'<meta http-equiv="refresh" content="0; url={url}">')
        self.assertEqual(self.errors(), "")
