"""Check the hosted build without contacting external services."""

import argparse
import posixpath
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from xml.etree import ElementTree as ET


SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
LEGACY_URLS = Path(__file__).with_name("legacy-urls.txt")


class Page(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.anchors = set()
        self.references = []
        self.canonical = []
        self.refresh = []
        self.noindex = False
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.anchors.add(attrs["id"])
        if tag == "a" and attrs.get("name"):
            self.anchors.add(attrs["name"])
        for attribute in ("href", "src", "poster"):
            if attrs.get(attribute):
                self.references.append((attribute, attrs[attribute]))
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonical.append(attrs.get("href") or "")
        if tag == "meta":
            content = attrs.get("content") or ""
            if (attrs.get("name") or "").lower() == "robots":
                self.noindex |= bool(re.search(r"\bnoindex\b", content, re.I))
            if (attrs.get("http-equiv") or "").lower() == "refresh":
                match = re.fullmatch(r"\s*\d+\s*;\s*url\s*=\s*(.+?)\s*", content, re.I)
                self.refresh.append(match[1].strip("'\"") if match else "")


def check_site(root, base_url, legacy_urls):
    base_url = base_url.rstrip("/")
    base = urlsplit(base_url)
    prefix = unquote(base.path).rstrip("/") + "/"
    errors = set()
    pages = {
        path.relative_to(root).as_posix(): Page(path.read_text(encoding="utf-8"))
        for path in sorted(root.rglob("*.html"))
    }

    def local_target(url):
        """Return a build-relative filename for a same-origin URL."""
        parsed = urlsplit(url)
        if (parsed.scheme, parsed.netloc) != (base.scheme, base.netloc):
            return None
        path = unquote(parsed.path) or "/"
        normalized = posixpath.normpath(path)
        if path.endswith("/") and not normalized.endswith("/"):
            normalized += "/"
        if not normalized.startswith(prefix):
            return ""
        name = normalized[len(prefix):]
        if not name or name.endswith("/"):
            return name + "index.html"
        if (root / name).is_dir():
            return name + "/index.html"
        return name

    def resolve(source, url, label):
        parsed = urlsplit(url)
        if parsed.scheme and parsed.scheme not in ("http", "https"):
            return None
        absolute = urljoin(source, url)
        target = local_target(absolute)
        if target is None:
            return None
        if not target or not (root / target).is_file():
            errors.add(f"{label}: missing local target {url!r}")
        elif target in pages:
            anchor = unquote(urlsplit(absolute).fragment).partition(":~:text=")[0]
            if anchor and anchor not in pages[target].anchors:
                errors.add(f"{label}: missing anchor {url!r}")
        return target

    for filename, page in pages.items():
        # Hosted directory pages resolve relative links from their directory URL.
        address = filename.removesuffix("index.html") if filename == "index.html" or filename.endswith("/index.html") else filename
        source = base_url + "/" + address
        for attr, url in page.references:
            resolve(source, url, f"{filename} ({attr})")
        if page.refresh:
            label = f"{filename} (redirect)"
            if len(page.refresh) != 1 or not page.refresh[0]:
                errors.add(f"{label}: expected one valid meta refresh")
                continue
            url = page.refresh[0]
            absolute = urljoin(source, url)
            target = resolve(source, url, label)
            parsed = urlsplit(absolute)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                errors.add(f"{label}: expected an HTTP(S) target")
            if page.canonical != [absolute]:
                errors.add(f"{label}: canonical does not match redirect target {absolute!r}")
            if target in pages and pages[target].refresh:
                errors.add(f"{label}: target is another redirect: {url!r}")

    sitemap_url = base_url + "/sitemap.xml"
    try:
        robots = (root / "robots.txt").read_text(encoding="utf-8")
        if not re.search(r"^Sitemap:\s*" + re.escape(sitemap_url) + r"\s*$", robots, re.M | re.I):
            errors.add(f"robots.txt: missing Sitemap: {sitemap_url}")
    except OSError as exc:
        errors.add(f"robots.txt: {exc.strerror}")

    try:
        sitemap = ET.parse(root / "sitemap.xml").getroot()
        if sitemap.tag != SITEMAP_NS + "urlset":
            errors.add("sitemap.xml: expected a sitemap urlset")
        entries = sitemap.findall(f"{SITEMAP_NS}url/{SITEMAP_NS}loc")
    except (ET.ParseError, OSError) as exc:
        errors.add(f"sitemap.xml: {exc}")
        entries = []

    seen = set()
    if not entries:
        errors.add("sitemap.xml: no URLs")
    for entry in entries:
        url = (entry.text or "").strip()
        parsed = urlsplit(url)
        filename = local_target(url)
        if url in seen:
            errors.add(f"sitemap.xml: duplicate URL {url!r}")
        seen.add(url)
        if not filename or filename not in pages or parsed.query or parsed.fragment:
            errors.add(f"sitemap.xml: not a local page: {url!r}")
            continue
        page = pages[filename]
        if page.refresh or page.noindex:
            errors.add(f"sitemap.xml: redirect or noindex page: {url!r}")
        if page.canonical != [url]:
            errors.add(f"sitemap.xml: canonical mismatch for {url!r}")

    for filename, page in pages.items():
        if not page.refresh and not page.noindex and filename != "404.html":
            if (len(page.canonical) != 1 or page.canonical[0] not in seen
                    or local_target(page.canonical[0]) != filename):
                errors.add(f"sitemap.xml: indexable page missing: {filename}")

    for path in legacy_urls:
        filename = local_target(base_url + path)
        if not filename or filename not in pages:
            errors.add(f"legacy URL missing: {path}")
    return sorted(errors), len(pages), len(entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Output of build.py --hosted")
    parser.add_argument("--base-url", default="https://moncloud.ru")
    args = parser.parse_args()
    base = urlsplit(args.base_url)
    if base.scheme not in ("http", "https") or not base.netloc or base.query or base.fragment:
        parser.error("--base-url must be an absolute HTTP(S) site URL")
    legacy = [line.strip() for line in LEGACY_URLS.read_text(encoding="utf-8").splitlines()
              if line.strip() and not line.lstrip().startswith("#")]
    errors, pages, urls = check_site(args.directory, args.base_url, legacy)
    for error in errors:
        print(error)
    print(f"{pages} HTML files, {urls} sitemap URLs, {len(legacy)} legacy URLs, {len(errors)} errors")
    return bool(errors)


if __name__ == "__main__":
    raise SystemExit(main())
