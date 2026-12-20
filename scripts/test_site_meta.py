#!/usr/bin/env python3
"""Public site metadata stays consistent: URLs, local assets, headers, 404 page."""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parents[1]
site = root / "site"
index = (site / "index.html").read_text(encoding="utf-8")
missing = (site / "404.html").read_text(encoding="utf-8")
headers = (site / "_headers").read_text(encoding="utf-8")
robots = (site / "robots.txt").read_text(encoding="utf-8")
sitemap = (site / "sitemap.xml").read_text(encoding="utf-8")


def attr(html, pattern):
    m = re.search(pattern, html)
    assert m, pattern
    return m.group(1)


# One canonical URL everywhere it is declared.
canonical = attr(index, r'<link rel="canonical" href="([^"]+)"')
assert canonical.startswith("https://") and canonical.endswith("/"), canonical
assert attr(index, r'<meta property="og:url" content="([^"]+)"') == canonical
assert attr(sitemap, r"<loc>([^<]+)</loc>") == canonical
assert f"Sitemap: {canonical}sitemap.xml" in robots
for prop in ("og:image", "twitter:image"):
    image = attr(index, rf'<meta (?:property|name)="{prop}" content="([^"]+)"')
    assert image.startswith(canonical), image
    assert (site / image[len(canonical):].split("?")[0]).is_file(), image

# Structured data parses and points at the same URL.
blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', index, flags=re.S)
kinds = {}
for block in blocks:
    data = json.loads(block)
    kinds[data["@type"]] = data
assert kinds["SoftwareApplication"]["url"] == canonical
assert len(kinds["FAQPage"]["mainEntity"]) == index.count('<details class="faq-item">')

# Basic document checks.
for name, html in (("index.html", index), ("404.html", missing)):
    assert '<html lang="en">' in html, name
    assert html.count("<h1") == 1, name
    assert '<meta name="viewport"' in html, name
    assert '<meta name="description"' in html, name
    assert 'href="#main"' in html and 'id="main"' in html, name
    # Every local file a page links to exists.
    for ref in re.findall(r'(?:href|src)="(/[^"#?]*)', html):
        if ref == "/":
            continue
        assert (site / ref.lstrip("/")).is_file(), f"{name}: {ref}"
    for anchor in re.findall(r'href="#([^"]+)"', html):
        assert f'id="{anchor}"' in html, f"{name}: #{anchor}"
for anchor in re.findall(r'href="/#([^"]+)"', missing):
    assert f'id="{anchor}"' in index, f"404.html: /#{anchor}"
assert '<meta name="robots" content="noindex"' in missing
assert 'content="index, follow' in index

# Web manifest icons exist.
manifest = json.loads((site / "site.webmanifest").read_text(encoding="utf-8"))
for icon in manifest["icons"]:
    assert (site / icon["src"].lstrip("/")).is_file(), icon["src"]

# Headers: the policy allows the analytics hosts, and no path gets two Cache-Control values.
csp = attr(headers, r"Content-Security-Policy: (.+)")
directives = {}
for part in csp.split(";"):
    words = part.split()
    if words:
        directives[words[0]] = words[1:]
assert directives["default-src"] == ["'self'"]
assert "https://static.cloudflareinsights.com" in directives["script-src"]
assert "https://cloudflareinsights.com" in directives["connect-src"]
assert "'unsafe-inline'" not in csp and "'unsafe-eval'" not in csp
assert directives["frame-ancestors"] == ["'none'"]
for header in ("X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy"):
    assert f"  {header}: " in headers, header
for rule in re.split(r"\n(?=/)", headers)[1:]:
    path = rule.splitlines()[0]
    if path != "/*" and "  Cache-Control:" in rule:
        assert "  ! Cache-Control" in rule, path
# The page itself needs nothing the policy forbids.
assert "<style" not in index and ' style="' not in index
for src in re.findall(r'<script[^>]+src="(https://[^/"]+)', index):
    assert src in directives["script-src"], src

print("SITE META OK")
